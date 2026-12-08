import assert from "node:assert/strict";
import test from "node:test";
import { TenantRegistry } from "../src/tenant-registry.ts";
import { MemoryUpdateDeduplicator, processTelegramUpdate } from "../src/updates.ts";
import {
  SYNTHETIC_CONNECTION_ID,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID,
  syntheticBusinessMessageUpdate,
  syntheticConnectionUpdate
} from "../synthetic-fixtures.ts";

test("maps connection and message updates to the tenant bound to the owner", () => {
  const tenants = new TenantRegistry();
  const deduplicator = new MemoryUpdateDeduplicator();
  assert.equal(tenants.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);

  const connection = processTelegramUpdate(syntheticConnectionUpdate, tenants, deduplicator);
  assert.deepEqual(connection, {
    status: "accepted",
    eventType: "business_connection",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_001
  });

  const message = processTelegramUpdate(syntheticBusinessMessageUpdate, tenants, deduplicator);
  assert.deepEqual(message, {
    status: "accepted",
    eventType: "business_message",
    tenantId: SYNTHETIC_TENANT_ID,
    updateId: 100_002
  });
  assert.equal(JSON.stringify(message).includes("SYNTHETIC FIXTURE ONLY"), false);
});

test("deduplicates webhook retries and rejects unbound owners", () => {
  const tenants = new TenantRegistry();
  const deduplicator = new MemoryUpdateDeduplicator();
  tenants.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);

  assert.equal(processTelegramUpdate(syntheticConnectionUpdate, tenants, deduplicator).status, "accepted");
  assert.deepEqual(processTelegramUpdate(syntheticConnectionUpdate, tenants, deduplicator), {
    status: "duplicate",
    updateId: 100_001
  });

  const unbound = structuredClone(syntheticConnectionUpdate);
  unbound.update_id = 100_010;
  unbound.business_connection.user.id = 700_000_099;
  assert.deepEqual(processTelegramUpdate(unbound, tenants, deduplicator), { status: "ignored" });
});

test("keeps separate connections in separate tenant mappings", () => {
  const tenants = new TenantRegistry();
  const deduplicator = new MemoryUpdateDeduplicator();
  tenants.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  tenants.bindOwner("700000002", "tenant_demo_002");

  processTelegramUpdate(syntheticConnectionUpdate, tenants, deduplicator);
  const secondConnection = {
    update_id: 100_003,
    business_connection: {
      ...syntheticConnectionUpdate.business_connection,
      id: "business_connection_demo_002",
      user: { id: 700_000_002, is_bot: false, first_name: "Synthetic Owner Two" }
    }
  };
  processTelegramUpdate(secondConnection, tenants, deduplicator);

  assert.equal(tenants.tenantForConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
  assert.equal(tenants.tenantForConnection("business_connection_demo_002"), "tenant_demo_002");
});

test("a disabled connection is removed and subsequent messages are ignored", () => {
  const tenants = new TenantRegistry();
  const deduplicator = new MemoryUpdateDeduplicator();
  tenants.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
  processTelegramUpdate(syntheticConnectionUpdate, tenants, deduplicator);

  const disabled = {
    update_id: 100_020,
    business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
  };
  assert.equal(processTelegramUpdate(disabled, tenants, deduplicator).status, "accepted");
  assert.equal(tenants.tenantForConnection(SYNTHETIC_CONNECTION_ID), undefined);
  assert.equal(processTelegramUpdate({ ...syntheticBusinessMessageUpdate, update_id: 100_021 }, tenants, deduplicator).status, "ignored");
});

test("limits the in-memory dedupe window", () => {
  const deduplicator = new MemoryUpdateDeduplicator(2);
  assert.equal(deduplicator.mark(1), true);
  assert.equal(deduplicator.mark(2), true);
  assert.equal(deduplicator.mark(3), true);
  assert.equal(deduplicator.mark(1), true);
});
