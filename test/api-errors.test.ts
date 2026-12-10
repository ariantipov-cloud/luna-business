import assert from "node:assert/strict";
import test from "node:test";
import {
  aiFailureMessage,
  apiErrorFromResponse,
  ApiError,
  telegramWebhookFailureMessage
} from "../public/api-errors.js";

test("API errors preserve stable server error codes without consuming the response body", async () => {
  const response = new Response(JSON.stringify({ error: "ai_request_already_processed" }), {
    status: 409,
    headers: { "content-type": "application/json" }
  });
  const error = await apiErrorFromResponse(response);
  assert.ok(error instanceof ApiError);
  assert.equal(error.status, 409);
  assert.equal(error.code, "ai_request_already_processed");
  assert.deepEqual(await response.json(), { error: "ai_request_already_processed" });
});

test("API errors retain a status-only fallback for non-JSON responses", async () => {
  const error = await apiErrorFromResponse(new Response("gateway error", { status: 502 }));
  assert.equal(error.status, 502);
  assert.equal(error.code, undefined);
});

test("AI failures explain paid-request and duplicate-attempt outcomes", () => {
  assert.match(aiFailureMessage("ai_spend_limits_not_configured") ?? "", /monthly limits/);
  assert.match(aiFailureMessage("ai_budget_limit_reached") ?? "", /budget/);
  assert.match(aiFailureMessage("ai_request_too_large") ?? "", /safe pricing limits/);
  assert.match(aiFailureMessage("ai_request_already_processed") ?? "", /another attempt may use more credits/);
  assert.match(aiFailureMessage("ai_provider_failed") ?? "", /may have used credits/);
  assert.match(aiFailureMessage("ai_campaign_numeric_claim_rejected") ?? "", /number or discount claim was not supported by the selected business facts/);
  assert.match(aiFailureMessage("ai_campaign_numeric_claim_rejected") ?? "", /may still have used credits/);
  assert.match(aiFailureMessage("ai_usage_accounting_unavailable") ?? "", /paid requests are blocked/);
  assert.match(aiFailureMessage("ai_cost_estimate_changed") ?? "", /No provider request was sent/);
  assert.equal(aiFailureMessage("unknown_error"), undefined);
});

test("Telegram webhook failures explain safe owner actions without exposing credentials", () => {
  assert.match(telegramWebhookFailureMessage("telegram_credentials_rejected") ?? "", /verify the bot token in Railway/);
  assert.match(telegramWebhookFailureMessage("telegram_api_unavailable") ?? "", /temporarily unavailable/);
  assert.match(telegramWebhookFailureMessage("telegram_api_unreachable") ?? "", /could not reach Telegram/);
  assert.match(telegramWebhookFailureMessage("telegram_api_invalid_response") ?? "", /invalid response/);
  assert.equal(telegramWebhookFailureMessage("unknown_error"), undefined);
});
