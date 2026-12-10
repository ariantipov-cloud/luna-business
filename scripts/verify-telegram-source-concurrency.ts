import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import pg from "pg";
import { createPostgresTenantRepository } from "../src/database.ts";
import { PostgresTenantRepository, type SqlClient, type SqlPool } from "../src/postgres-repository.ts";
import { runMigrations } from "../src/migrations.ts";
import { hashBusinessChatId, fingerprintBusinessChatAiMessage } from "../src/business-chat.ts";
import { processTelegramUpdate } from "../src/updates.ts";
import { SYNTHETIC_CONNECTION_ID, SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID,
  SYNTHETIC_WEBHOOK_SECRET, syntheticConnectionUpdate } from "../synthetic-fixtures.ts";

// This harness connects only to the dedicated temporary cluster created for Mission 079.
const taskDir = join(tmpdir(), "luna-mission-079-postgres");
const port = Number(await readFile(join(taskDir, "port.txt"), "utf8"));
const password = await readFile(join(taskDir, "synthetic-password.txt"), "utf8");
if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[A-F0-9]{48}$/.test(password)) {
  throw new Error("Invalid synthetic local PostgreSQL configuration");
}
const pool = new pg.Pool({ host: "127.0.0.1", port, user: "luna_test", password,
  database: "luna_synthetic_079d", max: 4 });
const sqlPool = pool as unknown as SqlPool;
const repository = createPostgresTenantRepository(sqlPool);
const nowSeconds = 1_800_000_000;
const chatHash = hashBusinessChatId(SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID, 900_000_001,
  SYNTHETIC_WEBHOOK_SECRET);
try {
  await runMigrations(sqlPool, "up");
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  const options = { nowSeconds, chatHashSecret: SYNTHETIC_WEBHOOK_SECRET, aiReadyProviders: ["openai"] as const };
  await processTelegramUpdate(syntheticConnectionUpdate, repository, options);
  assert.equal(await repository.claimBusinessChatAiMessage(SYNTHETIC_TENANT_ID,
    SYNTHETIC_CONNECTION_ID, chatHash, 88, 2_200_000_000), true);
  assert.equal(await repository.markBusinessChatAiSuggestionsStaleByMessages(SYNTHETIC_TENANT_ID,
    SYNTHETIC_CONNECTION_ID, chatHash, [89], 2_200_000_000), 0);
  const futureConsentHash = hashBusinessChatId(SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID, 900_000_099,
    SYNTHETIC_WEBHOOK_SECRET);
  assert.equal(await repository.claimBusinessChatAiConsentCommand(SYNTHETIC_TENANT_ID,
    SYNTHETIC_CONNECTION_ID, futureConsentHash, 90, 2_200_000_000), true);
  await processTelegramUpdate({ update_id: 200_000, business_message: { message_id: 50, date: nowSeconds,
    business_connection_id: SYNTHETIC_CONNECTION_ID, chat: { id: 900_000_001, type: "private" },
    from: { id: 900_000_002, is_bot: false, first_name: "Synthetic Client" }, text: "#LUNA_AI_YES_OPENAI"
  } }, repository, options);
  const consent = await repository.activeBusinessChatAiConsent(SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID,
    chatHash, nowSeconds);
  assert.ok(consent);
  const first = await pool.connect();
  const second = await pool.connect();
  try {
    const firstRepo = new PostgresTenantRepository(first as unknown as SqlClient);
    const secondRepo = new PostgresTenantRepository(second as unknown as SqlClient);
    let finished = false;
    // Edit and deletion commit first: the original must wait and fail closed.
    for (const messageId of [51, 53]) {
    await first.query("BEGIN");
    await second.query("BEGIN");
    await firstRepo.markBusinessChatAiSuggestionsStaleByMessages(SYNTHETIC_TENANT_ID,
      SYNTHETIC_CONNECTION_ID, chatHash, [messageId], nowSeconds);
    finished = false;
    const blockedClaim = secondRepo.claimBusinessChatAiMessage(SYNTHETIC_TENANT_ID,
      SYNTHETIC_CONNECTION_ID, chatHash, messageId, nowSeconds).finally(() => { finished = true; });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(finished, false, "original claim must wait for the edit transaction");
    await first.query("COMMIT");
    assert.equal(await blockedClaim, false);
    await second.query("COMMIT");
    }

    // Original commits first: edit and deletion must wait, then redact the pending row.
    for (const messageId of [52, 54]) {
    await first.query("BEGIN");
    await second.query("BEGIN");
    assert.equal(await firstRepo.claimBusinessChatAiMessage(SYNTHETIC_TENANT_ID,
      SYNTHETIC_CONNECTION_ID, chatHash, messageId, nowSeconds), true);
    const fingerprint = fingerprintBusinessChatAiMessage(SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID,
      chatHash, messageId, "Synthetic original", SYNTHETIC_WEBHOOK_SECRET);
    assert.ok(fingerprint);
    const suggestionId = await firstRepo.createPendingBusinessChatAiSuggestion(SYNTHETIC_TENANT_ID, {
      connectionId: SYNTHETIC_CONNECTION_ID, chatHash, sourceMessageId: messageId, sourceFingerprint: fingerprint,
      provider: "openai", clientLabel: "Synthetic Client", createdAtSeconds: nowSeconds, expiresAt: consent.expiresAt
    });
    assert.ok(suggestionId);
    finished = false;
    const blockedDelete = secondRepo.markBusinessChatAiSuggestionsStaleByMessages(SYNTHETIC_TENANT_ID,
      SYNTHETIC_CONNECTION_ID, chatHash, [messageId], nowSeconds).finally(() => { finished = true; });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(finished, false, "deletion must wait for the original transaction");
    await first.query("COMMIT");
    assert.equal(await blockedDelete, 1);
    await second.query("COMMIT");
    assert.equal(await repository.isBusinessChatAiSuggestionCurrent(SYNTHETIC_TENANT_ID, suggestionId), false);
    const suggestions = await repository.listBusinessChatAiSuggestions(SYNTHETIC_TENANT_ID, nowSeconds);
    assert.equal(suggestions[0]?.sourceState, "stale");
    assert.equal(suggestions[0]?.serviceRequest, null);
    }
    // A pre-dispatch check must wait for an invalidation that is already in progress.
    await first.query("BEGIN");
    assert.equal(await firstRepo.claimBusinessChatAiMessage(SYNTHETIC_TENANT_ID,
      SYNTHETIC_CONNECTION_ID, chatHash, 55, nowSeconds), true);
    const fingerprint = fingerprintBusinessChatAiMessage(SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID,
      chatHash, 55, "Synthetic pending message", SYNTHETIC_WEBHOOK_SECRET);
    assert.ok(fingerprint);
    const pendingId = await firstRepo.createPendingBusinessChatAiSuggestion(SYNTHETIC_TENANT_ID, {
      connectionId: SYNTHETIC_CONNECTION_ID, chatHash, sourceMessageId: 55, sourceFingerprint: fingerprint,
      provider: "openai", clientLabel: "Synthetic Client", createdAtSeconds: nowSeconds, expiresAt: consent.expiresAt
    });
    assert.ok(pendingId);
    await first.query("COMMIT");
    await second.query("BEGIN");
    await secondRepo.markBusinessChatAiSuggestionsStaleByMessages(SYNTHETIC_TENANT_ID,
      SYNTHETIC_CONNECTION_ID, chatHash, [55], nowSeconds);
    finished = false;
    const blockedCheck = firstRepo.isBusinessChatAiSuggestionCurrent(SYNTHETIC_TENANT_ID, pendingId)
      .finally(() => { finished = true; });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(finished, false, "pre-dispatch check must wait for in-progress invalidation");
    await second.query("COMMIT");
    assert.equal(await blockedCheck, false);
    process.stdout.write("Real PostgreSQL: source-order and pre-dispatch transaction races PASS.\n");
  } finally {
    await first.query("ROLLBACK").catch(() => undefined);
    await second.query("ROLLBACK").catch(() => undefined);
    first.release();
    second.release();
  }
} finally {
  await pool.end();
}
