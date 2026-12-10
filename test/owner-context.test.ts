import assert from "node:assert/strict";
import test from "node:test";
import type { OwnerAssistantFacts } from "../src/assistant.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { selectOwnerAssistantContext } from "../src/owner-context.ts";
import { SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID } from "../synthetic-fixtures.ts";

const OTHER_WORKSPACE = "tenant_context_other";
const PERIOD = { fromDate: "2026-04-01", toDate: "2026-04-30" } as const;
const SESSION_HASH = "b".repeat(64);
const SESSION_EXPIRES_AT = 1_800_100_000;

async function ownerSession(repository: MemoryTenantRepository) {
  assert.equal(await repository.issueSession(
    SESSION_HASH, SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID, SESSION_EXPIRES_AT
  ), true);
  const session = await repository.sessionForTokenHash(SESSION_HASH, 1_800_000_000);
  assert.ok(session);
  return session!;
}

test("owner context selector loads only the requested workspace service catalog", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.createWorkspace(OTHER_WORKSPACE), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  const ownerService = await repository.createService(SYNTHETIC_TENANT_ID, {
    title: "Synthetic consultation",
    description: "Fictional service details",
    durationMinutes: 60,
    priceMinor: 12_500,
    currency: "USD"
  });
  assert.ok(ownerService);
  await repository.createService(OTHER_WORKSPACE, {
    title: "Other workspace service",
    description: "Must not be selected",
    durationMinutes: 30,
    priceMinor: 4_000,
    currency: "USD"
  });
  const calls: string[] = [];
  const originalListServices = repository.listServices.bind(repository);
  repository.listServices = async (workspaceId) => {
    calls.push(`services:${workspaceId}`);
    return originalListServices(workspaceId);
  };
  repository.summarizeAppointments = async () => {
    calls.push("appointments");
    return [];
  };
  repository.summarizeLedgerEntries = async () => {
    calls.push("ledger");
    return [];
  };

  const session = await ownerSession(repository);
  const context = await selectOwnerAssistantContext(repository, session, "services");

  assert.deepEqual(calls, [`services:${SYNTHETIC_TENANT_ID}`]);
  assert.deepEqual(context.services?.map((service) => service.title), ["Synthetic consultation"]);
  assert.equal("workspaceId" in context, false);
  assert.equal("clientName" in context, false);
});

test("owner context selector fetches bounded ledger aggregates only for the session workspace", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  const calls: Array<[string, string, string]> = [];
  repository.summarizeLedgerEntries = async (workspaceId, period) => {
    calls.push(["ledger", workspaceId, `${period.fromDate}/${period.toDate}`]);
    return [{ currency: "USD", kind: "income", entryCount: 2, amountMinor: "18000" }];
  };
  repository.listServices = async () => {
    calls.push(["services", "", ""]);
    return [];
  };
  repository.summarizeAppointments = async () => {
    calls.push(["appointments", "", ""]);
    return [];
  };

  const session = await ownerSession(repository);
  const context = await selectOwnerAssistantContext(repository, session, "ledger_summary", PERIOD);

  assert.deepEqual(calls, [["ledger", SYNTHETIC_TENANT_ID, "2026-04-01/2026-04-30"]]);
  assert.deepEqual(context.summaries, [{ currency: "USD", kind: "income", entryCount: 2, amount: "USD 180.00" }]);
  assert.equal("description" in (context.summaries?.[0] ?? {}), false);
});

test("owner context selector uses count-only calendar facts and requires an explicit period", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
  assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
  const calls: Array<[string, string, string]> = [];
  repository.summarizeAppointments = async (workspaceId, period) => {
    calls.push(["appointments", workspaceId, `${period.fromDate}/${period.toDate}`]);
    return [{ localDate: "2026-04-14", confirmedCount: 2, completedCount: 1, cancelledCount: 0 }];
  };
  repository.listServices = async () => [];
  repository.summarizeLedgerEntries = async () => [];
  const session = await ownerSession(repository);

  const context: OwnerAssistantFacts = await selectOwnerAssistantContext(
    repository, session, "calendar_summary", PERIOD
  );
  assert.deepEqual(calls, [["appointments", SYNTHETIC_TENANT_ID, "2026-04-01/2026-04-30"]]);
  assert.deepEqual(context.appointmentCounts, {
    confirmed: 2,
    completed: 1,
    cancelled: 0,
    byLocalDate: [{ localDate: "2026-04-14", confirmedCount: 2, completedCount: 1, cancelledCount: 0 }]
  });
  await assert.rejects(selectOwnerAssistantContext(repository, session, "calendar_summary"),
    /owner_assistant_context_period_required/);
  await assert.rejects(selectOwnerAssistantContext(repository, session, "ledger_summary"),
    /owner_assistant_context_period_required/);
});
