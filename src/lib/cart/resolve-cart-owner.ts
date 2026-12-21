import crypto from "crypto";
import { NextRequest } from "next/server";
import {
  clearGuestCartCookie,
  getGuestCartTokenFromRequest,
  getSessionUserFromRequest,
  setGuestCartCookie,
} from "@/lib/auth/cookies";
import { CartOwner, CartService } from "@/services/cart.service";

/**
 * Resolves the active cart owner for an incoming API request.
 * - Authenticated users receive `{ userId }` (and any leftover guest cart cookie is automatically merged).
 * - Guest users receive `{ guestSessionToken }` backed by an HttpOnly `fn_guest_cart` cookie.
 */
export async function resolveCartOwner(
  req: NextRequest,
  options: { createGuestIfMissing?: boolean } = { createGuestIfMissing: true }
): Promise<CartOwner> {
  const user = await getSessionUserFromRequest(req);
  const guestToken = await getGuestCartTokenFromRequest(req);

  if (user && user.isActive) {
    if (guestToken) {
      try {
        await CartService.mergeGuestCartIntoUser(guestToken, user.id);
        await clearGuestCartCookie();
      } catch (err) {
        console.warn("[Cart] Auto-merge of guest cart cookie skipped:", err);
      }
    }
    return { userId: user.id };
  }

  if (guestToken) {
    return { guestSessionToken: guestToken };
  }

  const newToken = crypto.randomUUID();
  if (options.createGuestIfMissing !== false) {
    await setGuestCartCookie(newToken);
  }
  return { guestSessionToken: newToken };
}
