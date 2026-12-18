import { z } from "zod";
import { requireClerkUser } from "@/lib/server/clerk";
import { AiCoachService, OpenAIConfigError } from "@/lib/server/aiCoachService";
import { openAIErrorResponse } from "@/lib/server/aiCoachHttp";
import { isCoachManagementRateLimited } from "@/lib/server/aiCoachRateLimit";

const adviceSchema = z.object({
  exerciseName: z.string().trim().min(1).max(80),
  level: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  requestedTopic: z.enum(["equipment", "form", "safety", "beginner"]).optional(),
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

  const parsed = adviceSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Invalid exercise advice payload" }, { status: 400 });
  }

  try {
    const advice = await new AiCoachService().generateTrainingAdvice(parsed.data);
    return Response.json(advice);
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
