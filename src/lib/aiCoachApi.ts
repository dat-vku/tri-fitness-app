import { Platform } from "react-native";
import { z } from "zod";

export type LiveFeedbackInput = {
  exercise: "Squat";
  sessionId: string;
  currentReps: number;
  validReps: number;
  formScore: number | null;
  detectedErrors: Array<{
    code:
      | "KNEE_VALGUS"
      | "INSUFFICIENT_DEPTH"
      | "EXCESSIVE_FORWARD_LEAN"
      | "HEEL_LIFT"
      | "UNSTABLE_MOVEMENT"
      | "POOR_BODY_TRACKING";
    severity: "low" | "medium" | "high";
    count: number;
    side?: "left" | "right" | "both" | "none";
  }>;
  jointAngles: Record<string, number>;
  movementState: "STANDING" | "DESCENDING" | "BOTTOM" | "ASCENDING" | "COMPLETED";
  confidence: number;
};

export type LiveFeedback = {
  status: "info" | "success" | "warning" | "danger";
  title: string;
  message: string;
  correction: string;
  priority: "low" | "medium" | "high";
  speak: boolean;
};

export type WorkoutSummaryInput = {
  exerciseName: string;
  totalReps: number;
  validReps: number;
  invalidReps: number;
  averageFormScore: number;
  duration: number;
  detectedErrors: string[];
  errorFrequency: Record<string, number>;
  improvementHistory?: Array<{ formScore: number }>;
};

export type WorkoutSummary = {
  overallAssessment: string;
  strengths: string[];
  weaknesses: string[];
  mainErrors: string[];
  improvementSuggestions: string[];
  nextWorkoutAdvice: string;
};

export type ExerciseAdviceInput = {
  exerciseName: string;
  level?: "beginner" | "intermediate" | "advanced";
  requestedTopic?: "equipment" | "form" | "safety" | "beginner";
};

export type ExerciseAdvice = {
  title: string;
  instructions: string[];
  tips: string[];
  safety: string[];
};

const liveFeedbackSchema = z.object({
  status: z.enum(["info", "success", "warning", "danger"]),
  title: z.string().min(1).max(80),
  message: z.string().min(1).max(280),
  correction: z.string().max(280),
  priority: z.enum(["low", "medium", "high"]),
  speak: z.boolean(),
});

const workoutSummarySchema = z.object({
  overallAssessment: z.string().max(500),
  strengths: z.array(z.string().max(200)).max(5),
  weaknesses: z.array(z.string().max(200)).max(5),
  mainErrors: z.array(z.string().max(200)).max(5),
  improvementSuggestions: z.array(z.string().max(250)).max(5),
  nextWorkoutAdvice: z.string().max(500),
});

const exerciseAdviceSchema = z.object({
  title: z.string().min(1).max(80),
  instructions: z.array(z.string().max(240)).min(1).max(8),
  tips: z.array(z.string().max(240)).max(8),
  safety: z.array(z.string().max(240)).max(8),
});

export class AiCoachApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
  }
}

export type AiCoachRequestOptions = {
  signal?: AbortSignal;
};

function getBackendBaseUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configuredUrl) return configuredUrl.replace(/\/$/, "");
  if (Platform.OS === "web") return "";
  throw new AiCoachApiError(
    "EXPO_PUBLIC_API_URL is not configured",
    503,
    "API_URL_NOT_CONFIGURED"
  );
}

async function postJson<T>(
  path: string,
  token: string,
  payload: unknown,
  timeoutMs = 15_000,
  maxRetries = 1,
  validator?: z.ZodType<T>,
  signal?: AbortSignal
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const abortFromCaller = () => controller.abort();
    if (signal?.aborted) {
      clearTimeout(timeout);
      throw new AiCoachApiError("AI Coach request was cancelled", 499, "REQUEST_CANCELLED");
    }
    signal?.addEventListener("abort", abortFromCaller, { once: true });

    try {
      const response = await fetch(`${getBackendBaseUrl()}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const apiError = data as { error?: string; code?: string } | null;
        throw new AiCoachApiError(
          apiError?.error || "AI Coach request failed",
          response.status,
          apiError?.code
        );
      }

      if (validator) return validator.parse(data);
      return data as T;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        if (signal?.aborted) {
          throw new AiCoachApiError(
            "AI Coach request was cancelled",
            499,
            "REQUEST_CANCELLED"
          );
        }
        throw new AiCoachApiError(
          "AI Coach request timed out",
          504,
          "FRONTEND_TIMEOUT"
        );
      }
      lastError = error;
      if (
        error instanceof AiCoachApiError &&
        error.status !== 429 &&
        error.status !== 502 &&
        error.status !== 504
      ) {
        throw error;
      }

      if (attempt < maxRetries) continue;
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  throw lastError;
}

export function sendLiveFeedback(
  input: LiveFeedbackInput,
  token: string,
  options?: AiCoachRequestOptions
) {
  return postJson<LiveFeedback>(
    "/api/ai-coach/live-feedback",
    token,
    input,
    15_000,
    1,
    liveFeedbackSchema,
    options?.signal
  );
}

export function requestWorkoutSummary(
  input: WorkoutSummaryInput,
  token: string,
  options?: AiCoachRequestOptions
) {
  return postJson<WorkoutSummary>(
    "/api/ai-coach/workout-summary",
    token,
    input,
    15_000,
    1,
    workoutSummarySchema,
    options?.signal
  );
}

export function requestExerciseAdvice(
  input: ExerciseAdviceInput,
  token: string,
  options?: AiCoachRequestOptions
) {
  return postJson<ExerciseAdvice>(
    "/api/ai-coach/exercise-advice",
    token,
    input,
    15_000,
    1,
    exerciseAdviceSchema,
    options?.signal
  );
}
