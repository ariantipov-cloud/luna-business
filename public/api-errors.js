const AI_FAILURE_MESSAGES = new Map([
  ["live_generation_disabled", "Live AI requests are off. Use local preview instead."],
  ["ai_provider_not_configured", "The selected AI provider is not available in this environment."],
  ["ai_spend_limits_not_configured", "Paid AI is blocked until model prices and monthly limits are configured. No provider request was sent."],
  ["ai_budget_limit_reached", "The configured monthly AI budget has been reached. Use local preview or try again after the limit resets."],
  ["ai_request_already_processed", "This AI attempt was already received. Check the result before starting another attempt; another attempt may use more credits."],
  ["ai_usage_accounting_unavailable", "LUNA cannot verify AI usage right now, so paid requests are blocked. Try again later."],
  ["ai_provider_failed", "The AI provider failed or timed out. The request may have used credits; check usage before retrying."],
  ["ai_request_id_required", "LUNA could not protect this AI request from duplicate billing. Refresh and try again."]
]);

export class ApiError extends Error {
  constructor(status, code) {
    super(`HTTP ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.code = typeof code === "string" ? code : undefined;
  }
}

export async function apiErrorFromResponse(response) {
  let code;
  try {
    const payload = await response.clone().json();
    if (typeof payload?.error === "string") code = payload.error;
  } catch {
    // Preserve the status-only fallback for non-JSON error responses.
  }
  return new ApiError(response.status, code);
}

export function aiFailureMessage(code) {
  return typeof code === "string" ? AI_FAILURE_MESSAGES.get(code) : undefined;
}
