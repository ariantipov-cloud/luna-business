import assert from "node:assert/strict";
import test from "node:test";
import {
  formatTelegramBusinessConnectionDiagnostic,
  formatTelegramRefreshResult
} from "../public/telegram-status.js";

test("Telegram refresh reports connected webhook and missing Business account link", () => {
  const result = formatTelegramRefreshResult({
    webhookChecked: true,
    businessAccountChecked: true,
    connectionDiagnosticChecked: true,
    suggestionsRefreshed: true,
    webhookStatus: { registered: true, businessUpdatesEnabled: true, conflict: false },
    businessChatAiStatus: { businessConnectionMapped: false },
    connectionDiagnostic: { mappingPersisted: false }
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
    connectionDiagnosticChecked: false,
    suggestionsRefreshed: false,
    webhookStatus: { registered: true, businessUpdatesEnabled: true, conflict: false },
    businessChatAiStatus: { businessConnectionMapped: true },
    connectionDiagnostic: null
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
    connectionDiagnosticChecked: true,
    suggestionsRefreshed: false,
    webhookStatus: { registered: true, businessUpdatesEnabled: true, conflict: true },
    businessChatAiStatus: { businessConnectionMapped: true },
    connectionDiagnostic: { mappingPersisted: true, storedOwnerMatchesSession: false }
  });

  assert.match(result, /different webhook is configured; LUNA did not change it/);
  assert.match(result, /account is linked to this workspace/);
  assert.match(result, /AI suggestions could not be refreshed/);
  assert.match(result, /No settings were changed/);
});

test("Telegram Business diagnostic reports the saved enabled connection and read-only rights", () => {
  const message = formatTelegramBusinessConnectionDiagnostic({
    mappingPersisted: true,
    storedOwnerMatchesSession: true,
    storedEnabled: true,
    remoteChecked: true,
    connectionMatches: true,
    remoteOwnerMatchesSession: true,
    enabled: true,
    canReadMessages: true,
    canReply: false
  });

  assert.match(message, /connection belongs to this owner and is active/);
  assert.match(message, /Mark incoming messages as read: allowed/);
  assert.match(message, /Reply to messages: not allowed/);
  assert.match(message, /not required for LUNA to receive Business-message updates/);
});

test("Telegram Business diagnostic does not treat mark-as-read permission as a message delivery gate", () => {
  const message = formatTelegramBusinessConnectionDiagnostic({
    mappingPersisted: true,
    storedOwnerMatchesSession: true,
    storedEnabled: true,
    remoteChecked: true,
    connectionMatches: true,
    remoteOwnerMatchesSession: true,
    enabled: true,
    canReadMessages: false,
    canReply: false
  });

  assert.match(message, /connection belongs to this owner and is active/);
  assert.match(message, /Mark incoming messages as read: not allowed/);
  assert.match(message, /not required for LUNA to receive Business-message updates/);
  assert.doesNotMatch(message, /enable only “Read Messages”/);
  assert.match(message, /Reply to messages: not allowed/);
});

test("Telegram Business diagnostic asks owners to remove reply permission before a suggestions test", () => {
  const message = formatTelegramBusinessConnectionDiagnostic({
    mappingPersisted: true,
    storedOwnerMatchesSession: true,
    storedEnabled: true,
    remoteChecked: true,
    connectionMatches: true,
    remoteOwnerMatchesSession: true,
    enabled: true,
    canReadMessages: true,
    canReply: true
  });

  assert.match(message, /Turn off “Reply to Messages” for least privilege/);
  assert.match(message, /never sends customer replies/);
});

test("Telegram Business diagnostic does not claim Telegram lookup when no mapping is stored", () => {
  assert.match(
    formatTelegramBusinessConnectionDiagnostic({ mappingPersisted: false }),
    /getBusinessConnection was not called/
  );
});
