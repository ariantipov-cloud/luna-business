import assert from "node:assert/strict";
import test from "node:test";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { processTelegramUpdate } from "../src/updates.ts";
import {
  SYNTHETIC_CONNECTION_ID,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID,
  syntheticBusinessMessageUpdate,
  syntheticConnectionUpdate
} from "../synthetic-fixtures.ts";

async function boundRepository(): Promise<MemoryTenantRepository> {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  return repository;
}

function businessMessageDiagnostic(outcome: Awaited<ReturnType<typeof processTelegramUpdate>>) {
  return "businessMessageDiagnostic" in outcome ? outcome.businessMessageDiagnostic : undefined;
}

test("routes only metadata to the workspace bound to the Telegram owner", async () => {
  const repository = await boundRepository();

  assert.deepEqual(await processTelegramUpdate(syntheticConnectionUpdate, repository), {
    status: "accepted",
    eventType: "business_connection",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_001,
    connectionDiagnostic: { result: "enabled" }
  });
  const message = await processTelegramUpdate(syntheticBusinessMessageUpdate, repository, {
    nowSeconds: 1_800_000_000,
    chatHashSecret: "synthetic-diagnostic-secret",
    aiReadyProviders: []
  });
  assert.deepEqual(message, {
    status: "accepted",
    eventType: "business_message",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_002,
    businessMessageDiagnostic: { result: "provider_unavailable" }
  });
  assert.equal(JSON.stringify(message).includes("SYNTHETIC FIXTURE ONLY"), false);
});

test("routes bounded opaque Business connection IDs without normalizing them", async () => {
  const repository = await boundRepository();
  const connectionId = "synthetic:business/connection+001=雪";
  const connectionUpdate = {
    ...structuredClone(syntheticConnectionUpdate),
    update_id: 100_040,
    business_connection: { ...structuredClone(syntheticConnectionUpdate.business_connection), id: connectionId }
  };
  assert.equal((await processTelegramUpdate(connectionUpdate, repository)).status, "accepted");

  const messageUpdate = {
    ...structuredClone(syntheticBusinessMessageUpdate),
    update_id: 100_041,
    business_message: {
      ...structuredClone(syntheticBusinessMessageUpdate.business_message),
      business_connection_id: connectionId
    }
  };
  assert.deepEqual(await processTelegramUpdate(messageUpdate, repository, {
    nowSeconds: 1_800_000_000,
    chatHashSecret: "synthetic-diagnostic-secret",
    aiReadyProviders: []
  }), {
    status: "accepted",
    eventType: "business_message",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_041,
    businessMessageDiagnostic: { result: "provider_unavailable" }
  });
  assert.equal(await repository.tenantForEnabledConnection(connectionId), SYNTHETIC_TENANT_ID);
});

test("rejects empty, control-character, and oversized Business connection IDs", async () => {
  const repository = await boundRepository();
  for (const [index, connectionId] of ["", "synthetic\nconnection", "x".repeat(257)].entries()) {
    const update = structuredClone(syntheticConnectionUpdate);
    update.business_connection.id = connectionId;
    update.update_id = 100_050 + index;
    assert.deepEqual(await processTelegramUpdate(update, repository), { status: "invalid" });
  }
});

test("does not retain update IDs for unmapped events and deduplicates accepted retries", async () => {
  const repository = new MemoryTenantRepository();
  const retry = structuredClone(syntheticConnectionUpdate);
  retry.update_id = 100_030;

  assert.deepEqual(await processTelegramUpdate(retry, repository), {
    status: "ignored",
    connectionDiagnostic: { result: "unmapped" }
  });
  await repository.createWorkspace(SYNTHETIC_TENANT_ID);
  await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  assert.equal((await processTelegramUpdate(retry, repository)).status, "accepted");
  assert.deepEqual(await processTelegramUpdate(retry, repository), { status: "duplicate", updateId: 100_030 });
});

test("reports only redacted outcomes for unmapped and duplicate Business messages", async () => {
  const repository = new MemoryTenantRepository();
  const options = {
    nowSeconds: 1_800_000_000,
    chatHashSecret: "synthetic-diagnostic-secret",
    aiReadyProviders: [] as const
  };
  const unmapped = await processTelegramUpdate(syntheticBusinessMessageUpdate, repository, options);
  assert.deepEqual(unmapped, {
    status: "ignored",
    businessMessageDiagnostic: { result: "unmapped_or_disabled" }
  });

  await repository.createWorkspace(SYNTHETIC_TENANT_ID);
  await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  await processTelegramUpdate(syntheticConnectionUpdate, repository, options);
  const providerReadyOptions = { ...options, aiReadyProviders: ["openai"] as const };
  const first = await processTelegramUpdate(syntheticBusinessMessageUpdate, repository, providerReadyOptions);
  assert.deepEqual(businessMessageDiagnostic(first), { result: "consent_required" });
  const duplicate = await processTelegramUpdate(syntheticBusinessMessageUpdate, repository, providerReadyOptions);
  assert.deepEqual(duplicate, {
    status: "duplicate",
    updateId: 100_002,
    businessMessageDiagnostic: { result: "duplicate" }
  });

  const diagnosticsJson = JSON.stringify([
    businessMessageDiagnostic(unmapped),
    businessMessageDiagnostic(first),
    businessMessageDiagnostic(duplicate)
  ]);
  assert.equal(diagnosticsJson.includes(SYNTHETIC_TENANT_ID), false);
  assert.equal(diagnosticsJson.includes(SYNTHETIC_CONNECTION_ID), false);
  assert.equal(diagnosticsJson.includes("SYNTHETIC FIXTURE ONLY"), false);
});

test("a connection cannot be reassigned across workspaces", async () => {
  const repository = await boundRepository();
  await repository.createWorkspace("tenant_demo_002");
  await repository.bindOwner("700000002", "tenant_demo_002");
  assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, repository)).status, "accepted");

  const attemptedReassignment = structuredClone(syntheticConnectionUpdate);
  attemptedReassignment.update_id = 100_031;
  attemptedReassignment.business_connection.user.id = 700_000_002;
  assert.deepEqual(await processTelegramUpdate(attemptedReassignment, repository), {
    status: "ignored",
    connectionDiagnostic: { result: "unmapped" }
  });
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
});

test("disabled connections stop routing messages", async () => {
  const repository = await boundRepository();
  await processTelegramUpdate(syntheticConnectionUpdate, repository);

  const disabled = {
    update_id: 100_020,
    business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
  };
  assert.deepEqual(await processTelegramUpdate(disabled, repository), {
    status: "accepted",
    eventType: "business_connection",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_020,
    connectionDiagnostic: { result: "disabled" }
  });
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);
  assert.equal((await processTelegramUpdate({ ...syntheticBusinessMessageUpdate, update_id: 100_021 }, repository)).status, "ignored");
});

test("a stale enable cannot undo a newer disable, including when disable arrives first", async () => {
  const repository = await boundRepository();
  const disabled = {
    update_id: 100_020,
    business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
  };
  const staleEnable = structuredClone(syntheticConnectionUpdate);
  staleEnable.update_id = 100_010;

  assert.equal((await processTelegramUpdate(disabled, repository)).status, "accepted");
  assert.deepEqual(await processTelegramUpdate(staleEnable, repository), {
    status: "ignored",
    connectionDiagnostic: { result: "stale" }
  });
  assert.deepEqual(await processTelegramUpdate(staleEnable, repository), { status: "duplicate", updateId: 100_010 });
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);

  const newerEnable = structuredClone(syntheticConnectionUpdate);
  newerEnable.update_id = 100_021;
  assert.equal((await processTelegramUpdate(newerEnable, repository)).status, "accepted");
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
});

test("a stale disable does not revoke consent after a newer connection update", async () => {
  const repository = await boundRepository();
  const nowSeconds = 1_800_000_000;
  const processAt = (update: unknown) => processTelegramUpdate(update, repository, {
    nowSeconds,
    chatHashSecret: "",
    aiReadyProviders: []
  });
  const enabled = structuredClone(syntheticConnectionUpdate);
  enabled.update_id = 100_020;
  assert.equal((await processAt(enabled)).status, "accepted");

  await repository.grantBusinessChatAiConsent(SYNTHETIC_TENANT_ID, {
    connectionId: SYNTHETIC_CONNECTION_ID,
    chatHash: "a".repeat(64),
    clientLabel: "Synthetic Client",
    provider: "openai",
    grantedAt: new Date(nowSeconds * 1_000).toISOString(),
    grantedMessageId: 51,
    expiresAt: new Date((nowSeconds + 60 * 60) * 1_000).toISOString()
  });

  const staleDisable = structuredClone(enabled);
  staleDisable.update_id = 100_010;
  staleDisable.business_connection.is_enabled = false;
  assert.deepEqual(await processAt(staleDisable), {
    status: "ignored",
    connectionDiagnostic: { result: "stale" }
  });
  assert.notEqual(await repository.activeBusinessChatAiConsent(
    SYNTHETIC_TENANT_ID, SYNTHETIC_CONNECTION_ID, "a".repeat(64), nowSeconds
  ), undefined);
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
});

test("a lower update ID is accepted after Telegram's documented sequence reset interval", async () => {
  const repository = await boundRepository();
  const firstReceivedAt = 1_800_000_000;
  const processAt = (update: unknown, nowSeconds: number) => processTelegramUpdate(update, repository, {
    nowSeconds,
    chatHashSecret: "",
    aiReadyProviders: []
  });
  const disabled = {
    update_id: 200,
    business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
  };
  const resetEnable = structuredClone(syntheticConnectionUpdate);
  resetEnable.update_id = 10;

  assert.equal((await processAt(disabled, firstReceivedAt)).status, "accepted");
  assert.equal((await processAt(resetEnable, firstReceivedAt + 8 * 24 * 60 * 60)).status, "accepted");
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
});

test("storage failure rolls back the update claim and connection change", async () => {
  class FailingRepository extends MemoryTenantRepository {
    failOnce = true;

    override async applyBusinessConnectionUpdate(
      connectionId: string,
      ownerId: string,
      enabled: boolean,
      updateId: number,
      receivedAtSeconds: number
    ): Promise<{ workspaceId: string; applied: boolean } | undefined> {
      const result = await super.applyBusinessConnectionUpdate(
        connectionId, ownerId, enabled, updateId, receivedAtSeconds
      );
      if (this.failOnce) {
        this.failOnce = false;
        throw new Error("synthetic storage failure");
      }
      return result;
    }
  }

  const repository = new FailingRepository();
  await repository.createWorkspace(SYNTHETIC_TENANT_ID);
  await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  await assert.rejects(processTelegramUpdate(syntheticConnectionUpdate, repository), /synthetic storage failure/);
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);
  assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, repository)).status, "accepted");
});
