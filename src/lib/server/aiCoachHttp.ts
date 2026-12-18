import OpenAI from "openai";

export function openAIErrorResponse(error: unknown): Response {
  if (error instanceof OpenAI.AuthenticationError) {
    return Response.json(
      { error: "OpenAI authentication failed", code: "OPENAI_AUTH_ERROR" },
      { status: 401 }
    );
  }
  if (error instanceof OpenAI.RateLimitError) {
    return Response.json(
      { error: "OpenAI quota or rate limit reached", code: "OPENAI_RATE_LIMIT" },
      { status: 429 }
    );
  }
  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    return Response.json(
      { error: "OpenAI request timed out", code: "OPENAI_TIMEOUT" },
      { status: 504 }
    );
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return Response.json(
      { error: "OpenAI is temporarily unavailable", code: "OPENAI_NETWORK_ERROR" },
      { status: 502 }
    );
  }
  if (error instanceof OpenAI.InternalServerError) {
    return Response.json(
      { error: "OpenAI returned a server error", code: "OPENAI_SERVER_ERROR" },
      { status: 502 }
    );
  }

  return Response.json(
    { error: "AI Coach could not process the request", code: "AI_COACH_ERROR" },
    { status: 500 }
  );
}
