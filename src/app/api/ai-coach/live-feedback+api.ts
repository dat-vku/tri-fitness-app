import { z } from "zod";
import { requireClerkUser } from "@/lib/server/clerk";
import { AiCoachService, OpenAIConfigError } from "@/lib/server/aiCoachService";
import { openAIErrorResponse } from "@/lib/server/aiCoachHttp";
import { isLiveFeedbackRateLimited } from "@/lib/server/aiCoachRateLimit";

const livePayloadSchema = z.object({
  exercise: z.enum(["Squat"]),
  sessionId: z.string().min(8).max(128),
  currentReps: z.number().int().min(0).max(10_000),
  validReps: z.number().int().min(0).max(10_000),
  formScore: z.number().min(0).max(100).nullable(),
  detectedErrors: z.array(z.object({
    code: z.enum([
      "KNEE_VALGUS",
      "INSUFFICIENT_DEPTH",
      "EXCESSIVE_FORWARD_LEAN",
      "HEEL_LIFT",
      "UNSTABLE_MOVEMENT",
      "POOR_BODY_TRACKING",
    ]),
    severity: z.enum(["low", "medium", "high"]),
    count: z.number().int().min(1).max(10_000),
    side: z.enum(["left", "right", "both", "none"]).optional(),
  })).max(6),
  jointAngles: z.record(z.string(), z.number().min(0).max(360)).refine(
    (angles) => Object.keys(angles).length <= 20
  ),
  movementState: z.enum(["STANDING", "DESCENDING", "BOTTOM", "ASCENDING", "COMPLETED"]),
  confidence: z.number().min(0).max(1),
});

const sessionOwners = new Map<string, { userId: string; expiresAt: number }>();

function bindAndVerifySession(sessionId: string, userId: string) {
  const now = Date.now();
  for (const [ownedSessionId, session] of sessionOwners) {
    if (session.expiresAt <= now) sessionOwners.delete(ownedSessionId);
  }

  const owner = sessionOwners.get(sessionId);
  if (!owner) {
    if (sessionOwners.size >= 1000) return false;
    sessionOwners.set(sessionId, {
      userId,
      expiresAt: now + 2 * 60 * 60 * 1000,
    });
    return true;
  }
  return owner.userId === userId;
}

export async function POST(request: Request) {
  const auth = await requireClerkUser(request);
  if ("response" in auth) return auth.response;

  if (isLiveFeedbackRateLimited(auth.userId)) {
    return Response.json(
      { error: "Too many AI Coach requests", code: "RATE_LIMITED" },
      { status: 429 }
    );
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 32_768) {
    return Response.json(
      { error: "Request body too large", code: "PAYLOAD_TOO_LARGE" },
      { status: 413 }
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON body", code: "INVALID_JSON" },
      { status: 400 }
    );
  }

  const parsed = livePayloadSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid live feedback payload", code: "INVALID_PAYLOAD" },
      { status: 400 }
    );
  }

  if (parsed.data.validReps > parsed.data.currentReps) {
    return Response.json(
      { error: "validReps cannot exceed currentReps", code: "INVALID_REPS" },
      { status: 400 }
    );
  }

  if (!bindAndVerifySession(parsed.data.sessionId, auth.userId)) {
    return Response.json(
      { error: "Session does not belong to the authenticated user", code: "FORBIDDEN_SESSION" },
      { status: 403 }
    );
  }

  try {
    const feedback = await new AiCoachService().generateLiveFeedback(parsed.data);
    return Response.json(feedback);
  } catch (error) {
    if (error instanceof OpenAIConfigError) {
      return Response.json(
        { error: "AI Coach is not configured", code: "AI_COACH_NOT_CONFIGURED" },
        { status: 503 }
      );
    }
    return openAIErrorResponse(error);
  }
}
