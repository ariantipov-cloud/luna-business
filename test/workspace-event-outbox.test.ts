import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { BOOKING_CONSENT_NOTICE, type BookingRequestOwnerRecord } from "../src/booking-requests.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { runMigrations } from "../src/migrations.ts";
import type { SqlPool, SqlQueryResult } from "../src/postgres-repository.ts";
import { processWorkspaceEventBatch } from "../src/workspace-event-worker.ts";

const WORKSPACE = "tenant_event_outbox_test";
const WORKSPACE_B = "tenant_event_outbox_other";
const SLUG = `ws-${"a".repeat(32)}`;
const NOW_SECONDS = 1_800_000_000;
const REQUEST_ID = `br-${"b".repeat(32)}`;
const APPOINTMENT_ID = `ap-${"c".repeat(32)}`;

function createPostgresHarness(): { database: PGlite; pool: SqlPool } {
  const database = new PGlite();
  const query = async <Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[]
  ): Promise<SqlQueryResult<Row>> => {
    const result = await database.query<Row>(sql, parameters === undefined ? undefined : [...parameters] as never[]);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  };
  let connectionTail: Promise<void> = Promise.resolve();
  const pool: SqlPool = {
    query,
    connect: async () => {
      const previous = connectionTail;
      let release!: () => void;
      connectionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      return { query, release: () => release() };
    },
    end: () => database.close()
  };
  return { database, pool };
}

test("workspace outbox atomically records a public booking and recovers it after a worker restart", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE, SLUG), true);
    assert.equal(await repository.createWorkspace(WORKSPACE_B), true);
    assert.ok(await repository.createService(WORKSPACE, {
      title: "Synthetic consultation", description: "Synthetic only", durationMinutes: 30,
      priceMinor: 2_000, currency: "USD"
    }));
    const service = (await repository.publicServicesForSlug(SLUG))?.[0];
    assert.ok(service);
    if (service === undefined) throw new Error("Synthetic public service missing");
    const request = {
      requestId: REQUEST_ID,
      publicServiceId: service.publicServiceId,
      preferredAt: "2027-01-01T10:00:00.000Z",
      timezoneOffsetMinutes: 0,
      clientName: "Synthetic Outbox Client",
      contactMethod: "email" as const,
      contactValue: "outbox@example.test",
      consentVersion: BOOKING_CONSENT_NOTICE.version,
      consentedAtSeconds: NOW_SECONDS,
      revocationTokenHash: "d".repeat(64)
    };
    assert.equal(await repository.transaction((transaction) => transaction.createBookingRequest(SLUG, request)), true);
    assert.equal(await repository.enqueueWorkspaceEvent({
      workspaceId: WORKSPACE,
      eventType: "booking_request.created",
      aggregateId: REQUEST_ID
    }), false, "the domain event key is idempotent");

    const storedEvent = await pool.query<{ event_type: string; aggregate_id: string; status: string }>(
      "SELECT event_type, aggregate_id, status FROM workspace_event_outbox WHERE workspace_id = $1",
      [WORKSPACE]
    );
    assert.deepEqual(storedEvent.rows, [{
      event_type: "booking_request.created", aggregate_id: REQUEST_ID, status: "pending"
    }]);
    const serializedEvent = JSON.stringify(storedEvent.rows);
    assert.equal(serializedEvent.includes("Synthetic Outbox Client"), false);
    assert.equal(serializedEvent.includes("outbox@example.test"), false);

    assert.ok(await repository.createAvailabilityWindow(WORKSPACE, {
      startsAt: "2027-01-20T09:00:00.000Z",
      endsAt: "2027-01-20T12:00:00.000Z"
    }));
    const confirmation = await repository.confirmBookingRequest(WORKSPACE, REQUEST_ID, {
      startAt: "2027-01-20T10:00:00.000Z",
      utcOffsetMinutes: 0
    });
    assert.equal(confirmation.status, "confirmed");
    if (confirmation.status !== "confirmed") throw new Error("Synthetic appointment was not confirmed");
    assert.equal(await repository.cancelAppointment(
      WORKSPACE, confirmation.appointment.appointmentId, "2027-01-15T00:00:00.000Z"
    ), true);

    const firstWorker = createPostgresTenantRepository(pool);
    const claimed = await firstWorker.claimWorkspaceEvents(NOW_SECONDS, 10, 60);
    assert.equal(claimed.length, 3);
    assert.equal(claimed[0]?.attempts, 1);
    assert.equal(await firstWorker.completeWorkspaceEvent(
      WORKSPACE_B, claimed[0]!.eventId, claimed[0]!.attempts, NOW_SECONDS
    ), false);

    // A new repository instance represents a restarted process; the expired lease is recovered durably.
    const restartedWorker = createPostgresTenantRepository(pool);
    const result = await processWorkspaceEventBatch(restartedWorker, NOW_SECONDS + 60);
    assert.deepEqual(result, { claimed: 3, completed: 3, retried: 0, dead: 0 });
    const snapshot = await restartedWorker.getOwnerAttentionSnapshot(WORKSPACE);
    assert.deepEqual(snapshot?.items, []);
    const finalStatus = await pool.query<{ event_id: string; event_type: string; status: string; attempts: number }>(
      "SELECT event_id, event_type, status, attempts FROM workspace_event_outbox WHERE workspace_id = $1 ORDER BY event_type",
      [WORKSPACE]
    );
    assert.deepEqual(finalStatus.rows.map(({ event_type, status }) => ({ event_type, status })), [
      { event_type: "appointment.cancelled", status: "completed" },
      { event_type: "appointment.confirmed", status: "completed" },
      { event_type: "booking_request.created", status: "completed" }
    ]);
    assert.equal(finalStatus.rows.find(({ event_id }) => event_id === claimed[0]?.eventId)?.attempts, 2);
    assert.equal(finalStatus.rows.reduce((total, row) => total + row.attempts, 0), 6);

    await pool.query("DELETE FROM workspace_event_outbox WHERE workspace_id = $1", [WORKSPACE]);
    await pool.query("DELETE FROM owner_attention_snapshots WHERE workspace_id = $1", [WORKSPACE]);
  } finally {
    await pool.end();
  }
});

test("workspace outbox retries with bounded backoff, dead-letters, and isolates tenant claims", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE), true);
    assert.equal(await repository.createWorkspace(WORKSPACE_B), true);
    assert.equal(await repository.enqueueWorkspaceEvent({
      workspaceId: WORKSPACE,
      eventType: "appointment.confirmed",
      aggregateId: APPOINTMENT_ID
    }), true);

    const first = await repository.claimWorkspaceEvents(NOW_SECONDS, 1, 10);
    assert.equal(first.length, 1);
    assert.equal((await repository.claimWorkspaceEvents(NOW_SECONDS + 9, 1, 10)).length, 0);
    const reclaimed = await repository.claimWorkspaceEvents(NOW_SECONDS + 10, 1, 10);
    assert.equal(reclaimed[0]?.eventId, first[0]?.eventId);
    assert.equal(reclaimed[0]?.attempts, 2);
    assert.equal(await repository.completeWorkspaceEvent(
      WORKSPACE, reclaimed[0]!.eventId, first[0]!.attempts, NOW_SECONDS + 10
    ), false, "an expired worker attempt cannot complete after a newer claim");
    assert.equal(await repository.retryWorkspaceEvent(
      WORKSPACE, reclaimed[0]!.eventId, first[0]!.attempts, NOW_SECONDS + 10, "handler_failed"
    ), "not_found", "an expired worker attempt cannot reschedule a newer claim");
    assert.equal(await repository.retryWorkspaceEvent(
      WORKSPACE, reclaimed[0]!.eventId, reclaimed[0]!.attempts, NOW_SECONDS + 10, "handler_failed"
    ),
      "retry_scheduled");
    assert.equal((await repository.claimWorkspaceEvents(NOW_SECONDS + 39, 1, 10)).length, 0);

    let event = (await repository.claimWorkspaceEvents(NOW_SECONDS + 40, 1, 10))[0];
    assert.equal(event?.attempts, 3);
    assert.equal(await repository.retryWorkspaceEvent(
      WORKSPACE, event!.eventId, event!.attempts, NOW_SECONDS + 40, "handler_failed"
    ),
      "retry_scheduled");
    event = (await repository.claimWorkspaceEvents(NOW_SECONDS + 100, 1, 10))[0];
    assert.equal(event?.attempts, 4);
    assert.equal(await repository.retryWorkspaceEvent(
      WORKSPACE, event!.eventId, event!.attempts, NOW_SECONDS + 100, "unsupported_event"
    ),
      "retry_scheduled");
    event = (await repository.claimWorkspaceEvents(NOW_SECONDS + 220, 1, 10))[0];
    assert.equal(event?.attempts, 5);
    assert.equal(await repository.retryWorkspaceEvent(
      WORKSPACE, event!.eventId, event!.attempts, NOW_SECONDS + 220, "handler_failed"
    ),
      "dead");
    assert.equal((await repository.claimWorkspaceEvents(NOW_SECONDS + 10_000, 1, 10)).length, 0);
    assert.equal(await repository.completeWorkspaceEvent(
      WORKSPACE_B, event!.eventId, event!.attempts, NOW_SECONDS + 10_000
    ), false);

    await pool.query("DELETE FROM workspace_event_outbox WHERE workspace_id = $1", [WORKSPACE]);
  } finally {
    await pool.end();
  }
});

test("workspace snapshot refreshes serialize out-of-order workers and keep the latest workspace facts", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(WORKSPACE), true);
  assert.equal(await repository.enqueueWorkspaceEvent({
    workspaceId: WORKSPACE,
    eventType: "appointment.confirmed",
    aggregateId: APPOINTMENT_ID
  }), true);
  assert.equal(await repository.enqueueWorkspaceEvent({
    workspaceId: WORKSPACE,
    eventType: "appointment.cancelled",
    aggregateId: APPOINTMENT_ID
  }), true);

  let visibleBookingRequests = 1;
  let listCalls = 0;
  let releaseFirstRead!: () => void;
  let signalFirstRead!: () => void;
  const firstReadStarted = new Promise<void>((resolve) => { signalFirstRead = resolve; });
  const firstReadGate = new Promise<void>((resolve) => { releaseFirstRead = resolve; });
  repository.listPendingBookingRequests = async () => {
    const observed = visibleBookingRequests;
    listCalls += 1;
    if (listCalls === 1) {
      signalFirstRead();
      await firstReadGate;
    }
    return Array.from({ length: observed }, () => ({} as BookingRequestOwnerRecord));
  };

  const now = Math.floor(Date.now() / 1_000);
  const firstWorker = processWorkspaceEventBatch(repository, now, 1, () => now + 1);
  await firstReadStarted;
  visibleBookingRequests = 2;
  const secondWorker = processWorkspaceEventBatch(repository, now, 1, () => now + 2);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(listCalls, 1, "the next worker must wait while the workspace snapshot is being rebuilt");

  releaseFirstRead();
  const results = await Promise.all([firstWorker, secondWorker]);
  assert.deepEqual(results, [
    { claimed: 1, completed: 1, retried: 0, dead: 0 },
    { claimed: 1, completed: 1, retried: 0, dead: 0 }
  ]);
  assert.deepEqual((await repository.getOwnerAttentionSnapshot(WORKSPACE))?.items, [
    { category: "booking_requests", count: 2 }
  ]);
});

test("a reclaimed workspace event attempt cannot persist its stale snapshot", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(WORKSPACE), true);
  assert.equal(await repository.enqueueWorkspaceEvent({
    workspaceId: WORKSPACE,
    eventType: "appointment.confirmed",
    aggregateId: APPOINTMENT_ID
  }), true);
  const now = Math.floor(Date.now() / 1_000);
  const previousSnapshot = {
    generatedAt: new Date(now * 1_000).toISOString(),
    appointmentWindowEndsAt: new Date((now + 86_400) * 1_000).toISOString(),
    items: [{ category: "booking_requests" as const, count: 4 }]
  };
  await repository.saveOwnerAttentionSnapshot(WORKSPACE, previousSnapshot);
  const [event] = await repository.claimWorkspaceEvents(now, 1, 10);
  assert.ok(event);
  if (event === undefined) throw new Error("Synthetic workspace event was not claimed");

  let signalProcessing!: () => void;
  let releaseProcessing!: () => void;
  const processingStarted = new Promise<void>((resolve) => { signalProcessing = resolve; });
  const processingGate = new Promise<void>((resolve) => { releaseProcessing = resolve; });
  const oldAttempt = repository.processClaimedWorkspaceEvent(event, 10, () => now + 1, async (session) => {
    signalProcessing();
    await processingGate;
    await session.saveOwnerAttentionSnapshot(WORKSPACE, {
      generatedAt: new Date((now + 1) * 1_000).toISOString(),
      appointmentWindowEndsAt: new Date((now + 86_401) * 1_000).toISOString(),
      items: [{ category: "booking_requests", count: 99 }]
    });
  });
  await processingStarted;
  const [newAttempt] = await repository.claimWorkspaceEvents(now + 11, 1, 10);
  assert.equal(newAttempt?.attempts, 2);
  releaseProcessing();

  assert.equal(await oldAttempt, "stale");
  assert.deepEqual(await repository.getOwnerAttentionSnapshot(WORKSPACE), previousSnapshot);
});

test("workspace event batches preserve tenant isolation and cap local connection pressure", async () => {
  const repository = new MemoryTenantRepository();
  const workspaces = Array.from({ length: 7 }, (_, index) => `tenant_event_capacity_${index}`);
  for (const [index, workspaceId] of workspaces.entries()) {
    assert.equal(await repository.createWorkspace(workspaceId), true);
    assert.equal(await repository.enqueueWorkspaceEvent({
      workspaceId,
      eventType: "appointment.confirmed",
      aggregateId: `ap-${String(index + 1).padStart(32, "0")}`
    }), true);
  }

  let activeWorkspaceReads = 0;
  let maxActiveWorkspaceReads = 0;
  let firstWaveStarted!: () => void;
  let releaseFirstWave!: () => void;
  const firstWave = new Promise<void>((resolve) => { firstWaveStarted = resolve; });
  const firstWaveGate = new Promise<void>((resolve) => { releaseFirstWave = resolve; });
  repository.listPendingBookingRequests = async (workspaceId) => {
    const index = workspaces.indexOf(workspaceId);
    activeWorkspaceReads += 1;
    maxActiveWorkspaceReads = Math.max(maxActiveWorkspaceReads, activeWorkspaceReads);
    if (activeWorkspaceReads === 4) firstWaveStarted();
    if (index < 4) await firstWaveGate;
    activeWorkspaceReads -= 1;
    return Array.from({ length: index + 1 }, () => ({} as BookingRequestOwnerRecord));
  };

  const now = Math.floor(Date.now() / 1_000);
  const processing = processWorkspaceEventBatch(repository, now, 20, () => now + 1);
  await firstWave;
  assert.equal(maxActiveWorkspaceReads, 4, "at most four workspace rebuilds may use connections concurrently");
  releaseFirstWave();
  assert.deepEqual(await processing, { claimed: 7, completed: 7, retried: 0, dead: 0 });
  assert.equal(maxActiveWorkspaceReads, 4);
  for (const [index, workspaceId] of workspaces.entries()) {
    assert.deepEqual((await repository.getOwnerAttentionSnapshot(workspaceId))?.items, [
      { category: "booking_requests", count: index + 1 }
    ]);
  }
});

test("workspace event failure rolls back its snapshot and leaves the claim retryable", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE), true);
    assert.equal(await repository.enqueueWorkspaceEvent({
      workspaceId: WORKSPACE,
      eventType: "appointment.confirmed",
      aggregateId: APPOINTMENT_ID
    }), true);
    const [event] = await repository.claimWorkspaceEvents(NOW_SECONDS, 1, 60);
    assert.ok(event);
    if (event === undefined) throw new Error("Synthetic workspace event was not claimed");

    await assert.rejects(repository.processClaimedWorkspaceEvent(event, 60, () => NOW_SECONDS, async (session) => {
      await session.saveOwnerAttentionSnapshot(WORKSPACE, {
        generatedAt: new Date(NOW_SECONDS * 1_000).toISOString(),
        appointmentWindowEndsAt: new Date((NOW_SECONDS + 86_400) * 1_000).toISOString(),
        items: [{ category: "booking_requests", count: 1 }]
      });
      throw new Error("synthetic snapshot failure");
    }), /synthetic snapshot failure/);
    assert.equal(await repository.getOwnerAttentionSnapshot(WORKSPACE), undefined);
    assert.equal(await repository.retryWorkspaceEvent(
      WORKSPACE, event.eventId, event.attempts, NOW_SECONDS, "handler_failed"
    ), "retry_scheduled");
  } finally {
    await pool.end();
  }
});

test("workspace event insertion rolls back with its containing domain transaction", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE), true);
    await assert.rejects(repository.transaction(async (transaction) => {
      await transaction.enqueueWorkspaceEvent({
        workspaceId: WORKSPACE,
        eventType: "appointment.completed",
        aggregateId: APPOINTMENT_ID
      });
      throw new Error("synthetic domain transaction failure");
    }), /synthetic domain transaction failure/);
    assert.deepEqual(await repository.claimWorkspaceEvents(NOW_SECONDS, 10, 30), []);
  } finally {
    await pool.end();
  }
});
