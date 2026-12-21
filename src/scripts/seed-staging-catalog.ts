import { PrismaClient, WeightUnit } from "@prisma/client";
import { STOREFRONT_PRODUCTS } from "../lib/catalog/storefront-catalog";
import { getProductImageUrl } from "../lib/catalog/product-asset-registry";

const STAGING_PROJECT_REF = "iawsprjwmlucbvkupbro";
const prisma = new PrismaClient();

function normalizeWeightUnit(unit?: string): WeightUnit {
  const upper = (unit || "GRAMS").toUpperCase();
  if (upper === "KILOGRAMS" || upper === "KG") return WeightUnit.KILOGRAMS;
  if (upper === "LITRES" || upper === "L") return WeightUnit.LITRES;
  if (upper === "PIECES" || upper === "PCS") return WeightUnit.PIECES;
  return WeightUnit.GRAMS;
}

function mapCategorySlug(rawSlug?: string): string {
  switch ((rawSlug || "").toLowerCase()) {
    case "dry-fruits":
      return "dry-fruits";
    case "dates":
    case "dates-khajoor":
      return "dates-khajoor";
    case "seeds":
    case "super-seeds":
      return "seeds";
    case "tea":
    case "artisan-tea":
      return "tea";
    case "chocolates":
    case "bites":
      return "chocolates";
    case "mouth-fresheners":
      return "mouth-fresheners";
    case "combos":
      return "combos";
    case "gifting":
      return "gifting";
    case "pantry":
    case "specialty":
      return "specialty";
    default:
      return "fruits-and-nuts";
  }
}

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  if (!dbUrl.includes(STAGING_PROJECT_REF)) {
    throw new Error(
      `Refusing to run staging catalog seed: DATABASE_URL does not target staging project '${STAGING_PROJECT_REF}'.`
    );
  }

  console.log("🌱 Starting idempotent bulk staging catalog seed...");

  const categories = await prisma.category.findMany({
    select: { id: true, slug: true },
  });
  const categoryBySlug = new Map(categories.map((c) => [c.slug, c.id]));
  const defaultCategoryId =
    categoryBySlug.get("fruits-and-nuts") ?? categories[0]?.id;

  if (!defaultCategoryId) {
    throw new Error(
      "No categories found in staging database. Run `npm run prisma:seed` first."
    );
  }

  // 1. Bulk insert missing products (idempotent via skipDuplicates on unique slug / skuBase)
  const productRows = STOREFRONT_PRODUCTS.map((product) => {
    const mappedCatSlug = mapCategorySlug(
      product.category?.slug || product.collectionGroup
    );
    const categoryId = categoryBySlug.get(mappedCatSlug) ?? defaultCategoryId;
    const skuBase = `FN-${product.slug
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .slice(0, 48)}`;

    return {
      categoryId,
      name: product.name,
      slug: product.slug,
      skuBase,
      description: `${product.name} — Handpicked, freshly packed gourmet selection for M/S Fruits & Nuts.`,
      gstPercentage: 5.0,
      isActive: true,
      isFeatured: Boolean(product.isBestseller),
      isByobEligible: true,
      shelfLifeMonths: 9,
    };
  });

  const createdProducts = await prisma.product.createMany({
    data: productRows,
    skipDuplicates: true,
  });

  const dbProducts = await prisma.product.findMany({
    select: { id: true, slug: true },
  });
  const productIdBySlug = new Map(dbProducts.map((p) => [p.slug, p.id]));

  // 2. Bulk insert missing primary images
  const existingPrimaryImages = await prisma.productImage.findMany({
    where: { isPrimary: true },
    select: { productId: true },
  });
  const hasPrimaryImage = new Set(existingPrimaryImages.map((i) => i.productId));

  const imageRows = STOREFRONT_PRODUCTS.flatMap((product) => {
    const productId = productIdBySlug.get(product.slug);
    const imageUrl =
      product.primaryImage?.imageUrl || getProductImageUrl(product.slug);
    if (!productId || !imageUrl || hasPrimaryImage.has(productId)) return [];
    return [
      {
        productId,
        storageKey: imageUrl,
        imageUrl,
        altText: product.primaryImage?.altText || product.name,
        sortOrder: 0,
        isPrimary: true,
      },
    ];
  });

  const createdImages =
    imageRows.length > 0
      ? await prisma.productImage.createMany({
          data: imageRows,
          skipDuplicates: true,
        })
      : { count: 0 };

  // 3. Bulk insert missing variants (idempotent via skipDuplicates on unique sku / uq_product_weight_pkg)
  const variantRows = STOREFRONT_PRODUCTS.flatMap((product) => {
    const productId = productIdBySlug.get(product.slug);
    if (!productId) return [];
    return (product.variants || []).map((v) => {
      const weightGrams = Number(v.weightGrams || 250);
      const packageType = v.packageType || "STAND_UP_POUCH";
      const sku =
        v.sku ||
        `FN-${product.slug
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "-")
          .slice(0, 36)}-${weightGrams}G`;
      return {
        productId,
        sku,
        weightGrams,
        unit: normalizeWeightUnit(v.unit),
        packageType,
        mrp: Number(v.mrp || v.sellingPrice || 500),
        sellingPrice: Number(v.sellingPrice || 400),
        isActive: v.isAvailable !== false,
      };
    });
  });

  const createdVariants = await prisma.productVariant.createMany({
    data: variantRows,
    skipDuplicates: true,
  });

  // 4. Bulk insert missing inventory rows (idempotent via skipDuplicates on variantId PK)
  const dbVariants = await prisma.productVariant.findMany({
    select: { id: true, isActive: true },
  });
  const inventoryRows = dbVariants.map((v) => ({
    variantId: v.id,
    stockAvailable: v.isActive ? 50 : 0,
    stockReserved: 0,
    safetyBufferThreshold: 10,
  }));

  const createdInventory = await prisma.inventory.createMany({
    data: inventoryRows,
    skipDuplicates: true,
  });

  const [totalProducts, totalVariants, totalInventory, totalImages] =
    await Promise.all([
      prisma.product.count(),
      prisma.productVariant.count(),
      prisma.inventory.count(),
      prisma.productImage.count(),
    ]);

  console.log(
    `✅ Created this run: products=${createdProducts.count}, variants=${createdVariants.count}, inventory=${createdInventory.count}, images=${createdImages.count}`
  );
  console.log(
    `📊 Staging DB totals: products=${totalProducts}, variants=${totalVariants}, inventory=${totalInventory}, images=${totalImages}`
  );
}

main()
  .catch((err) => {
    console.error("❌ Staging catalog seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
