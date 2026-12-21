import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { resolveCartOwner } from "@/lib/cart/resolve-cart-owner";
import { getRequestId } from "@/lib/request-context";
import { CartService } from "@/services/cart.service";

export async function POST(req: NextRequest) {
  const requestId = await getRequestId();
  try {
    const owner = await resolveCartOwner(req, { createGuestIfMissing: true });
    const body = await req.json();
    const cart = await CartService.addItem(owner, body);
    return apiSuccess(cart, 201, { requestId });
  } catch (error) {
    return apiError(error, requestId);
  }
}
