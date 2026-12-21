import { NextRequest } from "next/server";
import { AuthService } from "@/services/auth.service";
import { apiSuccess, apiError } from "@/lib/api-response";
import { validateRequest } from "@/lib/validation";
import { LoginSchema } from "@/lib/validation/auth.schema";
import {
  clearGuestCartCookie,
  enforceRateLimit,
  getGuestCartTokenFromRequest,
  setSessionCookie,
} from "@/lib/auth";
import { CartService } from "@/services/cart.service";
import { getRequestId } from "@/lib/request-context";

export async function POST(request: NextRequest) {
  const requestId = await getRequestId();

  try {
    // 1. Enforce rate limiting on login endpoint (Max 10 attempts / 5 mins per IP)
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "127.0.0.1";
    await enforceRateLimit({
      key: `login_${ip}`,
      limit: 10,
      windowSeconds: 300,
    });

    // 2. Validate request
    const body = await request.json();
    const validatedData = await validateRequest(LoginSchema, body);

    // 3. Authenticate
    const result = await AuthService.login({
      ...validatedData,
      ipAddress: ip,
      userAgent: request.headers.get("user-agent") || undefined,
    });

    // 4. Set secure session cookie
    await setSessionCookie(result.token);

    // 5. Merge any active guest cart into the authenticated user's cart
    try {
      const guestToken = await getGuestCartTokenFromRequest(request);
      if (guestToken && result.user?.id) {
        await CartService.mergeGuestCartIntoUser(guestToken, result.user.id);
        await clearGuestCartCookie();
      }
    } catch (mergeErr) {
      console.warn("[Login] Non-blocking guest cart merge warning:", mergeErr);
    }

    return apiSuccess(result, 200, { requestId });
  } catch (error) {
    return apiError(error, requestId);
  }
}
