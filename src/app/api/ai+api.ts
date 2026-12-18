import { requireClerkUser } from "@/lib/server/clerk";
import { AiCoachService, OpenAIConfigError } from "@/lib/server/aiCoachService";
import { openAIErrorResponse } from "@/lib/server/aiCoachHttp";

export async function POST(request: Request) {
  const auth = await requireClerkUser(request);
  if ("response" in auth) return auth.response;

  let json: { exerciseName?: unknown };
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (
    typeof json.exerciseName !== "string" ||
    json.exerciseName.trim().length < 1 ||
    json.exerciseName.length > 80
  ) {
    return Response.json(
      { error: "Exercise name is required" },
      { status: 400 }
    );
  }

  try {
    const advice = await new AiCoachService().generateTrainingAdvice({
      exerciseName: json.exerciseName.trim(),
      level: "beginner",
      requestedTopic: "beginner",
    });
    return Response.json({
      message: [
        `## ${advice.title}`,
        "## Equipment Required",
        "Xem hướng dẫn theo thiết bị thực tế của bài tập.",
        "## Instructions",
        ...advice.instructions.map((item) => `- ${item}`),
        "## Tips",
        ...advice.tips.map((item) => `- ${item}`),
        "## Safety",
        ...advice.safety.map((item) => `- ${item}`),
      ].join("\n\n"),
    });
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