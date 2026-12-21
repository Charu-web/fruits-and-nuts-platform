export interface GuestWishlistItem {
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
  mrp: number;
  sellingPrice: number;
  discountPercentage: number;
  stockAvailable: number;
  stockStatus: string;
  isAvailable: boolean;
}

const WISHLIST_SLUGS_KEY = "fn_wishlist";
const WISHLIST_ITEMS_KEY = "fn_wishlist_items";

let cachedIsAuthenticated: boolean | null = null;

export function setWishlistAuthState(isAuth: boolean): void {
  cachedIsAuthenticated = isAuth;
}

export function getWishlistAuthState(): boolean | null {
  return cachedIsAuthenticated;
}

export function readGuestWishlistItems(): GuestWishlistItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(WISHLIST_ITEMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((i) => i && (i.slug || i.id)) : [];
  } catch {
    return [];
  }
}

export function readGuestWishlistSlugs(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(WISHLIST_SLUGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeGuestWishlistItems(items: GuestWishlistItem[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(WISHLIST_ITEMS_KEY, JSON.stringify(items));
    localStorage.setItem(
      WISHLIST_SLUGS_KEY,
      JSON.stringify(items.map((i) => i.slug || i.id))
    );
  } catch {}
}

export function addGuestWishlistItem(item: GuestWishlistItem): boolean {
  if (typeof window === "undefined") return false;
  try {
    const current = readGuestWishlistItems();
    const exists = current.some(
      (i) =>
        i.slug === item.slug ||
        i.id === item.id ||
        i.variantId === item.variantId
    );
    const next = exists
      ? current.map((i) =>
          i.slug === item.slug || i.id === item.id || i.variantId === item.variantId
            ? item
            : i
        )
      : [...current, item];
    writeGuestWishlistItems(next);
    return true;
  } catch {
    return false;
  }
}

export function removeGuestWishlistItem(keys: {
  id?: string;
  slug?: string;
  variantId?: string;
}): boolean {
  if (typeof window === "undefined") return false;
  try {
    const current = readGuestWishlistItems();
    const next = current.filter(
      (i) =>
        i.id !== keys.id &&
        i.slug !== keys.slug &&
        i.variantId !== keys.variantId
    );
    writeGuestWishlistItems(next);
    return true;
  } catch {
    return false;
  }
}

export function isItemInGuestWishlist(keys: {
  id?: string;
  slug?: string;
  variantId?: string;
}): boolean {
  const items = readGuestWishlistItems();
  if (
    items.some(
      (i) =>
        (keys.id && i.id === keys.id) ||
        (keys.slug && i.slug === keys.slug) ||
        (keys.variantId && i.variantId === keys.variantId)
    )
  ) {
    return true;
  }
  const slugs = readGuestWishlistSlugs();
  return Boolean(
    (keys.id && slugs.includes(keys.id)) ||
      (keys.slug && slugs.includes(keys.slug))
  );
}
