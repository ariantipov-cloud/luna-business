const AI_FAILURE_MESSAGES = new Map([
  ["live_generation_disabled", "Live AI requests are off. Use local preview instead."],
  ["ai_provider_not_configured", "The selected AI provider is not available in this environment."],
  ["ai_spend_limits_not_configured", "Paid AI is blocked until model prices and monthly limits are configured. No provider request was sent."],
  ["ai_budget_limit_reached", "The configured monthly AI budget has been reached. Use local preview or try again after the limit resets."],
  ["ai_request_too_large", "This AI request is too large for LUNA's safe pricing limits. Shorten the selected data or use local preview."],
  ["ai_request_already_processed", "This AI attempt was already received. Check the result before starting another attempt; another attempt may use more credits."],
  ["ai_usage_accounting_unavailable", "LUNA cannot verify AI usage right now, so paid requests are blocked. Try again later."],
  ["ai_cost_estimate_changed", "The request cost changed after review. No provider request was sent. Review the updated information and estimate before trying again."],
  ["ai_provider_failed", "The AI provider failed or timed out. The request may have used credits; check usage before retrying."],
  ["ai_campaign_numeric_claim_rejected", "LUNA rejected this AI result because a number or discount claim was not supported by the selected business facts. The AI request may still have used credits; check usage before retrying."],
  ["ai_request_id_required", "LUNA could not protect this AI request from duplicate billing. Refresh and try again."]
]);

const TELEGRAM_WEBHOOK_FAILURE_MESSAGES = new Map([
  ["telegram_credentials_rejected", "Telegram rejected the bot credentials stored on the server. No connection settings changed. Ask the platform owner to verify the bot token in Railway."],
  ["telegram_api_unavailable", "Telegram is temporarily unavailable. No connection settings changed. Refresh the status later."],
  ["telegram_api_unreachable", "LUNA could not reach Telegram. No connection settings changed. Refresh the status later."],
  ["telegram_api_rejected", "Telegram rejected the status request. No connection settings changed. Check the server configuration before trying again."],
  ["telegram_api_invalid_response", "LUNA received an invalid response from Telegram. No connection settings changed. Refresh the status later."],
  ["telegram_webhook_state_mismatch", "Telegram did not confirm the requested connection change. Review the current status before trying again."]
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

export function telegramWebhookFailureMessage(code) {
  return typeof code === "string" ? TELEGRAM_WEBHOOK_FAILURE_MESSAGES.get(code) : undefined;
}
