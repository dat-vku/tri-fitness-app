import { z } from "zod";
import { requireClerkUser } from "@/lib/server/clerk";
import { AiCoachService, OpenAIConfigError } from "@/lib/server/aiCoachService";
import { openAIErrorResponse } from "@/lib/server/aiCoachHttp";
import { isCoachManagementRateLimited } from "@/lib/server/aiCoachRateLimit";

const summarySchema = z.object({
  exerciseName: z.string().trim().min(1).max(80),
  totalReps: z.number().int().min(0).max(10_000),
  validReps: z.number().int().min(0).max(10_000),
  invalidReps: z.number().int().min(0).max(10_000),
  averageFormScore: z.number().min(0).max(100),
  duration: z.number().int().min(0).max(86_400),
  detectedErrors: z.array(z.string().max(80)).max(20),
  errorFrequency: z.record(z.string(), z.number().int().min(0).max(10_000)),
  improvementHistory: z.array(z.object({
    formScore: z.number().min(0).max(100),
  })).max(20).optional(),
});

export async function POST(request: Request) {
  const auth = await requireClerkUser(request);
  if ("response" in auth) return auth.response;

  if (isCoachManagementRateLimited(auth.userId)) {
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
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = summarySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Invalid workout summary payload" }, { status: 400 });
  }
  if (parsed.data.validReps + parsed.data.invalidReps !== parsed.data.totalReps) {
    return Response.json(
      { error: "Invalid rep totals", code: "INVALID_REPS" },
      { status: 400 }
    );
  }

  try {
    const summary = await new AiCoachService().analyzeWorkoutSession(parsed.data);
    return Response.json(summary);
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
