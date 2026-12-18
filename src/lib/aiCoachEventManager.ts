import {
  AiCoachApiError,
  requestWorkoutSummary,
  sendLiveFeedback,
  type AiCoachRequestOptions,
  type LiveFeedback,
  type LiveFeedbackInput,
  type WorkoutSummary,
  type WorkoutSummaryInput,
} from "@/lib/aiCoachApi";

export type LiveCoachTrigger =
  | "confirmed_error"
  | "repeated_error_across_reps"
  | "rep_group_completed"
  | "form_score_changed"
  | "user_requested_explanation";

export type AiCoachEventStatus =
  | "idle"
  | "debouncing"
  | "cooldown"
  | "requesting"
  | "available"
  | "unavailable"
  | "rate_limited"
  | "limit_reached";

export type LiveCoachEvent = {
  type: LiveCoachTrigger;
  input: LiveFeedbackInput;
  previousFormScore?: number;
};

export type AiCoachEventManagerOptions = {
  sessionId: string;
  debounceMs?: number;
  cooldownMs?: number;
  maxRequestsPerSession?: number;
  minConfirmedErrorCount?: number;
  minFormScoreDelta?: number;
  sendFeedback?: (
    input: LiveFeedbackInput,
    token: string,
    options?: AiCoachRequestOptions
  ) => Promise<LiveFeedback>;
  sendSummary?: (
    input: WorkoutSummaryInput,
    token: string,
    options?: AiCoachRequestOptions
  ) => Promise<WorkoutSummary>;
  onFeedback?: (feedback: LiveFeedback) => void;
  onSummary?: (summary: WorkoutSummary) => void;
  onStatus?: (status: AiCoachEventStatus, message?: string) => void;
};

type PendingLiveRequest = {
  input: LiveFeedbackInput;
  token: string;
};

type PendingSummaryRequest = {
  input: WorkoutSummaryInput;
  token: string;
};

const severityRank = { low: 0, medium: 1, high: 2 } as const;

export class AiCoachEventManager {
  private readonly debounceMs: number;
  private readonly cooldownMs: number;
  private readonly maxRequestsPerSession: number;
  private readonly minConfirmedErrorCount: number;
  private readonly minFormScoreDelta: number;
  private readonly sendFeedback: NonNullable<AiCoachEventManagerOptions["sendFeedback"]>;
  private readonly sendSummary: NonNullable<AiCoachEventManagerOptions["sendSummary"]>;
  private readonly onFeedback?: AiCoachEventManagerOptions["onFeedback"];
  private readonly onSummary?: AiCoachEventManagerOptions["onSummary"];
  private readonly onStatus?: AiCoachEventManagerOptions["onStatus"];

  private pendingLive?: PendingLiveRequest;
  private pendingSummary?: PendingSummaryRequest;
  private activeRequest?: AbortController;
  private debounceTimer?: ReturnType<typeof setTimeout>;
  private lastRequestAt = 0;
  private requestCount = 0;
  private requestVersion = 0;
  private ended = false;
  private disposed = false;

  constructor(options: AiCoachEventManagerOptions) {
    this.sessionId = options.sessionId;
    this.debounceMs = options.debounceMs ?? 1_200;
    this.cooldownMs = options.cooldownMs ?? 15_000;
    this.maxRequestsPerSession = options.maxRequestsPerSession ?? 10;
    this.minConfirmedErrorCount = options.minConfirmedErrorCount ?? 3;
    this.minFormScoreDelta = options.minFormScoreDelta ?? 12;
    this.sendFeedback = options.sendFeedback ?? sendLiveFeedback;
    this.sendSummary = options.sendSummary ?? requestWorkoutSummary;
    this.onFeedback = options.onFeedback;
    this.onSummary = options.onSummary;
    this.onStatus = options.onStatus;
  }

  readonly sessionId: string;

  handleEvent(event: LiveCoachEvent, token: string): boolean {
    if (this.disposed || this.ended || event.input.sessionId !== this.sessionId) {
      return false;
    }
    if (!token || !this.shouldTrigger(event)) return false;

    this.pendingLive = {
      input: this.mergeInputs(this.pendingLive?.input, event.input),
      token,
    };
    this.invalidateActiveRequest();
    this.scheduleDispatch();
    return true;
  }

  handleSessionEnded(input: WorkoutSummaryInput, token: string): boolean {
    if (this.disposed || this.ended || !token) return false;

    this.ended = true;
    this.pendingLive = undefined;
    this.pendingSummary = { input, token };
    this.invalidateActiveRequest();
    this.scheduleDispatch();
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingLive = undefined;
    this.pendingSummary = undefined;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = undefined;
    this.invalidateActiveRequest();
    this.onStatus?.("idle");
  }

  private shouldTrigger(event: LiveCoachEvent) {
    if (event.type === "confirmed_error" || event.type === "repeated_error_across_reps") {
      return event.input.detectedErrors.some(
        (error) => error.count >= this.minConfirmedErrorCount
      );
    }

    if (event.type === "form_score_changed") {
      return (
        typeof event.previousFormScore === "number" &&
        Math.abs(event.input.formScore - event.previousFormScore) >=
          this.minFormScoreDelta
      );
    }

    return true;
  }

  private mergeInputs(
    previous: LiveFeedbackInput | undefined,
    latest: LiveFeedbackInput
  ): LiveFeedbackInput {
    if (!previous) return latest;

    const errorsByCode = new Map(
      previous.detectedErrors.map((error) => [error.code, error])
    );
    for (const error of latest.detectedErrors) {
      const current = errorsByCode.get(error.code);
      if (!current) {
        errorsByCode.set(error.code, error);
        continue;
      }
      const mergedSide =
        !current.side || current.side === "none"
          ? error.side
          : !error.side || error.side === "none" || current.side === error.side
            ? current.side
            : "both";
      errorsByCode.set(error.code, {
        ...current,
        ...error,
        count: Math.max(current.count, error.count),
        severity:
          severityRank[current.severity] >= severityRank[error.severity]
            ? current.severity
            : error.severity,
        side: mergedSide,
      });
    }

    return {
      ...latest,
      detectedErrors: Array.from(errorsByCode.values()),
    };
  }

  private invalidateActiveRequest() {
    this.requestVersion += 1;
    this.activeRequest?.abort();
    this.activeRequest = undefined;
  }

  private scheduleDispatch() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    const cooldownRemaining = Math.max(
      0,
      this.lastRequestAt + this.cooldownMs - Date.now()
    );
    const delay = Math.max(this.debounceMs, cooldownRemaining);
    this.onStatus?.(cooldownRemaining > this.debounceMs ? "cooldown" : "debouncing");
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this.dispatchPending();
    }, delay);
  }

  private async dispatchPending() {
    if (this.disposed) return;
    const pending = this.pendingSummary
      ? { kind: "summary" as const, ...this.pendingSummary }
      : this.pendingLive
        ? { kind: "live" as const, ...this.pendingLive }
        : undefined;
    if (!pending) return;

    this.pendingSummary = undefined;
    this.pendingLive = undefined;
    if (this.requestCount >= this.maxRequestsPerSession) {
      this.onStatus?.("limit_reached", "Đã đạt giới hạn AI cho buổi tập này.");
      return;
    }

    this.requestCount += 1;
    this.lastRequestAt = Date.now();
    const version = ++this.requestVersion;
    const controller = new AbortController();
    this.activeRequest = controller;
    this.onStatus?.("requesting");

    try {
      if (pending.kind === "summary") {
        const summary = await this.sendSummary(pending.input, pending.token, {
          signal: controller.signal,
        });
        if (this.isCurrentRequest(version, controller)) {
          this.onSummary?.(summary);
          this.onStatus?.("available");
        }
      } else {
        const feedback = await this.sendFeedback(pending.input, pending.token, {
          signal: controller.signal,
        });
        if (this.isCurrentRequest(version, controller)) {
          this.onFeedback?.(feedback);
          this.onStatus?.("available");
        }
      }
    } catch (error) {
      if (!this.isCurrentRequest(version, controller)) return;
      if (error instanceof AiCoachApiError && error.status === 429) {
        this.onStatus?.("rate_limited", error.message);
      } else {
        this.onStatus?.(
          "unavailable",
          error instanceof Error ? error.message : "AI Coach is unavailable."
        );
      }
    } finally {
      if (this.activeRequest === controller) this.activeRequest = undefined;
      if (!this.disposed && (this.pendingLive || this.pendingSummary)) {
        this.scheduleDispatch();
      }
    }
  }

  private isCurrentRequest(version: number, controller: AbortController) {
    return (
      !this.disposed &&
      version === this.requestVersion &&
      !controller.signal.aborted
    );
  }
}
