import { createClerkClient } from "@clerk/backend";

export async function requireClerkUser(request: Request): Promise<
  | { ok: true; userId: string }
  | { ok: false; response: Response }
> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  const publishableKey =
    process.env.CLERK_PUBLISHABLE_KEY ||
    process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

  if (!secretKey || !publishableKey) {
    return {
      ok: false,
      response: Response.json(
        { error: "Server authentication is not configured" },
        { status: 503 }
      ),
    };
  }

  let requestState;
  try {
    const clerk = createClerkClient({ secretKey, publishableKey });
    requestState = await clerk.authenticateRequest(request);
  } catch {
    return {
      ok: false,
      response: Response.json(
        { error: "Authentication could not be verified", code: "AUTH_VERIFICATION_FAILED" },
        { status: 401 }
      ),
    };
  }

  if (!requestState.isAuthenticated) {
    return {
      ok: false,
      response: Response.json(
        { error: "Unauthorized" },
        { status: 401 }
      ),
    };
  }

  const auth = requestState.toAuth();
  if (!auth.isAuthenticated || !auth.userId) {
    return {
      ok: false,
      response: Response.json(
        { error: "Unauthorized" },
        { status: 401 }
      ),
    };
  }

  return { ok: true, userId: auth.userId };
}
