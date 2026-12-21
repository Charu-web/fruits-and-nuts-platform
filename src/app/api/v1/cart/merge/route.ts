import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, apiError } from "@/lib/api-response";
import { requireAuth } from "@/lib/auth/guards";
import { clearGuestCartCookie, getGuestCartTokenFromRequest } from "@/lib/auth/cookies";
import { getRequestId } from "@/lib/request-context";
import { CartService } from "@/services/cart.service";

const MergeCartSchema = z.object({
  items: z
    .array(
      z.object({
        variantId: z.string().min(1),
        quantity: z.number().int().min(1).max(99).default(1),
        sku: z.string().optional(),
        productSlug: z.string().optional(),
        weightGrams: z.number().optional(),
      })
    )
    .default([]),
});

export async function POST(req: NextRequest) {
  const requestId = await getRequestId();
  try {
    const user = await requireAuth(req);
    const body = await req.json().catch(() => ({ items: [] }));
    const validated = MergeCartSchema.parse(body);

    const guestToken = await getGuestCartTokenFromRequest(req);
    if (guestToken) {
      await CartService.mergeGuestCartIntoUser(guestToken, user.id);
      await clearGuestCartCookie();
    }

    const cart =
      validated.items.length > 0
        ? await CartService.mergeItemsIntoUserCart(user.id, validated.items)
        : await CartService.getCart(user.id);

    return apiSuccess(cart, 200, { requestId });
  } catch (error) {
    return apiError(error, requestId);
  }
}
