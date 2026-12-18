import { requireClerkUser } from "@/lib/server/clerk";
import { AiCoachService, OpenAIConfigError } from "@/lib/server/aiCoachService";
import { openAIErrorResponse } from "@/lib/server/aiCoachHttp";

export async function GET(request: Request) {
  const auth = await requireClerkUser(request);
  if ("response" in auth) return auth.response;

  try {
    const result = await new AiCoachService().verifyModelAvailability();
    return Response.json({
      connected: true,
      model: result.model,
    });
  } catch (error) {
    if (error instanceof OpenAIConfigError) {
      return Response.json(
        { error: "AI Coach is not configured", code: "AI_COACH_NOT_CONFIGURED", connected: false },
        { status: 503 }
      );
    }
    return openAIErrorResponse(error);
  }
}
