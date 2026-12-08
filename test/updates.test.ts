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

test("routes only metadata to the workspace bound to the Telegram owner", async () => {
  const repository = await boundRepository();

  assert.deepEqual(await processTelegramUpdate(syntheticConnectionUpdate, repository), {
    status: "accepted",
    eventType: "business_connection",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_001
  });
  const message = await processTelegramUpdate(syntheticBusinessMessageUpdate, repository);
  assert.deepEqual(message, {
    status: "accepted",
    eventType: "business_message",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_002
  });
  assert.equal(JSON.stringify(message).includes("SYNTHETIC FIXTURE ONLY"), false);
});

test("does not retain update IDs for unmapped events and deduplicates accepted retries", async () => {
  const repository = new MemoryTenantRepository();
  const retry = structuredClone(syntheticConnectionUpdate);
  retry.update_id = 100_030;

  assert.deepEqual(await processTelegramUpdate(retry, repository), { status: "ignored" });
  await repository.createWorkspace(SYNTHETIC_TENANT_ID);
  await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  assert.equal((await processTelegramUpdate(retry, repository)).status, "accepted");
  assert.deepEqual(await processTelegramUpdate(retry, repository), { status: "duplicate", updateId: 100_030 });
});

test("a connection cannot be reassigned across workspaces", async () => {
  const repository = await boundRepository();
  await repository.createWorkspace("tenant_demo_002");
  await repository.bindOwner("700000002", "tenant_demo_002");
  assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, repository)).status, "accepted");

  const attemptedReassignment = structuredClone(syntheticConnectionUpdate);
  attemptedReassignment.update_id = 100_031;
  attemptedReassignment.business_connection.user.id = 700_000_002;
  assert.deepEqual(await processTelegramUpdate(attemptedReassignment, repository), { status: "ignored" });
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
});

test("disabled connections stop routing messages", async () => {
  const repository = await boundRepository();
  await processTelegramUpdate(syntheticConnectionUpdate, repository);

  const disabled = {
    update_id: 100_020,
    business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
  };
  assert.equal((await processTelegramUpdate(disabled, repository)).status, "accepted");
  assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);
  assert.equal((await processTelegramUpdate({ ...syntheticBusinessMessageUpdate, update_id: 100_021 }, repository)).status, "ignored");
});

test("storage failure rolls back the update claim and connection change", async () => {
  class FailingRepository extends MemoryTenantRepository {
    failOnce = true;

    override async enableConnection(connectionId: string, ownerId: string): Promise<string | undefined> {
      const result = await super.enableConnection(connectionId, ownerId);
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
