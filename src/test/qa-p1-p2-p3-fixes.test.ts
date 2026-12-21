import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readRepoFile(relativePath: string): string {
    return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

test("P1-1: Shop sort resets page to 1 and guards against stale responses for price_desc/price_asc", () => {
    const listingView = readRepoFile("src/components/catalog/product-listing-view.tsx");
    const productService = readRepoFile("src/services/product.service.ts");

    assert.match(listingView, /fetchIdRef\s*=\s*React\.useRef\(0\)/);
    assert.match(listingView, /if \(requestId !== fetchIdRef\.current\) return;/);
    assert.match(listingView, /setSortOption\(e\.target\.value\);\s*setCurrentPage\(1\);/);
    assert.match(productService, /if \(sort === "price_asc"\)/);
    assert.match(productService, /if \(sort === "price_desc"\)/);
    assert.match(
        productService,
        /\(b\.priceRange\?\.minSellingPrice \?\? 0\) - \(a\.priceRange\?\.minSellingPrice \?\? 0\)/
    );
});

test("P1-2: Product Detail Page always emits description and apex canonical URL", () => {
    const pdpPage = readRepoFile("src/app/product/[slug]/page.tsx");

    assert.match(pdpPage, /const canonicalUrl = `https:\/\/fruitsandnuts\.co\.in\/product\/\$\{slug\}`;/);
    assert.match(pdpPage, /const resolvedDescription =/);
    assert.match(pdpPage, /description:\s*resolvedDescription/);
    assert.match(pdpPage, /canonical:\s*canonicalUrl/);
});

test("P2-3: PDP renders data-driven stock availability indicator without hardcoding In Stock", () => {
    const pdpClient = readRepoFile("src/components/catalog/pdp-client-view.tsx");

    assert.match(pdpClient, /selectedVariant\?\.stockStatus === "OUT_OF_STOCK"/);
    assert.match(pdpClient, /selectedVariant\?\.stockStatus === "LOW_STOCK"/);
    assert.match(pdpClient, /selectedVariant\?\.isAvailable \?/);
    assert.match(pdpClient, /In Stock/);
});

test("P2-4: Product listing does not nest a second <main> landmark inside root layout", () => {
    const listingView = readRepoFile("src/components/catalog/product-listing-view.tsx");

    assert.doesNotMatch(listingView, /<main\b/);
    assert.match(listingView, /<section aria-label="Product catalogue results"/);
});

test("P2-5 & P3-6: Homepage Bestseller pills wrap cleanly and category cards use real product assets", () => {
    const homePage = readRepoFile("src/app/page.tsx");

    assert.match(homePage, /flex flex-wrap items-center gap-2/);
    assert.match(homePage, /name: "Nutrient Seeds"[\s\S]*?image: "\/images\/products\/chia-seeds\.jpg"/);
    assert.match(homePage, /name: "Royal Gift Packs"[\s\S]*?image: "\/images\/products\/bespoke-gift-box\.jpg"/);
});

test("P3-7: Wishlist weight label includes space between value and unit", () => {
    const wishlistPage = readRepoFile("src/app/wishlist/page.tsx");

    assert.match(wishlistPage, /\$\{item\.weightGrams\} \$\{item\.unit \|\| "g"\}/);
});

test("P3-8 & P3-9: Checkout validates mobile/PIN patterns and uses singular/plural Item(s) wording", () => {
    const checkoutPage = readRepoFile("src/app/checkout/page.tsx");

    assert.match(checkoutPage, /pattern="\[0-9\]\{10\}"/);
    assert.match(checkoutPage, /pattern="\[0-9\]\{6\}"/);
    assert.match(checkoutPage, /Review Your Order \(\{items\.length\} \{items\.length === 1 \? "Item" : "Items"\}\)/);
});
