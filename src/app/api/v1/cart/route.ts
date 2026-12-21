import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { requireAuth, getOptionalAuth } from "@/lib/auth/guards";
import { resolveCartOwner } from "@/lib/cart/resolve-cart-owner";
import { getRequestId } from "@/lib/request-context";
import { CartService } from "@/services/cart.service";

export async function GET(req: NextRequest) {
  const requestId = await getRequestId();
  try {
    const user = await getOptionalAuth(req);
    const owner = await resolveCartOwner(req, { createGuestIfMissing: true });

    if (!user) {
      const guestCart = await CartService.getCart(owner);
      return apiSuccess(
        {
          ...guestCart,
          isGuest: true,
        },
        200,
        { requestId, isGuest: true }
      );
    }

    const cart = await CartService.getCart(owner);
    return apiSuccess(
      {
        ...cart,
        isGuest: false,
      },
      200,
      { requestId, isGuest: false }
    );
  } catch (error) {
    return apiError(error, requestId);
  }
}

export async function DELETE(req: NextRequest) {
  const requestId = await getRequestId();
  try {
    const user = await requireAuth(req);
    const cart = await CartService.clearCart(user.id);
    return apiSuccess(cart, 200, { requestId });
  } catch (error) {
    return apiError(error, requestId);
  }
}
