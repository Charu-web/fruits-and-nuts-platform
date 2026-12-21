import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { resolveCartOwner } from "@/lib/cart/resolve-cart-owner";
import { getRequestId } from "@/lib/request-context";
import { CartService } from "@/services/cart.service";
import { ApplyCouponSchema } from "@/lib/validation/coupon.schema";

export async function POST(req: NextRequest) {
  const requestId = await getRequestId();
  try {
    const owner = await resolveCartOwner(req, { createGuestIfMissing: true });
    const body = await req.json();
    const validated = ApplyCouponSchema.parse(body);
    const cart = await CartService.applyCoupon(owner, validated.code);
    return apiSuccess(cart, 200, { requestId });
  } catch (error) {
    return apiError(error, requestId);
  }
}

export async function DELETE(req: NextRequest) {
  const requestId = await getRequestId();
  try {
    const owner = await resolveCartOwner(req, { createGuestIfMissing: false });
    const cart = await CartService.removeCoupon(owner);
    return apiSuccess(cart, 200, { requestId });
  } catch (error) {
    return apiError(error, requestId);
  }
}
