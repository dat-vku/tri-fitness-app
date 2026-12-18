import OpenAI from "openai";
import { z } from "zod";

export const liveFeedbackSchema = z.object({
  status: z.enum(["info", "success", "warning", "danger"]),
  title: z.string().min(1).max(80),
  message: z.string().min(1).max(280),
  correction: z.string().max(280),
  priority: z.enum(["low", "medium", "high"]),
  speak: z.boolean(),
});

export const workoutSummarySchema = z.object({
  overallAssessment: z.string().max(500),
  strengths: z.array(z.string().max(200)).max(5),
  weaknesses: z.array(z.string().max(200)).max(5),
  mainErrors: z.array(z.string().max(200)).max(5),
  improvementSuggestions: z.array(z.string().max(250)).max(5),
  nextWorkoutAdvice: z.string().max(500),
});

export const exerciseAdviceSchema = z.object({
  title: z.string().min(1).max(80),
  instructions: z.array(z.string().max(240)).min(1).max(8),
  tips: z.array(z.string().max(240)).max(8),
  safety: z.array(z.string().max(240)).max(8),
});

export type LiveFeedback = z.infer<typeof liveFeedbackSchema>;
export type WorkoutSummary = z.infer<typeof workoutSummarySchema>;
export type ExerciseAdvice = z.infer<typeof exerciseAdviceSchema>;

const COACH_INSTRUCTIONS = `Bạn là AI Personal Trainer của Tri Fitness App.
Chỉ phân tích dữ liệu thực tế do hệ thống pose estimation cung cấp.
Không tự tạo reps, góc khớp, Form Score hoặc kết luận lỗi.
Nếu formScore là null, không tự ước lượng điểm; chỉ nhận xét góc khớp và nhịp vận động đã cung cấp.
Không đưa ra chẩn đoán y khoa.
Nếu có đau, mất thăng bằng hoặc dấu hiệu mất an toàn, yêu cầu người dùng dừng tập.
Trả lời bằng tiếng Việt, ngắn gọn, thực tế và ưu tiên an toàn.
Không lặp lại câu cảnh báo nếu dữ liệu không thay đổi.`;

function getOpenAIConfig() {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL;

  if (!apiKey) {
    throw new OpenAIConfigError("OPENAI_API_KEY is not configured");
  }
  if (!model) {
    throw new OpenAIConfigError("OPENAI_MODEL is not configured");
  }

  const timeout = parseBoundedInteger(
    process.env.OPENAI_TIMEOUT_MS,
    15_000,
    1_000,
    120_000
  );
  const maxRetries = parseBoundedInteger(
    process.env.OPENAI_MAX_RETRIES,
    2,
    0,
    5
  );

  return { apiKey, model, timeout, maxRetries };
}

function parseBoundedInteger(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number
) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum
    ? parsed
    : fallback;
}

export class OpenAIConfigError extends Error {}

export class AiCoachService {
  async verifyModelAvailability(): Promise<{ model: string }> {
    const { client, model } = this.createClient();
    await client.models.retrieve(model);
    return { model };
  }

  private createClient() {
    const config = getOpenAIConfig();
    const client = new OpenAI({
      apiKey: config.apiKey,
      timeout: config.timeout,
      maxRetries: config.maxRetries,
    });
    return { client, model: config.model };
  }

  async generateLiveFeedback(input: unknown): Promise<LiveFeedback> {
    const { client, model } = this.createClient();
    const response = await client.responses.create({
      model,
      instructions: COACH_INSTRUCTIONS,
      input: JSON.stringify(input),
      max_output_tokens: 320,
      store: false,
      text: {
        verbosity: "low",
        format: {
          type: "json_schema",
          name: "live_feedback",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              status: { type: "string", enum: ["info", "success", "warning", "danger"] },
              title: { type: "string" },
              message: { type: "string" },
              correction: { type: "string" },
              priority: { type: "string", enum: ["low", "medium", "high"] },
              speak: { type: "boolean" },
            },
            required: ["status", "title", "message", "correction", "priority", "speak"],
          },
        },
      },
    });

    return liveFeedbackSchema.parse(JSON.parse(response.output_text));
  }

  async analyzeWorkoutSession(input: unknown): Promise<WorkoutSummary> {
    const { client, model } = this.createClient();
    const response = await client.responses.create({
      model,
      instructions: COACH_INSTRUCTIONS,
      input: JSON.stringify(input),
      max_output_tokens: 700,
      store: false,
      text: {
        verbosity: "low",
        format: {
          type: "json_schema",
          name: "workout_summary",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              overallAssessment: { type: "string" },
              strengths: { type: "array", items: { type: "string" }, maxItems: 5 },
              weaknesses: { type: "array", items: { type: "string" }, maxItems: 5 },
              mainErrors: { type: "array", items: { type: "string" }, maxItems: 5 },
              improvementSuggestions: { type: "array", items: { type: "string" }, maxItems: 5 },
              nextWorkoutAdvice: { type: "string" },
            },
            required: [
              "overallAssessment",
              "strengths",
              "weaknesses",
              "mainErrors",
              "improvementSuggestions",
              "nextWorkoutAdvice",
            ],
          },
        },
      },
    });

    return workoutSummarySchema.parse(JSON.parse(response.output_text));
  }

  async generateTrainingAdvice(input: unknown): Promise<ExerciseAdvice> {
    const { client, model } = this.createClient();
    const response = await client.responses.create({
      model,
      instructions: COACH_INSTRUCTIONS,
      input: JSON.stringify(input),
      max_output_tokens: 500,
      store: false,
      text: {
        verbosity: "low",
        format: {
          type: "json_schema",
          name: "exercise_advice",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              title: { type: "string" },
              instructions: { type: "array", items: { type: "string" }, maxItems: 8 },
              tips: { type: "array", items: { type: "string" }, maxItems: 8 },
              safety: { type: "array", items: { type: "string" }, maxItems: 8 },
            },
            required: ["title", "instructions", "tips", "safety"],
          },
        },
      },
    });

    return exerciseAdviceSchema.parse(JSON.parse(response.output_text));
  }

  async explainExerciseErrors(input: unknown): Promise<LiveFeedback> {
    return this.generateLiveFeedback(input);
  }
}
