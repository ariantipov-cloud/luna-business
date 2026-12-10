import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresTenantRepository } from "../src/database.ts";
import { hashBusinessChatId } from "../src/business-chat.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { runMigrations } from "../src/migrations.ts";
import type { SqlClient, SqlPool, SqlQueryResult } from "../src/postgres-repository.ts";
import { processTelegramUpdate } from "../src/updates.ts";
import {
  SYNTHETIC_CONNECTION_ID, SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID,
  SYNTHETIC_WEBHOOK_SECRET, syntheticConnectionUpdate
} from "../synthetic-fixtures.ts";

const options = { nowSeconds: 1_800_000_000, chatHashSecret: SYNTHETIC_WEBHOOK_SECRET,
  aiReadyProviders: ["openai"] as const };
const chat = { id: 900_000_001, type: "private" };
const sender = { id: 900_000_002, is_bot: false, first_name: "Synthetic Client" };
const message = (updateId: number, messageId: number, text: string) => ({
  update_id: updateId,
  business_message: { message_id: messageId, date: options.nowSeconds,
    business_connection_id: SYNTHETIC_CONNECTION_ID, chat, from: sender, text }
});

for (const storage of ["memory", "pglite"] as const) {
  for (const kind of ["edited", "deleted"] as const) {
  test(`${storage}: out-of-order ${kind} update prevents processing the original message`, async () => {
    const database = storage === "pglite" ? new PGlite() : undefined;
    const query = async <Row extends Record<string, unknown> = Record<string, unknown>>(
      sql: string, parameters?: readonly unknown[]
    ): Promise<SqlQueryResult<Row>> => {
      if (database === undefined) throw new Error("Expected synthetic PGlite database");
      const result = await database.query<Row>(sql, parameters === undefined ? undefined : [...parameters] as never[]);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    };
    const client: SqlClient = { query, release: () => undefined };
    const pool: SqlPool = { query, connect: async () => client, end: async () => { await database?.close(); } };
    if (database !== undefined) await runMigrations(pool, "up");
    const repository = database === undefined ? new MemoryTenantRepository() : createPostgresTenantRepository(pool);
    try {
    await repository.createWorkspace(SYNTHETIC_TENANT_ID);
    await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
    await processTelegramUpdate(syntheticConnectionUpdate, repository, options);
    if (database !== undefined) {
      const future = 2_200_000_000;
      const hash = hashBusinessChatId(SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID, chat.id,
        SYNTHETIC_WEBHOOK_SECRET);
      assert.equal(await repository.claimBusinessChatAiMessage(SYNTHETIC_TENANT_ID,
        SYNTHETIC_CONNECTION_ID, hash, 88, future), true);
      assert.equal(await repository.markBusinessChatAiSuggestionsStaleByMessages(SYNTHETIC_TENANT_ID,
        SYNTHETIC_CONNECTION_ID, hash, [89], future), 0);
      const otherHash = hashBusinessChatId(SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID, chat.id + 20,
        SYNTHETIC_WEBHOOK_SECRET);
      assert.equal(await repository.claimBusinessChatAiConsentCommand(SYNTHETIC_TENANT_ID,
        SYNTHETIC_CONNECTION_ID, otherHash, 90, future), true);
    }
    await processTelegramUpdate(message(200_000, 50, "#LUNA_AI_YES_OPENAI"), repository, options);
    const obsolete = message(200_001, 51, "Synthetic obsolete request");
    const changed = kind === "edited"
      ? { update_id: 200_002, edited_business_message: { ...obsolete.business_message, text: "Synthetic correction" } }
      : { update_id: 200_002, deleted_business_messages: {
        business_connection_id: SYNTHETIC_CONNECTION_ID, chat, message_ids: [51]
      } };
    await processTelegramUpdate(changed, repository, options);
    const outcome = await processTelegramUpdate(obsolete, repository, options);
    assert.ok(!("aiMessage" in outcome), "obsolete text must not reach the provider");
    assert.deepEqual(await repository.listBusinessChatAiSuggestions(SYNTHETIC_TENANT_ID, options.nowSeconds), []);
    const laterOptions = { ...options, nowSeconds: options.nowSeconds + 172_800 };
    await repository.expireBusinessChatAiData(laterOptions.nowSeconds);
    const afterExpiry = await processTelegramUpdate(message(200_003, 51, "Synthetic old replay"), repository, laterOptions);
    assert.ok("aiMessage" in afterExpiry, "bounded invalidation cannot protect an arbitrary replay after cleanup");
    } finally {
      await database?.close();
    }
  });
  }
}

test("a changed message cannot invalidate the same message number in another chat", async () => {
  const repository = new MemoryTenantRepository();
  await repository.createWorkspace(SYNTHETIC_TENANT_ID);
  await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  await processTelegramUpdate(syntheticConnectionUpdate, repository, options);
  const otherChat = { id: 900_000_003, type: "private" };
  const otherMessage = (updateId: number, messageId: number, text: string) => {
    const update = message(updateId, messageId, text);
    return { ...update, business_message: { ...update.business_message, chat: otherChat } };
  };
  await processTelegramUpdate(otherMessage(300_000, 50, "#LUNA_AI_YES_OPENAI"), repository, options);
  await processTelegramUpdate({ update_id: 300_002, deleted_business_messages: {
    business_connection_id: SYNTHETIC_CONNECTION_ID, chat, message_ids: [51]
  } }, repository, options);
  const outcome = await processTelegramUpdate(otherMessage(300_001, 51, "Synthetic independent inquiry"), repository, options);
  assert.ok("aiMessage" in outcome, "another chat must not lose its valid message");
});

test("a deleted message cannot invalidate the same message number in another workspace", async () => {
  const repository = new MemoryTenantRepository();
  const secondWorkspace = "synthetic_workspace_two";
  const secondOwner = "700000002";
  const secondConnection = "synthetic_connection_two";
  await repository.createWorkspace(SYNTHETIC_TENANT_ID);
  await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  await repository.createWorkspace(secondWorkspace);
  await repository.bindOwner(secondOwner, secondWorkspace);
  await processTelegramUpdate(syntheticConnectionUpdate, repository, options);
  await processTelegramUpdate({ update_id: 400_000, business_connection: {
    ...syntheticConnectionUpdate.business_connection, id: secondConnection,
    user: { ...syntheticConnectionUpdate.business_connection.user, id: Number(secondOwner) }
  } }, repository, options);
  const secondMessage = (updateId: number, messageId: number, text: string) => {
    const update = message(updateId, messageId, text);
    return { ...update, business_message: { ...update.business_message, business_connection_id: secondConnection } };
  };
  await processTelegramUpdate(secondMessage(400_001, 50, "#LUNA_AI_YES_OPENAI"), repository, options);
  await processTelegramUpdate({ update_id: 400_003, deleted_business_messages: {
    business_connection_id: SYNTHETIC_CONNECTION_ID, chat, message_ids: [51]
  } }, repository, options);
  const outcome = await processTelegramUpdate(secondMessage(400_002, 51, "Synthetic independent inquiry"), repository, options);
  assert.ok("aiMessage" in outcome, "another workspace must not lose its valid message");
});
