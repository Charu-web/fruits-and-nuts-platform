"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { getProductImageUrl } from "@/lib/catalog/product-asset-registry";
import { getProductAndVariantById } from "@/lib/catalog/storefront-catalog";

export interface CartProductSnapshot {
  productId?: string;
  productName: string;
  productSlug: string;
  sku?: string;
  weightGrams: number;
  unit?: string;
  packageType?: string;
  unitPrice: number;
  mrp?: number;
  imageUrl?: string | null;
  stockAvailable?: number;
  isAvailable?: boolean;
  stockStatus?: string;
}

export interface AddToCartOptions {
  openDrawer?: boolean;
  productSnapshot?: CartProductSnapshot;
}

export interface CartItemData {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  sku: string;
  weightGrams: number;
  unit: string;
  packageType: string;
  unitPrice: number;
  mrp: number;
  quantity: number;
  lineTotal: number;
  imageUrl?: string | null;
  stockAvailable?: number;
  variant: {
    id: string;
    weightGrams: number;
    sellingPrice: number;
    mrp: number;
    product?: {
      name: string;
      slug: string;
      images?: { imageUrl: string }[];
    };
  };
}

export interface CartSummaryData {
  subtotal: number;
  discount: number;
  totalMrp: number;
  discountSavings: number;
  couponDiscount: number;
  couponCode: string | null;
  shippingFee: number;
  freeShippingThreshold: number;
  giftWrapFee: number;
  giftWrapEnabled: boolean;
  giftMessage?: string | null;
  finalPayable: number;
  itemCount: number;
}

export interface CartObject {
  items: CartItemData[];
  summary: CartSummaryData;
  coupon: { code: string } | null;
}

interface CartContextType {
  items: CartItemData[];
  summary: CartSummaryData;
  cart: CartObject;
  isLoading: boolean;
  isCartLoading: boolean;
  isCartHydrated: boolean;
  cartError: string | null;
  clearCartError: () => void;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  addToCart: (
    variantId: string,
    quantity?: number,
    options?: AddToCartOptions
  ) => Promise<void>;
  addItem: (
    variantId: string,
    quantity?: number,
    options?: AddToCartOptions
  ) => Promise<void>;
  updateQuantity: (itemId: string, quantity: number) => Promise<void>;
  updateItemQuantity: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  applyCoupon: (code: string) => Promise<{ success: boolean; message: string }>;
  removeCoupon: () => Promise<void>;
  toggleGiftWrap: (enabled: boolean, message?: string) => Promise<void>;
  setGiftMessage: (message: string | null) => void;
  refreshCart: () => Promise<void>;
}

const GUEST_CART_STORAGE_KEY = "fn_guest_cart_items";
const GIFT_WRAP_STORAGE_KEY = "fn_gift_wrap_enabled";
const GIFT_MESSAGE_STORAGE_KEY = "fn_gift_message";

const INITIAL_SUMMARY: CartSummaryData = {
  subtotal: 0,
  discount: 0,
  totalMrp: 0,
  discountSavings: 0,
  couponDiscount: 0,
  couponCode: null,
  shippingFee: 0,
  freeShippingThreshold: 999,
  giftWrapFee: 0,
  giftWrapEnabled: false,
  giftMessage: null,
  finalPayable: 0,
  itemCount: 0,
};

const CartContext = createContext<CartContextType | undefined>(undefined);

function readStoredGiftWrap(hasItems: boolean): {
  isWrap: boolean;
  storedMsg: string | null;
} {
  if (typeof window === "undefined") {
    return { isWrap: false, storedMsg: null };
  }
  if (!hasItems) {
    try {
      localStorage.removeItem(GIFT_WRAP_STORAGE_KEY);
      localStorage.removeItem(GIFT_MESSAGE_STORAGE_KEY);
    } catch {}
    return { isWrap: false, storedMsg: null };
  }
  try {
    const rawWrap = localStorage.getItem(GIFT_WRAP_STORAGE_KEY);
    const isWrap = rawWrap ? Boolean(JSON.parse(rawWrap)) : false;
    const storedMsg = localStorage.getItem(GIFT_MESSAGE_STORAGE_KEY);
    return { isWrap, storedMsg: isWrap ? storedMsg || null : null };
  } catch {
    return { isWrap: false, storedMsg: null };
  }
}

function readLocalGuestItems(): CartItemData[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item: any) => item && item.variantId && Number(item.quantity) > 0)
      .map((item: CartItemData) => {
        const imageUrl =
          (item.productSlug ? getProductImageUrl(item.productSlug) : null) ||
          item.imageUrl ||
          null;
        const unitPrice = Number(item.unitPrice ?? item.variant?.sellingPrice ?? 0);
        const mrp = Number(item.mrp ?? item.variant?.mrp ?? unitPrice);
        const quantity = Math.max(1, Math.min(99, Math.floor(Number(item.quantity) || 1)));
        const weightGrams = Number(item.weightGrams ?? item.variant?.weightGrams ?? 0);
        return {
          ...item,
          unitPrice,
          mrp,
          quantity,
          weightGrams,
          lineTotal: unitPrice * quantity,
          imageUrl,
          variant: {
            id: item.variantId,
            weightGrams,
            sellingPrice: unitPrice,
            mrp,
            product: {
              name: item.productName || item.variant?.product?.name || "Gourmet Item",
              slug: item.productSlug || item.variant?.product?.slug || "",
              images: imageUrl ? [{ imageUrl }] : item.variant?.product?.images,
            },
          },
        };
      });
  } catch {
    return [];
  }
}

function formatServerCartResponse(data: any): {
  items: CartItemData[];
  summary: CartSummaryData;
} {
  const rawItems = Array.isArray(data?.items) ? data.items : [];
  const formattedItems: CartItemData[] = rawItems.map((item: any) => {
    const productName =
      item.name ||
      item.productName ||
      item.variant?.product?.name ||
      "Gourmet Item";
    const productSlug =
      item.slug || item.productSlug || item.variant?.product?.slug || "";
    const sku = item.sku || item.variant?.sku || "";
    const weightGrams = Number(
      item.weightGrams ?? item.variant?.weightGrams ?? 0
    );
    const unit = item.unit || item.variant?.unit || "GRAMS";
    const packageType = item.packageType || item.variant?.packageType || "POUCH";
    const unitPrice = Number(
      item.unitSellingPrice ??
        item.unitPrice ??
        item.variant?.sellingPrice ??
        0
    );
    const mrp = Number(
      item.unitMrp ?? item.mrp ?? item.variant?.mrp ?? unitPrice
    );
    const quantity = Math.max(1, Number(item.quantity || 1));
    const lineTotal = Number(
      item.lineSellingPrice ?? item.lineTotal ?? unitPrice * quantity
    );
    const imageUrl =
      (productSlug ? getProductImageUrl(productSlug) : null) ||
      item.primaryImageUrl ||
      item.imageUrl ||
      item.variant?.product?.images?.[0]?.imageUrl ||
      null;
    const stockAvailable =
      item.stockAvailable !== undefined
        ? Number(item.stockAvailable)
        : item.variant?.inventory?.stockAvailable !== undefined
        ? Number(item.variant.inventory.stockAvailable)
        : 50;

    return {
      id: item.id,
      variantId: item.variantId,
      productId: item.productId || item.variant?.productId || "",
      productName,
      productSlug,
      sku,
      weightGrams,
      unit,
      packageType,
      unitPrice,
      mrp,
      quantity,
      lineTotal,
      imageUrl,
      stockAvailable,
      variant: {
        id: item.variantId,
        weightGrams,
        sellingPrice: unitPrice,
        mrp,
        product: {
          name: productName,
          slug: productSlug,
          images: imageUrl ? [{ imageUrl }] : item.variant?.product?.images,
        },
      },
    };
  });

  const subtotal =
    data?.subtotal !== undefined
      ? Number(data.subtotal)
      : formattedItems.reduce((acc, i) => acc + i.lineTotal, 0);
  const totalMrp =
    data?.totalMrp !== undefined
      ? Number(data.totalMrp)
      : formattedItems.reduce((acc, i) => acc + i.mrp * i.quantity, 0);
  const totalItems =
    data?.totalItemCount !== undefined
      ? Number(data.totalItemCount)
      : formattedItems.reduce((acc, i) => acc + i.quantity, 0);
  const shippingFee = subtotal >= 999 || subtotal === 0 ? 0 : 75;
  const couponDiscount = Number(data?.couponDiscount || 0);
  const couponCode = data?.appliedCoupon?.code || data?.couponCode || null;

  const { isWrap, storedMsg } = readStoredGiftWrap(formattedItems.length > 0);
  const giftWrapFee = isWrap ? 50 : 0;

  return {
    items: formattedItems,
    summary: {
      subtotal,
      discount: couponDiscount,
      totalMrp,
      discountSavings: Math.max(0, totalMrp - subtotal),
      couponDiscount,
      couponCode,
      shippingFee,
      freeShippingThreshold: 999,
      giftWrapFee,
      giftWrapEnabled: isWrap,
      giftMessage: storedMsg,
      finalPayable: Math.max(
        0,
        subtotal - couponDiscount + shippingFee + giftWrapFee
      ),
      itemCount: totalItems,
    },
  };
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItemData[]>([]);
  const [summary, setSummary] = useState<CartSummaryData>(INITIAL_SUMMARY);
  const [isLoading, setIsLoading] = useState(false);
  const [isCartHydrated, setIsCartHydrated] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);

  const itemsRef = useRef<CartItemData[]>([]);
  const summaryRef = useRef<CartSummaryData>(INITIAL_SUMMARY);
  const pendingAddRef = useRef<Set<string>>(new Set());
  const mergeInFlightRef = useRef<Promise<any> | null>(null);

  const commitState = useCallback(
    (
      nextItems: CartItemData[],
      nextSummary: CartSummaryData,
      persistGuestItems = false
    ) => {
      itemsRef.current = nextItems;
      summaryRef.current = nextSummary;
      setItems(nextItems);
      setSummary(nextSummary);

      if (typeof window !== "undefined") {
        try {
          if (persistGuestItems) {
            localStorage.setItem(
              GUEST_CART_STORAGE_KEY,
              JSON.stringify(nextItems)
            );
          }
          localStorage.setItem(
            GIFT_WRAP_STORAGE_KEY,
            JSON.stringify(nextSummary.giftWrapEnabled)
          );
          if (nextSummary.giftMessage) {
            localStorage.setItem(
              GIFT_MESSAGE_STORAGE_KEY,
              nextSummary.giftMessage
            );
          } else {
            localStorage.removeItem(GIFT_MESSAGE_STORAGE_KEY);
          }
        } catch {}
      }
    },
    []
  );

  const buildSummaryFromItems = useCallback(
    (
      currentItems: CartItemData[],
      couponCode: string | null = null,
      couponDiscount = 0,
      giftWrap = false,
      giftMessage: string | null = null
    ): CartSummaryData => {
      const subtotal = currentItems.reduce((acc, i) => acc + i.lineTotal, 0);
      const totalMrp = currentItems.reduce(
        (acc, i) => acc + i.mrp * i.quantity,
        0
      );
      const totalItems = currentItems.reduce((acc, i) => acc + i.quantity, 0);
      const shippingFee = subtotal >= 999 || subtotal === 0 ? 0 : 75;
      const effectiveWrap = currentItems.length > 0 ? giftWrap : false;
      const giftWrapFee = effectiveWrap ? 50 : 0;
      const effectiveCouponDiscount =
        currentItems.length > 0 ? Math.min(subtotal, couponDiscount) : 0;

      return {
        subtotal,
        discount: effectiveCouponDiscount,
        totalMrp,
        discountSavings: Math.max(0, totalMrp - subtotal),
        couponDiscount: effectiveCouponDiscount,
        couponCode: currentItems.length > 0 ? couponCode : null,
        shippingFee,
        freeShippingThreshold: 999,
        giftWrapFee,
        giftWrapEnabled: effectiveWrap,
        giftMessage: effectiveWrap ? giftMessage || null : null,
        finalPayable: Math.max(
          0,
          subtotal - effectiveCouponDiscount + shippingFee + giftWrapFee
        ),
        itemCount: totalItems,
      };
    },
    []
  );

  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);
  const toggleDrawer = useCallback(() => setIsDrawerOpen((prev) => !prev), []);
  const clearCartError = useCallback(() => setCartError(null), []);

  const applyServerCart = useCallback(
    (data: any) => {
      const formatted = formatServerCartResponse(data);
      commitState(formatted.items, formatted.summary, false);
    },
    [commitState]
  );

  const refreshCart = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/v1/cart", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          // If authenticated and offline guest items exist in localStorage, merge them once with an in-flight lock
          const localGuestItems = readLocalGuestItems();
          if (json.data.userId && localGuestItems.length > 0) {
            try {
              if (!mergeInFlightRef.current) {
                mergeInFlightRef.current = fetch("/api/v1/cart/merge", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    items: localGuestItems.map((i) => ({
                      variantId: i.variantId,
                      quantity: i.quantity,
                      sku: i.sku || undefined,
                      productSlug: i.productSlug || undefined,
                      weightGrams: i.weightGrams || undefined,
                    })),
                  }),
                })
                  .then(async (mergeRes) => {
                    if (!mergeRes.ok) return null;
                    const mergeJson = await mergeRes.json().catch(() => null);
                    if (mergeJson?.success && mergeJson?.data) {
                      try {
                        localStorage.removeItem(GUEST_CART_STORAGE_KEY);
                      } catch {}
                      return mergeJson.data;
                    }
                    return null;
                  })
                  .finally(() => {
                    mergeInFlightRef.current = null;
                  });
              }

              const mergedData = await mergeInFlightRef.current;
              if (mergedData) {
                applyServerCart(mergedData);
                return;
              }
            } catch (mergeErr) {
              console.warn("Guest cart merge warning:", mergeErr);
            }
          }

          // If server cart is empty (guest) but localStorage has fallback items, sync them up
          if (
            !json.data.userId &&
            (!json.data.items || json.data.items.length === 0) &&
            localGuestItems.length > 0
          ) {
            const { isWrap, storedMsg } = readStoredGiftWrap(true);
            const localSummary = buildSummaryFromItems(
              localGuestItems,
              null,
              0,
              isWrap,
              storedMsg
            );
            commitState(localGuestItems, localSummary, true);
            return;
          }

          applyServerCart(json.data);
          return;
        }
      }

      // Offline / server unavailable fallback from localStorage
      const localItems = readLocalGuestItems();
      const { isWrap, storedMsg } = readStoredGiftWrap(localItems.length > 0);
      const localSummary = buildSummaryFromItems(
        localItems,
        null,
        0,
        isWrap,
        storedMsg
      );
      commitState(localItems, localSummary, false);
    } catch (err) {
      console.error("Failed to load cart:", err);
      const localItems = readLocalGuestItems();
      const { isWrap, storedMsg } = readStoredGiftWrap(localItems.length > 0);
      const localSummary = buildSummaryFromItems(
        localItems,
        null,
        0,
        isWrap,
        storedMsg
      );
      commitState(localItems, localSummary, false);
    } finally {
      setIsCartHydrated(true);
      setIsLoading(false);
    }
  }, [applyServerCart, buildSummaryFromItems, commitState]);

  useEffect(() => {
    refreshCart();

    const handleAuthChanged = (event: Event) => {
      const customEvent = event as CustomEvent<{ action?: string }>;
      if (customEvent.detail?.action === "logout") {
        // Reset only in-memory UI state and re-hydrate guest session without mutating any server user cart
        setIsDrawerOpen(false);
        setCartError(null);
        commitState([], INITIAL_SUMMARY, false);
      }
      refreshCart();
    };
    window.addEventListener("fn-auth-changed", handleAuthChanged);
    return () => {
      window.removeEventListener("fn-auth-changed", handleAuthChanged);
    };
  }, [commitState, refreshCart]);

  const addToCart = async (
    variantId: string,
    quantity = 1,
    options?: AddToCartOptions
  ) => {
    if (!variantId) return;
    const safeQuantity = Math.max(1, Math.min(99, Math.floor(Number(quantity) || 1)));
    const shouldOpenDrawer = options?.openDrawer !== false;
    const snapshot = options?.productSnapshot;

    // Prevent duplicate concurrent requests for the same variant
    if (pendingAddRef.current.has(variantId)) {
      return;
    }

    // Immediate client-side out-of-stock guard
    if (
      snapshot?.isAvailable === false ||
      snapshot?.stockStatus === "OUT_OF_STOCK" ||
      (snapshot?.stockAvailable !== undefined && snapshot.stockAvailable <= 0)
    ) {
      const msg = `${snapshot.productName || "This product"} is currently out of stock.`;
      setCartError(msg);
      throw new Error(msg);
    }

    pendingAddRef.current.add(variantId);
    setIsLoading(true);
    setCartError(null);

    try {
      const staticMatch = getProductAndVariantById(variantId);
      const payload = {
        variantId,
        quantity: safeQuantity,
        sku: snapshot?.sku || staticMatch?.variant?.sku,
        productSlug: snapshot?.productSlug || staticMatch?.product?.slug,
        weightGrams: snapshot?.weightGrams ?? staticMatch?.variant?.weightGrams,
      };

      let shouldFallbackToLocal = false;

      try {
        const res = await fetch("/api/v1/cart/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const json = await res.json().catch(() => null);

        if (res.ok && json?.success && json?.data) {
          applyServerCart(json.data);
          if (shouldOpenDrawer) openDrawer();
          return;
        }

        // Respect authoritative 4xx stock / validation errors (do NOT bypass out-of-stock!)
        if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 404) {
          const errMessage =
            json?.error?.message || "Unable to add this item to your cart.";
          setCartError(errMessage);
          throw new Error(errMessage);
        }

        // 401, 404 (e.g. unseeded dev item), or 5xx -> fall back to local guest cart
        shouldFallbackToLocal = true;
      } catch (networkErr: any) {
        if (
          networkErr instanceof Error &&
          !shouldFallbackToLocal &&
          networkErr.message &&
          !networkErr.message.toLowerCase().includes("fetch") &&
          !networkErr.message.toLowerCase().includes("network")
        ) {
          throw networkErr;
        }
        shouldFallbackToLocal = true;
      }

      if (shouldFallbackToLocal) {
        // Local guest fallback supports BOTH live productSnapshot (DB UUIDs) and static catalog items
        const matched = staticMatch;

        if (matched && (matched.product.stockStatus === "OUT_OF_STOCK" || matched.variant.isAvailable === false)) {
          const msg = `${matched.product.name} is currently out of stock.`;
          setCartError(msg);
          throw new Error(msg);
        }

        const resolvedName = snapshot?.productName || matched?.product.name;
        const resolvedSlug = snapshot?.productSlug || matched?.product.slug || "";
        const resolvedPrice =
          snapshot?.unitPrice ?? matched?.variant.sellingPrice;

        if (!resolvedName || resolvedPrice === undefined) {
          const msg = "Unable to add item to cart. Please refresh and try again.";
          setCartError(msg);
          throw new Error(msg);
        }

        const resolvedMrp = snapshot?.mrp ?? matched?.variant.mrp ?? resolvedPrice;
        const resolvedWeight =
          snapshot?.weightGrams ?? matched?.variant.weightGrams ?? 250;
        const resolvedUnit = snapshot?.unit || matched?.variant.unit || "GRAMS";
        const resolvedSku = snapshot?.sku || matched?.variant.sku || "";
        const resolvedPackage =
          snapshot?.packageType || matched?.variant.packageType || "POUCH";
        const resolvedImage =
          snapshot?.imageUrl ||
          matched?.product.primaryImage?.imageUrl ||
          (resolvedSlug ? getProductImageUrl(resolvedSlug) : null);
        const resolvedProductId =
          snapshot?.productId || matched?.product.id || variantId;
        const resolvedStock = snapshot?.stockAvailable ?? 50;

        const prevItems = itemsRef.current;
        const existingIdx = prevItems.findIndex(
          (i) => i.variantId === variantId
        );

        let updatedItems: CartItemData[];
        if (existingIdx > -1) {
          const nextQty = Math.min(99, prevItems[existingIdx].quantity + safeQuantity);
          if (nextQty > resolvedStock) {
            const msg = `Only ${resolvedStock} units are currently available in stock.`;
            setCartError(msg);
            throw new Error(msg);
          }
          updatedItems = prevItems.map((item, idx) =>
            idx === existingIdx
              ? {
                  ...item,
                  quantity: nextQty,
                  lineTotal: nextQty * item.unitPrice,
                }
              : item
          );
        } else {
          const newItem: CartItemData = {
            id: `guest-item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            variantId,
            productId: resolvedProductId,
            productName: resolvedName,
            productSlug: resolvedSlug,
            sku: resolvedSku,
            weightGrams: resolvedWeight,
            unit: resolvedUnit,
            packageType: resolvedPackage,
            unitPrice: resolvedPrice,
            mrp: resolvedMrp,
            quantity: safeQuantity,
            lineTotal: resolvedPrice * safeQuantity,
            imageUrl: resolvedImage,
            stockAvailable: resolvedStock,
            variant: {
              id: variantId,
              weightGrams: resolvedWeight,
              sellingPrice: resolvedPrice,
              mrp: resolvedMrp,
              product: {
                name: resolvedName,
                slug: resolvedSlug,
                images: resolvedImage ? [{ imageUrl: resolvedImage }] : undefined,
              },
            },
          };
          updatedItems = [...prevItems, newItem];
        }

        const curSummary = summaryRef.current;
        const nextSummary = buildSummaryFromItems(
          updatedItems,
          curSummary.couponCode,
          curSummary.couponDiscount,
          curSummary.giftWrapEnabled,
          curSummary.giftMessage || null
        );
        commitState(updatedItems, nextSummary, true);
        if (shouldOpenDrawer) openDrawer();
      }
    } finally {
      pendingAddRef.current.delete(variantId);
      setIsLoading(false);
    }
  };

  const updateQuantity = async (itemId: string, quantity: number) => {
    if (quantity <= 0) {
      await removeItem(itemId);
      return;
    }
    const safeQty = Math.min(99, Math.floor(Number(quantity) || 1));
    setIsLoading(true);
    setCartError(null);

    try {
      const isLocalGuestId = itemId.startsWith("guest-item-");
      if (!isLocalGuestId) {
        try {
          const res = await fetch(`/api/v1/cart/items/${itemId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quantity: safeQty }),
          });
          const json = await res.json().catch(() => null);
          if (res.ok && json?.success && json?.data) {
            applyServerCart(json.data);
            return;
          }
          if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 404) {
            setCartError(json?.error?.message || "Unable to update quantity.");
            return;
          }
        } catch {}
      }

      // Local guest update fallback
      const updated = itemsRef.current.map((item) =>
        item.id === itemId
          ? {
              ...item,
              quantity: safeQty,
              lineTotal: safeQty * item.unitPrice,
            }
          : item
      );
      const curSummary = summaryRef.current;
      const nextSummary = buildSummaryFromItems(
        updated,
        curSummary.couponCode,
        curSummary.couponDiscount,
        curSummary.giftWrapEnabled,
        curSummary.giftMessage || null
      );
      commitState(updated, nextSummary, true);
    } finally {
      setIsCartHydrated(true);
      setIsLoading(false);
    }
  };

  const removeItem = async (itemId: string) => {
    setIsLoading(true);
    setCartError(null);
    try {
      const isLocalGuestId = itemId.startsWith("guest-item-");
      if (!isLocalGuestId) {
        try {
          const res = await fetch(`/api/v1/cart/items/${itemId}`, {
            method: "DELETE",
          });
          const json = await res.json().catch(() => null);
          if (res.ok && json?.success && json?.data) {
            applyServerCart(json.data);
            return;
          }
        } catch {}
      }

      // Local guest remove fallback
      const updated = itemsRef.current.filter((item) => item.id !== itemId);
      const curSummary = summaryRef.current;
      const keepWrap = updated.length > 0 ? curSummary.giftWrapEnabled : false;
      const keepMsg = updated.length > 0 ? curSummary.giftMessage || null : null;
      const nextSummary = buildSummaryFromItems(
        updated,
        curSummary.couponCode,
        curSummary.couponDiscount,
        keepWrap,
        keepMsg
      );
      commitState(updated, nextSummary, true);
    } finally {
      setIsCartHydrated(true);
      setIsLoading(false);
    }
  };

  const applyCoupon = async (code: string) => {
    try {
      const res = await fetch("/api/v1/cart/coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          applyServerCart(json.data);
          return {
            success: true,
            message: `Coupon '${code}' applied successfully!`,
          };
        }
      }
    } catch {}

    // Verified local promotional coupons
    const upper = code.trim().toUpperCase();
    if (upper === "ROYAL10" || upper === "WELCOME10") {
      const curSummary = summaryRef.current;
      const disc = Math.round(curSummary.subtotal * 0.1);
      const nextSummary: CartSummaryData = {
        ...curSummary,
        couponCode: upper,
        couponDiscount: disc,
        discount: disc,
        finalPayable: Math.max(
          0,
          curSummary.subtotal - disc + curSummary.shippingFee + curSummary.giftWrapFee
        ),
      };
      commitState(itemsRef.current, nextSummary, false);
      return {
        success: true,
        message: `Promo Code '${upper}' applied (10% discount)!`,
      };
    }
    return { success: false, message: "Invalid or expired coupon code." };
  };

  const removeCoupon = async () => {
    try {
      const res = await fetch("/api/v1/cart/coupon", { method: "DELETE" });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          applyServerCart(json.data);
          return;
        }
      }
    } catch {}
    const curSummary = summaryRef.current;
    const nextSummary: CartSummaryData = {
      ...curSummary,
      couponCode: null,
      couponDiscount: 0,
      discount: 0,
      finalPayable:
        curSummary.subtotal + curSummary.shippingFee + curSummary.giftWrapFee,
    };
    commitState(itemsRef.current, nextSummary, false);
  };

  const toggleGiftWrap = async (enabled: boolean, message?: string) => {
    const curSummary = summaryRef.current;
    const msg = message !== undefined ? message : curSummary.giftMessage || null;
    const nextSummary: CartSummaryData = {
      ...curSummary,
      giftWrapEnabled: enabled,
      giftWrapFee: enabled ? 50 : 0,
      giftMessage: enabled ? msg || null : null,
      finalPayable: Math.max(
        0,
        curSummary.subtotal +
          (enabled ? 50 : 0) +
          curSummary.shippingFee -
          curSummary.couponDiscount
      ),
    };
    commitState(itemsRef.current, nextSummary, false);
  };

  const setGiftMessage = (message: string | null) => {
    const curSummary = summaryRef.current;
    const nextSummary: CartSummaryData = {
      ...curSummary,
      giftMessage: message,
    };
    commitState(itemsRef.current, nextSummary, false);
  };

  const cart: CartObject = {
    items,
    summary,
    coupon: summary.couponCode ? { code: summary.couponCode } : null,
  };

  return (
    <CartContext.Provider
      value={{
        items,
        summary,
        cart,
        isLoading,
        isCartLoading: isLoading,
        isCartHydrated,
        cartError,
        clearCartError,
        isDrawerOpen,
        openDrawer,
        closeDrawer,
        toggleDrawer,
        addToCart,
        addItem: addToCart,
        updateQuantity,
        updateItemQuantity: updateQuantity,
        removeItem,
        applyCoupon,
        removeCoupon,
        toggleGiftWrap,
        setGiftMessage,
        refreshCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
