import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { AddToCartSchema, UpdateCartItemSchema } from "@/lib/validation/cart.schema";
import { getProductAndVariantById } from "@/lib/catalog/storefront-catalog";
import { CouponService } from "./coupon.service";
import { z } from "zod";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CartOwner =
  | { userId: string; guestSessionToken?: undefined }
  | { guestSessionToken: string; userId?: undefined };

export interface AddCartItemInput {
  variantId: string;
  quantity?: number;
  sku?: string;
  productSlug?: string;
  weightGrams?: number;
}

export interface FormattedCartItem {
  id: string;
  variantId: string;
  productId: string;
  name: string;
  slug: string;
  sku: string;
  weightGrams: number;
  unit: string;
  packageType: string;
  primaryImageUrl: string | null;
  unitMrp: number;
  unitSellingPrice: number;
  quantity: number;
  lineMrp: number;
  lineSellingPrice: number;
  lineDiscount: number;
  gstPercentage: number;
  stockAvailable: number;
  isAvailable: boolean;
  unavailabilityReason?: "PRODUCT_UNAVAILABLE" | "OUT_OF_STOCK" | "INSUFFICIENT_STOCK";
}

export interface AppliedCouponInfo {
  code: string;
  discountType: string;
  discountValue: number;
  maxDiscountAmount: number | null;
  discountAmount: number;
}

export interface CartSummary {
  id: string;
  userId: string | null;
  guestSessionToken?: string | null;
  items: FormattedCartItem[];
  totalItemCount: number;
  uniqueItemCount: number;
  subtotal: number;
  couponDiscount: number;
  finalSubtotal: number;
  appliedCoupon: AppliedCouponInfo | null;
  couponError: string | null;
  totalMrp: number;
  totalSavings: number;
  estimatedGst: number;
  isCheckoutReady: boolean;
  hasUnavailableItems: boolean;
  updatedAt: Date;
}

function normalizeOwner(owner: string | CartOwner): CartOwner {
  if (typeof owner === "string") {
    return { userId: owner };
  }
  return owner;
}

export class CartService {
  /**
   * Resolves a variant by UUID, or falls back to matching a static storefront variant ID,
   * SKU, or product slug + weight against the live database.
   */
  private static async resolveVariant(input: {
    variantId: string;
    sku?: string;
    productSlug?: string;
    weightGrams?: number;
  }) {
    const { variantId, sku, productSlug, weightGrams } = input;

    // 1. Direct UUID lookup
    if (UUID_REGEX.test(variantId)) {
      const direct = await db.productVariant.findUnique({
        where: { id: variantId },
        include: { product: true, inventory: true },
      });
      if (direct) return direct;
    }

    // 2. Map storefront static variant ID (e.g. "var-mamra-250") to SKU / slug / weight
    const staticMatch = getProductAndVariantById(variantId);
    const candidateSku = sku || staticMatch?.variant?.sku;
    const candidateSlug = productSlug || staticMatch?.product?.slug;
    const candidateWeight = weightGrams ?? staticMatch?.variant?.weightGrams;

    // 3. Lookup by SKU
    if (candidateSku) {
      const bySku = await db.productVariant.findFirst({
        where: {
          sku: { equals: candidateSku, mode: "insensitive" },
        },
        include: { product: true, inventory: true },
      });
      if (bySku) return bySku;
    }

    // 4. Lookup by product slug (+ strict weightGrams match when specified)
    if (candidateSlug) {
      const productVariants = await db.productVariant.findMany({
        where: {
          isActive: true,
          product: { slug: candidateSlug, isActive: true },
        },
        include: { product: true, inventory: true },
        orderBy: { weightGrams: "asc" },
      });

      if (productVariants.length > 0) {
        if (candidateWeight !== undefined && candidateWeight !== null) {
          const requestedWeight = Number(candidateWeight);
          const exactWeight = productVariants.find(
            (v) => Number(v.weightGrams) === requestedWeight
          );
          if (exactWeight) return exactWeight;

          throw AppError.validation(
            `Requested pack weight (${requestedWeight}g) is not available for '${candidateSlug}'. Please select a valid weight option.`
          );
        }
        return productVariants[0];
      }
    }

    return null;
  }

  /**
   * Retrieves or initializes an active cart for an authenticated user or guest session.
   */
  static async getOrCreateCart(ownerInput: string | CartOwner) {
    const owner = normalizeOwner(ownerInput);

    if (owner.userId) {
      let cart = await db.cart.findFirst({
        where: { userId: owner.userId },
      });

      if (!cart) {
        cart = await db.cart.create({
          data: { userId: owner.userId },
        });
      }

      return cart;
    }

    const token = owner.guestSessionToken!;
    let cart = await db.cart.findUnique({
      where: { guestSessionToken: token },
    });

    if (!cart) {
      cart = await db.cart.create({
        data: { guestSessionToken: token },
      });
    }

    return cart;
  }

  /**
   * Retrieves full customer or guest cart with live server-authoritative calculations,
   * coupon discounts, and availability checks.
   */
  static async getCart(ownerInput: string | CartOwner): Promise<CartSummary> {
    const owner = normalizeOwner(ownerInput);
    const cart = await this.getOrCreateCart(owner);

    const fullCart = await db.cart.findUnique({
      where: { id: cart.id },
      include: {
        items: {
          orderBy: { createdAt: "asc" },
          include: {
            variant: {
              include: {
                product: {
                  include: {
                    images: {
                      orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
                      take: 1,
                    },
                  },
                },
                inventory: true,
              },
            },
          },
        },
      },
    });

    if (!fullCart) {
      throw AppError.notFound("Cart not found");
    }

    let subtotal = 0;
    let totalMrp = 0;
    let estimatedGst = 0;
    let totalItemCount = 0;
    let hasUnavailableItems = false;

    const formattedItems: FormattedCartItem[] = fullCart.items.map((item) => {
      const variant = item.variant;
      const product = variant.product;
      const inventory = variant.inventory;

      const unitSellingPrice = Number(variant.sellingPrice);
      const unitMrp = Number(variant.mrp);
      const gstPercentage = Number(product.gstPercentage);
      const stockAvailable = inventory?.stockAvailable ?? 0;

      const lineSellingPrice = unitSellingPrice * item.quantity;
      const lineMrp = unitMrp * item.quantity;
      const lineDiscount = Math.max(0, lineMrp - lineSellingPrice);

      let isAvailable = true;
      let unavailabilityReason: FormattedCartItem["unavailabilityReason"] = undefined;

      if (!product.isActive || !variant.isActive) {
        isAvailable = false;
        unavailabilityReason = "PRODUCT_UNAVAILABLE";
        hasUnavailableItems = true;
      } else if (stockAvailable <= 0) {
        isAvailable = false;
        unavailabilityReason = "OUT_OF_STOCK";
        hasUnavailableItems = true;
      } else if (item.quantity > stockAvailable) {
        isAvailable = false;
        unavailabilityReason = "INSUFFICIENT_STOCK";
        hasUnavailableItems = true;
      }

      // Add to valid cart totals only if item is currently available
      if (isAvailable) {
        subtotal += lineSellingPrice;
        totalMrp += lineMrp;
        totalItemCount += item.quantity;
        // Embedded GST calculation: Price * (GST% / (100 + GST%))
        const itemGst = lineSellingPrice * (gstPercentage / (100 + gstPercentage));
        estimatedGst += itemGst;
      }

      return {
        id: item.id,
        variantId: variant.id,
        productId: product.id,
        name: product.name,
        slug: product.slug,
        sku: variant.sku,
        weightGrams: Number(variant.weightGrams),
        unit: variant.unit,
        packageType: variant.packageType,
        primaryImageUrl: product.images[0]?.imageUrl ?? null,
        unitMrp,
        unitSellingPrice,
        quantity: item.quantity,
        lineMrp,
        lineSellingPrice,
        lineDiscount,
        gstPercentage,
        stockAvailable,
        isAvailable,
        unavailabilityReason,
      };
    });

    // Calculate coupon discount if a coupon code is stored on the cart
    let couponDiscount = 0;
    let appliedCoupon: AppliedCouponInfo | null = null;
    let couponError: string | null = null;

    if (fullCart.couponCode && subtotal > 0) {
      try {
        const couponResult = await CouponService.validateAndCalculateDiscount(
          fullCart.couponCode,
          subtotal,
          owner.userId
        );
        couponDiscount = couponResult.discountAmount;
        appliedCoupon = {
          code: couponResult.code,
          discountType: couponResult.discountType,
          discountValue: couponResult.discountValue,
          maxDiscountAmount: couponResult.maxDiscountAmount,
          discountAmount: couponResult.discountAmount,
        };
      } catch (err: any) {
        couponError = err?.message || "Applied coupon is no longer valid for this cart.";
        couponDiscount = 0;
        appliedCoupon = null;
      }
    }

    const finalSubtotal = Math.max(0, Math.round((subtotal - couponDiscount) * 100) / 100);
    const totalCatalogSavings = Math.max(0, totalMrp - subtotal);
    const totalSavings = Math.round((totalCatalogSavings + couponDiscount) * 100) / 100;
    const isCheckoutReady =
      formattedItems.length > 0 && formattedItems.every((item) => item.isAvailable);

    return {
      id: fullCart.id,
      userId: fullCart.userId ?? null,
      guestSessionToken: fullCart.guestSessionToken ?? null,
      items: formattedItems,
      totalItemCount,
      uniqueItemCount: formattedItems.length,
      subtotal: Math.round(subtotal * 100) / 100,
      couponDiscount,
      finalSubtotal,
      appliedCoupon,
      couponError,
      totalMrp: Math.round(totalMrp * 100) / 100,
      totalSavings,
      estimatedGst: Math.round(estimatedGst * 100) / 100,
      isCheckoutReady,
      hasUnavailableItems,
      updatedAt: fullCart.updatedAt,
    };
  }

  /**
   * Applies a coupon code to the customer's or guest's cart after full validation.
   */
  static async applyCoupon(ownerInput: string | CartOwner, code: string): Promise<CartSummary> {
    const owner = normalizeOwner(ownerInput);
    const cart = await this.getOrCreateCart(owner);
    const currentCart = await this.getCart(owner);

    if (currentCart.items.length === 0 || currentCart.subtotal <= 0) {
      throw AppError.validation("Cannot apply coupon to an empty cart.");
    }

    // Validate coupon against current subtotal
    const validationResult = await CouponService.validateAndCalculateDiscount(
      code,
      currentCart.subtotal,
      owner.userId
    );

    await db.cart.update({
      where: { id: cart.id },
      data: { couponCode: validationResult.code },
    });

    return await this.getCart(owner);
  }

  /**
   * Removes any applied coupon code from the cart.
   */
  static async removeCoupon(ownerInput: string | CartOwner): Promise<CartSummary> {
    const owner = normalizeOwner(ownerInput);
    const cart = await this.getOrCreateCart(owner);

    await db.cart.update({
      where: { id: cart.id },
      data: { couponCode: null },
    });

    return await this.getCart(owner);
  }

  /**
   * Adds a product variant to the customer's or guest's cart with inventory availability gating.
   */
  static async addItem(
    ownerInput: string | CartOwner,
    input: AddCartItemInput
  ): Promise<CartSummary> {
    const owner = normalizeOwner(ownerInput);

    // 1. Resolve variant (supports both DB UUIDs and storefront static IDs / SKU / slug)
    const variant = await this.resolveVariant({
      variantId: input.variantId,
      sku: input.sku,
      productSlug: input.productSlug,
      weightGrams: input.weightGrams,
    });

    if (!variant) {
      if (!UUID_REGEX.test(input.variantId) && !input.sku && !input.productSlug) {
        throw AppError.validation("Invalid product variant ID.");
      }
      throw AppError.notFound("The requested product variant is not available.");
    }

    if (!variant.isActive || !variant.product.isActive) {
      throw AppError.notFound("The requested product variant is not available.");
    }

    // 2. Validate resolved UUID + quantity bounds via AddToCartSchema
    const validated = AddToCartSchema.parse({
      variantId: variant.id,
      quantity: input.quantity ?? 1,
    });
    const { variantId, quantity } = validated;

    const availableStock = variant.inventory?.stockAvailable ?? 0;
    if (availableStock <= 0) {
      throw AppError.insufficientStock(
        `'${variant.product.name} (${variant.sku})' is currently out of stock.`
      );
    }

    const cart = await this.getOrCreateCart(owner);

    // 3. Check if item is already in cart
    const existingItem = await db.cartItem.findUnique({
      where: {
        uq_cart_variant: {
          cartId: cart.id,
          variantId,
        },
      },
    });

    const targetQuantity = existingItem ? existingItem.quantity + quantity : quantity;

    if (targetQuantity > availableStock) {
      throw AppError.insufficientStock(
        `Cannot add ${quantity} more item(s). Total requested (${targetQuantity}) exceeds available stock of ${availableStock}.`
      );
    }

    if (targetQuantity > 99) {
      throw AppError.validation("Maximum allowed quantity per product variant is 99 units.");
    }

    // 4. Upsert cart item
    await db.cartItem.upsert({
      where: {
        uq_cart_variant: {
          cartId: cart.id,
          variantId,
        },
      },
      update: {
        quantity: targetQuantity,
      },
      create: {
        cartId: cart.id,
        variantId,
        quantity: targetQuantity,
      },
    });

    return await this.getCart(owner);
  }

  /**
   * Updates the quantity of an existing cart item with inventory validation.
   */
  static async updateItemQuantity(
    ownerInput: string | CartOwner,
    itemId: string,
    input: z.infer<typeof UpdateCartItemSchema>
  ): Promise<CartSummary> {
    const owner = normalizeOwner(ownerInput);
    const validated = UpdateCartItemSchema.parse(input);
    const { quantity } = validated;

    const cart = await this.getOrCreateCart(owner);

    const item = await db.cartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
      include: {
        variant: {
          include: {
            product: true,
            inventory: true,
          },
        },
      },
    });

    if (!item) {
      throw AppError.notFound("Cart item not found in your cart.");
    }

    const availableStock = item.variant.inventory?.stockAvailable ?? 0;

    if (quantity > availableStock) {
      throw AppError.insufficientStock(
        `Cannot set quantity to ${quantity}. Only ${availableStock} units are currently available in stock.`
      );
    }

    await db.cartItem.update({
      where: { id: itemId },
      data: { quantity },
    });

    return await this.getCart(owner);
  }

  /**
   * Removes a specific item from the cart.
   */
  static async removeItem(ownerInput: string | CartOwner, itemId: string): Promise<CartSummary> {
    const owner = normalizeOwner(ownerInput);
    const cart = await this.getOrCreateCart(owner);

    const item = await db.cartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
    });

    if (!item) {
      throw AppError.notFound("Cart item not found in your cart.");
    }

    await db.cartItem.delete({
      where: { id: itemId },
    });

    return await this.getCart(owner);
  }

  /**
   * Clears all items from the cart.
   */
  static async clearCart(ownerInput: string | CartOwner): Promise<CartSummary> {
    const owner = normalizeOwner(ownerInput);
    const cart = await this.getOrCreateCart(owner);

    await db.cartItem.deleteMany({
      where: { cartId: cart.id },
    });

    return await this.getCart(owner);
  }

  /**
   * Merges a server-stored guest cart (identified by guestSessionToken) into an
   * authenticated user's cart upon login or registration, then removes the guest cart.
   */
  static async mergeGuestCartIntoUser(
    guestSessionToken: string,
    userId: string
  ): Promise<CartSummary> {
    const guestCart = await db.cart.findUnique({
      where: { guestSessionToken },
      include: {
        items: {
          include: {
            variant: {
              include: {
                product: true,
                inventory: true,
              },
            },
          },
        },
      },
    });

    const userCart = await this.getOrCreateCart({ userId });

    if (!guestCart || guestCart.id === userCart.id) {
      return await this.getCart({ userId });
    }

    for (const guestItem of guestCart.items) {
      const variant = guestItem.variant;
      if (!variant || !variant.isActive || !variant.product.isActive) {
        continue;
      }

      const availableStock = variant.inventory?.stockAvailable ?? 0;
      if (availableStock <= 0) {
        continue;
      }

      const existing = await db.cartItem.findUnique({
        where: {
          uq_cart_variant: {
            cartId: userCart.id,
            variantId: guestItem.variantId,
          },
        },
      });

      const desiredQty = (existing ? existing.quantity : 0) + guestItem.quantity;
      const clampedQty = Math.min(99, availableStock, desiredQty);
      if (clampedQty <= 0) continue;

      await db.cartItem.upsert({
        where: {
          uq_cart_variant: {
            cartId: userCart.id,
            variantId: guestItem.variantId,
          },
        },
        update: { quantity: clampedQty },
        create: {
          cartId: userCart.id,
          variantId: guestItem.variantId,
          quantity: clampedQty,
        },
      });
    }

    if (guestCart.couponCode && !userCart.couponCode) {
      await db.cart.update({
        where: { id: userCart.id },
        data: { couponCode: guestCart.couponCode },
      });
    }

    // Delete merged guest cart
    await db.cart.delete({
      where: { id: guestCart.id },
    });

    return await this.getCart({ userId });
  }

  /**
   * Merges an array of client-side guest cart items (e.g., from localStorage fallback)
   * into an authenticated user's cart.
   */
  static async mergeItemsIntoUserCart(
    userId: string,
    items: AddCartItemInput[]
  ): Promise<CartSummary> {
    const userCart = await this.getOrCreateCart({ userId });

    for (const rawItem of items) {
      const qty = Math.max(1, Math.min(99, Math.floor(Number(rawItem.quantity) || 1)));
      let variant = null;
      try {
        variant = await this.resolveVariant({
          variantId: rawItem.variantId,
          sku: rawItem.sku,
          productSlug: rawItem.productSlug,
          weightGrams: rawItem.weightGrams,
        });
      } catch {
        // Skip invalid or discontinued guest items without blocking valid items
        continue;
      }

      if (!variant || !variant.isActive || !variant.product.isActive) {
        continue;
      }

      const availableStock = variant.inventory?.stockAvailable ?? 0;
      if (availableStock <= 0) {
        continue;
      }

      const existing = await db.cartItem.findUnique({
        where: {
          uq_cart_variant: {
            cartId: userCart.id,
            variantId: variant.id,
          },
        },
      });

      const desiredQty = (existing ? existing.quantity : 0) + qty;
      const clampedQty = Math.min(99, availableStock, desiredQty);
      if (clampedQty <= 0) continue;

      await db.cartItem.upsert({
        where: {
          uq_cart_variant: {
            cartId: userCart.id,
            variantId: variant.id,
          },
        },
        update: { quantity: clampedQty },
        create: {
          cartId: userCart.id,
          variantId: variant.id,
          quantity: clampedQty,
        },
      });
    }

    return await this.getCart({ userId });
  }
}
