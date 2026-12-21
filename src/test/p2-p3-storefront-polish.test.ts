import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readRepoFile(relativePath: string): string {
    return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

test("P2-1: Checkout waits for CartContext hydration before rendering empty-cart state", () => {
    const cartContext = readRepoFile("src/components/cart/cart-context.tsx");
    const checkoutPage = readRepoFile("src/app/checkout/page.tsx");

    assert.match(cartContext, /isCartHydrated:\s*boolean;/);
    assert.match(cartContext, /const \[isCartHydrated,\s*setIsCartHydrated\]\s*=\s*useState\(false\);/);
    assert.match(cartContext, /setIsCartHydrated\(true\);/);
    assert.match(checkoutPage, /isCartHydrated/);
    assert.match(checkoutPage, /if \(!isCartHydrated \|\| \(isCartLoading && items\.length === 0\)\)/);
});

test("P2-2: Cart drawer layers panel above backdrop and sticky header", () => {
    const cartDrawer = readRepoFile("src/components/cart/cart-drawer.tsx");

    assert.match(cartDrawer, /z-\[70\]/);
    assert.match(cartDrawer, /fixed inset-0 z-0/);
    assert.match(cartDrawer, /fixed inset-y-0 right-0 z-10/);
    assert.match(cartDrawer, /onClick=\{closeDrawer\}/);
});

test("P2-3: Packaging label replaces all underscores with spaces", () => {
    const cartDrawer = readRepoFile("src/components/cart/cart-drawer.tsx");

    assert.match(cartDrawer, /item\.packageType\.replace\(\/_\/g,\s*" "\)/);
    assert.doesNotMatch(cartDrawer, /item\.packageType\.replace\("_",\s*" "\)/);
    assert.equal("STAND_UP_POUCH".replace(/_/g, " "), "STAND UP POUCH");
    assert.equal("GIFT_TIN_BOX".replace(/_/g, " "), "GIFT TIN BOX");
});

test("P2-4: Cart page quantity buttons expose product-specific aria-labels", () => {
    const cartPage = readRepoFile("src/app/cart/page.tsx");

    assert.match(cartPage, /aria-label=\{`Decrease quantity of \$\{/);
    assert.match(cartPage, /aria-label=\{`Increase quantity of \$\{/);
});

test("P3-5: Shop product listing renders only one Active Filters bar", () => {
    const listingView = readRepoFile("src/components/catalog/product-listing-view.tsx");
    const activeFilterMatches = listingView.match(/Active Filters:/g) ?? [];

    assert.equal(activeFilterMatches.length, 1, "Expected exactly one Active Filters bar");
    assert.match(listingView, /Clear All/);
});

test("P3-6: Wishlist page does not pass duplicate Home breadcrumb", () => {
    const wishlistPage = readRepoFile("src/app/wishlist/page.tsx");

    assert.doesNotMatch(wishlistPage, /label:\s*"Home"/);
    assert.match(wishlistPage, /items=\{\[\s*\{\s*label:\s*"Wishlist"\s*\},?\s*\]\}/);
});

test("P3-7: Child pages do not duplicate '| M/S Fruits & Nuts' in top-level metadata titles", () => {
    const pageFiles = [
        "src/app/shop/page.tsx",
        "src/app/product/[slug]/page.tsx",
        "src/app/category/[slug]/page.tsx",
        "src/app/about/page.tsx",
        "src/app/gifting/page.tsx",
        "src/app/food-safety-compliance/page.tsx",
        "src/app/privacy-policy/page.tsx",
        "src/app/refund-policy/page.tsx",
        "src/app/shipping-policy/page.tsx",
        "src/app/terms-and-conditions/page.tsx",
    ];

    for (const file of pageFiles) {
        const content = readRepoFile(file);
        const topLevelTitleMatch = content.match(/^\s*title:\s*["'`](.+?)["'`]/m);
        if (topLevelTitleMatch) {
            assert.doesNotMatch(
                topLevelTitleMatch[1],
                /\|\s*M\/S Fruits & Nuts/,
                `${file} top-level title should not duplicate '| M/S Fruits & Nuts'`
            );
        }
    }
});

test("P3-8: Canonical URLs use production apex domain https://fruitsandnuts.co.in", () => {
    const seoFiles = [
        "src/app/layout.tsx",
        "src/app/robots.ts",
        "src/app/sitemap.ts",
        "src/app/shop/page.tsx",
        "src/app/product/[slug]/page.tsx",
        "src/app/category/[slug]/page.tsx",
        "src/app/build-your-own-box/layout.tsx",
        "src/app/contact/layout.tsx",
        "src/app/faq/layout.tsx",
        "src/app/stores/layout.tsx",
        "src/app/taste-map/layout.tsx",
    ];

    for (const file of seoFiles) {
        const content = readRepoFile(file);
        assert.doesNotMatch(
            content,
            /https:\/\/www\.fruitsandnuts\.co\.in/,
            `${file} should use apex https://fruitsandnuts.co.in instead of www`
        );
        assert.match(
            content,
            /https:\/\/fruitsandnuts\.co\.in/,
            `${file} should reference https://fruitsandnuts.co.in`
        );
    }
});
