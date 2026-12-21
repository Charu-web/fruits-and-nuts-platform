import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readRepoFile(relativePath: string): string {
    return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

test("Issue 1: PDP Add to Bag resets addSuccessMessage when item is removed from cart", () => {
    const pdpClient = readRepoFile("src/components/catalog/pdp-client-view.tsx");

    assert.match(pdpClient, /items:\s*cartItems/);
    assert.match(pdpClient, /const isVariantInCart = cartItems\.some\(/);
    assert.match(pdpClient, /if \(!isVariantInCart\)\s*\{\s*setAddSuccessMessage\(false\);/);
});

test("Issue 2: Cart drawer free-delivery progress resets immediately when cart is empty", () => {
    const cartDrawer = readRepoFile("src/components/cart/cart-drawer.tsx");

    assert.match(cartDrawer, /items\.length === 0 \? 0 : Math\.min\(100/);
    assert.match(cartDrawer, /freeShippingProgress === 0 \? "transition-none" : "transition-all duration-500"/);
});

test("Issue 3: Mobile header tightens 375px right-edge spacing without breaking desktop", () => {
    const header = readRepoFile("src/components/layout/header.tsx");

    assert.match(header, /gap-0\.5 sm:gap-1\.5 2xl:gap-2 shrink-0 pr-0\.5 sm:pr-0/);
    assert.match(header, /min-w-\[34px\] min-h-\[34px\]/);
});

test("Issue 4: WhatsApp CTAs in Cart Drawer and Cart Page render semantic <a> links when configured", () => {
    const cartDrawer = readRepoFile("src/components/cart/cart-drawer.tsx");
    const cartPage = readRepoFile("src/app/cart/page.tsx");

    for (const src of [cartDrawer, cartPage]) {
        assert.match(src, /whatsappLinkResult\?\.isConfigured && whatsappLinkResult\.url/);
        assert.match(src, /<a\s+href=\{whatsappLinkResult\.url\}\s+target="_blank"\s+rel="noopener noreferrer"/);
    }
});

test("Issue 5: Optimized product images exist and are well under 1 MB", () => {
    const giftBox = fs.statSync(path.join(repoRoot, "public/images/products/bespoke-gift-box.jpg")).size;
    const chiaSeeds = fs.statSync(path.join(repoRoot, "public/images/products/chia-seeds.jpg")).size;

    assert.ok(giftBox > 10_000 && giftBox < 1_000_000, `bespoke-gift-box.jpg size out of range: ${giftBox}`);
    assert.ok(chiaSeeds > 10_000 && chiaSeeds < 1_000_000, `chia-seeds.jpg size out of range: ${chiaSeeds}`);
});
