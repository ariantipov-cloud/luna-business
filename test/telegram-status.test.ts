import assert from "node:assert/strict";
import test from "node:test";
import { formatTelegramRefreshResult } from "../public/telegram-status.js";

test("Telegram refresh reports connected webhook and missing Business account link", () => {
  const result = formatTelegramRefreshResult({
    webhookChecked: true,
    businessAccountChecked: true,
    suggestionsRefreshed: true,
    webhookStatus: { registered: true, businessUpdatesEnabled: true, conflict: false },
    businessChatAiStatus: { businessConnectionMapped: false }
  });

  assert.match(result, /Check complete/);
  assert.match(result, /updates are connected to LUNA/);
  assert.match(result, /account is not linked to this workspace yet/);
  assert.match(result, /No settings were changed/);
});

test("Telegram refresh reports unverified checks instead of stale status", () => {
  const result = formatTelegramRefreshResult({
    webhookChecked: false,
    businessAccountChecked: false,
    suggestionsRefreshed: false,
    webhookStatus: { registered: true, businessUpdatesEnabled: true, conflict: false },
    businessChatAiStatus: { businessConnectionMapped: true }
  });

  assert.match(result, /server connection could not be verified/);
  assert.match(result, /Business account link could not be verified/);
  assert.match(result, /AI suggestions could not be refreshed/);
  assert.doesNotMatch(result, /updates are connected to LUNA/);
  assert.doesNotMatch(result, /account is linked to this workspace/);
});

test("Telegram refresh explains webhook conflicts without implying a change", () => {
  const result = formatTelegramRefreshResult({
    webhookChecked: true,
    businessAccountChecked: true,
    suggestionsRefreshed: false,
    webhookStatus: { registered: true, businessUpdatesEnabled: true, conflict: true },
    businessChatAiStatus: { businessConnectionMapped: true }
  });

  assert.match(result, /different webhook is configured; LUNA did not change it/);
  assert.match(result, /account is linked to this workspace/);
  assert.match(result, /AI suggestions could not be refreshed/);
  assert.match(result, /No settings were changed/);
});
