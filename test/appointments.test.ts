import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAppServer } from "../src/app.ts";
import { BOOKING_CONSENT_NOTICE } from "../src/booking-requests.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import { runMigrations } from "../src/migrations.ts";
import type { SqlPool, SqlQueryResult } from "../src/postgres-repository.ts";

const WORKSPACE_A = "tenant_appointments_a";
const WORKSPACE_B = "tenant_appointments_b";
const OWNER_A = "700000201";
const OWNER_B = "700000202";
const SLUG_A = `ws-${"c".repeat(32)}`;
const SLUG_B = `ws-${"d".repeat(32)}`;
const TOKEN_A = "C".repeat(43);
const TOKEN_B = "D".repeat(43);
const NOW_SECONDS = 1_800_000_000;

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

function cookie(token: string): string {
  return `luna_session=${token}`;
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

async function startServer(repository: ReturnType<typeof createPostgresTenantRepository>) {
  const server = createAppServer({
    webhookSecret: "synthetic-only-unused",
    botUsername: "synthetic_appointment_bot",
    repository,
    nowSeconds: () => NOW_SECONDS,
    sessionPersistenceAvailable: true
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  if (address === null || typeof address === "string") throw new Error("Expected a local listener");
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server: ReturnType<typeof createAppServer>): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function seedOwner(
  repository: ReturnType<typeof createPostgresTenantRepository>,
  ownerId: string,
  workspaceId: string,
  token: string
): Promise<void> {
  assert.equal(await repository.bindOwner(ownerId, workspaceId), true);
  assert.equal(await repository.issueSession(
    createHash("sha256").update(token).digest("hex"), ownerId, workspaceId, NOW_SECONDS + 86_400
  ), true);
}

async function createRequest(
  origin: string,
  publicSlug: string,
  publicServiceId: string,
  clientName: string,
  ownerToken: string
): Promise<string> {
  const response = await postJson(`${origin}/api/public/workspaces/${publicSlug}/booking-requests`, {
    publicServiceId,
    preferredAt: "2027-03-15T10:30:00+08:00",
    clientName,
    contactMethod: "email",
    contactValue: `${clientName.toLowerCase().replaceAll(" ", ".")}@example.test`,
    consent: true,
    consentVersion: BOOKING_CONSENT_NOTICE.version
  });
  assert.equal(response.status, 201);
  const pending = await fetch(`${origin}/api/owner/booking-requests`, { headers: { cookie: cookie(ownerToken) } });
  assert.equal(pending.status, 200);
  const request = ((await pending.json()) as { requests: Array<{ requestId: string; clientName: string }> })
    .requests.find((item) => item.clientName === clientName);
  assert.ok(request !== undefined);
  return request.requestId;
}

test("owner availability and appointments enforce containment, boundaries, isolation and cancellation", async () => {
  const { pool } = createPostgresHarness();
  try {
    assert.deepEqual(await runMigrations(pool, "up"), [
      "0001_tenant_persistence", "0002_owner_sessions", "0003_service_catalog", "0004_booking_requests",
      "0005_appointments", "0006_confirmed_revocation", "0007_manual_ledger", "0008_marketing_workspace",
      "0009_booking_follow_up_consent", "0010_business_chat_ai", "0011_ai_usage_budget", "0012_business_chat_update_order",
      "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids",
      "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"
    ]);
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE_A, SLUG_A), true);
    assert.equal(await repository.createWorkspace(WORKSPACE_B, SLUG_B), true);
    await seedOwner(repository, OWNER_A, WORKSPACE_A, TOKEN_A);
    await seedOwner(repository, OWNER_B, WORKSPACE_B, TOKEN_B);
    const serviceA = await repository.createService(WORKSPACE_A, {
      title: "Synthetic consultation", description: "Synthetic", durationMinutes: 45, priceMinor: 3_500, currency: "USD"
    });
    const serviceB = await repository.createService(WORKSPACE_B, {
      title: "Synthetic tenant B service", description: "Synthetic", durationMinutes: 30, priceMinor: 2_000, currency: "USD"
    });
    assert.ok(serviceA !== undefined && serviceB !== undefined);
    const publicServiceA = (await repository.publicServicesForSlug(SLUG_A))?.[0];
    const publicServiceB = (await repository.publicServicesForSlug(SLUG_B))?.[0];
    assert.ok(publicServiceA !== undefined && publicServiceB !== undefined);

    const { server, origin } = await startServer(repository);
    const ownerA = { cookie: cookie(TOKEN_A) };
    const ownerB = { cookie: cookie(TOKEN_B) };
    try {
      const availabilityPath = `${origin}/api/owner/availability-windows`;
      const noOffset = await postJson(availabilityPath, {
        startsAt: "2027-03-15T10:00:00",
        endsAt: "2027-03-15T13:00:00+08:00"
      }, ownerA);
      assert.equal(noOffset.status, 400);
      assert.equal((await postJson(availabilityPath, {
        startsAt: "2027-03-15T10:00:00Z",
        endsAt: "2027-03-15T13:00:00+08:00"
      }, ownerA)).status, 400);
      const createdWindowResponse = await postJson(availabilityPath, {
        startsAt: "2027-03-15T10:00:00+08:00",
        endsAt: "2027-03-15T13:00:00+08:00"
      }, ownerA);
      assert.equal(createdWindowResponse.status, 201);
      const createdWindow = (await createdWindowResponse.json() as {
        window: { windowId: string; startsAt: string; endsAt: string }
      }).window;
      assert.match(createdWindow.windowId, /^av-[a-f0-9]{32}$/);
      assert.equal(createdWindow.startsAt, "2027-03-15T02:00:00.000Z");
      assert.equal(createdWindow.endsAt, "2027-03-15T05:00:00.000Z");
      const tenantBWindow = await postJson(availabilityPath, {
        startsAt: "2027-03-15T10:00:00+08:00",
        endsAt: "2027-03-15T11:00:00+08:00"
      }, ownerB);
      assert.equal(tenantBWindow.status, 201);
      const tenantBWindowId = ((await tenantBWindow.json()) as { window: { windowId: string } }).window.windowId;
      assert.equal((await fetch(`${availabilityPath}?workspaceId=${WORKSPACE_B}`, { headers: ownerA })).status, 400);
      assert.equal((await postJson(availabilityPath, {
        startsAt: "2027-03-15T10:00:00+08:00",
        endsAt: "2027-03-15T11:00:00+08:00",
        workspaceId: WORKSPACE_B
      }, ownerA)).status, 400);
      const windowsA = (await (await fetch(availabilityPath, { headers: ownerA })).json() as {
        windows: Array<{ windowId: string }>;
      }).windows;
      const windowsB = (await (await fetch(availabilityPath, { headers: ownerB })).json() as {
        windows: Array<{ windowId: string }>;
      }).windows;
      assert.deepEqual(windowsA.map(({ windowId }) => windowId), [createdWindow.windowId]);
      assert.deepEqual(windowsB.map(({ windowId }) => windowId), [tenantBWindowId]);
      assert.equal((await fetch(`${availabilityPath}/${tenantBWindowId}`, { method: "DELETE", headers: ownerA })).status, 404);

      const request1 = await createRequest(origin, SLUG_A, publicServiceA.publicServiceId, "Synthetic First Client", TOKEN_A);
      const request2 = await createRequest(origin, SLUG_A, publicServiceA.publicServiceId, "Synthetic Adjacent Client", TOKEN_A);
      const request3 = await createRequest(origin, SLUG_A, publicServiceA.publicServiceId, "Synthetic Cancelled Slot Client", TOKEN_A);
      const request4 = await createRequest(origin, SLUG_A, publicServiceA.publicServiceId, "Synthetic Concurrent Client Four", TOKEN_A);
      const request5 = await createRequest(origin, SLUG_A, publicServiceA.publicServiceId, "Synthetic Concurrent Client Five", TOKEN_A);
      const requestB = await createRequest(origin, SLUG_B, publicServiceB.publicServiceId, "Synthetic Tenant B Client", TOKEN_B);
      const confirmPath = (requestId: string) => `${origin}/api/owner/booking-requests/${requestId}/confirm`;

      assert.equal((await postJson(confirmPath(request1), { startAt: "2027-03-15T10:15:00" }, ownerA)).status, 400);
      assert.equal((await postJson(confirmPath(request1), {
        startAt: "2027-03-15T12:30:00+08:00"
      }, ownerA)).status, 409, "the whole 45-minute appointment must fit in one window");
      assert.equal((await postJson(confirmPath(request1), {
        startAt: "2027-03-15T10:15:00+08:00", workspaceId: WORKSPACE_B
      }, ownerA)).status, 400);

      const confirmed1Response = await postJson(confirmPath(request1), { startAt: "2027-03-15T10:15:00+08:00" }, ownerA);
      assert.equal(confirmed1Response.status, 201);
      const confirmed1 = (await confirmed1Response.json() as { appointment: Record<string, unknown> }).appointment;
      assert.deepEqual(Object.keys(confirmed1).sort(), [
        "appointmentId", "clientName", "endAt", "serviceTitle", "startAt", "status", "utcOffsetMinutes"
      ]);
      assert.match(String(confirmed1.appointmentId), /^ap-[a-f0-9]{32}$/);
      assert.equal(confirmed1.startAt, "2027-03-15T02:15:00.000Z");
      assert.equal(confirmed1.endAt, "2027-03-15T03:00:00.000Z");
      assert.equal(confirmed1.utcOffsetMinutes, 480);
      assert.equal(confirmed1.status, "confirmed");
      assert.equal(confirmed1.clientName, "Synthetic First Client");

      const adjacentResponse = await postJson(confirmPath(request2), { startAt: "2027-03-15T11:00:00+08:00" }, ownerA);
      assert.equal(adjacentResponse.status, 201, "an appointment can start exactly when another ends");
      assert.equal((await postJson(confirmPath(request3), { startAt: "2027-03-15T10:15:00+08:00" }, ownerA)).status, 409);
      assert.equal((await postJson(confirmPath(request1), { startAt: "2027-03-15T11:45:00+08:00" }, ownerA)).status, 404);

      const appointmentPath = `${origin}/api/owner/appointments`;
      assert.equal((await fetch(`${appointmentPath}?tenant_id=${WORKSPACE_B}`, { headers: ownerA })).status, 400);
      assert.equal((await fetch(appointmentPath, { headers: {} })).status, 401);
      assert.equal((await fetch(appointmentPath, { headers: ownerB })).status, 200);
      const crossTenantCancel = await fetch(`${appointmentPath}/${confirmed1.appointmentId}`, { method: "DELETE", headers: ownerB });
      assert.equal(crossTenantCancel.status, 404);
      const cancelled = await fetch(`${appointmentPath}/${confirmed1.appointmentId}`, { method: "DELETE", headers: ownerA });
      assert.equal(cancelled.status, 200);
      assert.deepEqual(await cancelled.json(), { cancelled: true });
      assert.equal((await fetch(`${appointmentPath}/${confirmed1.appointmentId}`, { method: "DELETE", headers: ownerA })).status, 404);

      const releasedSlotResponse = await postJson(confirmPath(request3), { startAt: "2027-03-15T10:15:00+08:00" }, ownerA);
      assert.equal(releasedSlotResponse.status, 201, "a cancelled appointment releases its interval");
      const appointmentsA = (await (await fetch(appointmentPath, { headers: ownerA })).json() as {
        appointments: Array<{ clientName?: string; status: string; utcOffsetMinutes: number }>;
      }).appointments;
      assert.equal(appointmentsA.filter(({ status }) => status === "cancelled")[0]?.clientName, undefined,
        "cancellation removes identity details from the appointment response");
      assert.deepEqual(appointmentsA.filter(({ status }) => status === "confirmed").map(({ clientName }) => clientName).sort(), [
        "Synthetic Adjacent Client", "Synthetic Cancelled Slot Client"
      ]);
      assert.ok(appointmentsA.every(({ utcOffsetMinutes }) => utcOffsetMinutes === 480));
      assert.deepEqual(await repository.listConfirmedAppointmentIntervals(WORKSPACE_A), [
        { startAt: "2027-03-15T02:15:00.000Z", endAt: "2027-03-15T03:00:00.000Z" },
        { startAt: "2027-03-15T03:00:00.000Z", endAt: "2027-03-15T03:45:00.000Z" }
      ]);
      assert.deepEqual(await repository.listConfirmedAppointmentIntervals(WORKSPACE_B), []);
      const pendingA = (await repository.listPendingBookingRequests(WORKSPACE_A)).map(({ requestId }) => requestId);
      assert.ok(pendingA.includes(request4) && pendingA.includes(request5));
      assert.deepEqual((await repository.listPendingBookingRequests(WORKSPACE_B)).map(({ requestId }) => requestId), [requestB]);

      const removeWindow = await fetch(`${availabilityPath}/${createdWindow.windowId}`, { method: "DELETE", headers: ownerA });
      assert.equal(removeWindow.status, 200);
      assert.deepEqual(await removeWindow.json(), { removed: true });
      assert.equal((await fetch(availabilityPath, { headers: ownerA }).then((response) => response.json()) as {
        windows: unknown[]
      }).windows.length, 0);

      await pool.query("DELETE FROM appointments WHERE workspace_id IN ($1, $2)", [WORKSPACE_A, WORKSPACE_B]);
      await pool.query("DELETE FROM booking_requests WHERE workspace_id IN ($1, $2)", [WORKSPACE_A, WORKSPACE_B]);
      await pool.query("DELETE FROM workspace_event_outbox WHERE workspace_id IN ($1, $2)", [WORKSPACE_A, WORKSPACE_B]);

      assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);


      assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0017_business_chat_recommendation_freshness"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0016_workspace_event_outbox"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0015_opaque_business_connection_ids"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0014_business_connection_update_order"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0013_business_chat_consent_v3"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0012_business_chat_update_order"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0011_ai_usage_budget"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0010_business_chat_ai"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0009_booking_follow_up_consent"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0008_marketing_workspace"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0007_manual_ledger"]);
      assert.deepEqual(await runMigrations(pool, "down"), ["0006_confirmed_revocation"]);
      assert.equal((await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM booking_requests WHERE workspace_id = $1 AND status = 'confirmed'",
        [WORKSPACE_A]
      )).rows[0]?.count, "0", "rollback removes requests whose appointment state it drops");
    } finally {
      await closeServer(server);
    }
  } finally {
    await pool.end();
  }
});

test("confirmed requests retain a one-time token until revocation and keep an anonymous calendar interval", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace(WORKSPACE_A, SLUG_A);
    await seedOwner(repository, OWNER_A, WORKSPACE_A, TOKEN_A);
    await repository.createService(WORKSPACE_A, {
      title: "Synthetic revocable consultation", description: "Synthetic", durationMinutes: 45,
      priceMinor: 3_500, currency: "USD"
    });
    const publicService = (await repository.publicServicesForSlug(SLUG_A))?.[0];
    assert.ok(publicService !== undefined);
    const { server, origin } = await startServer(repository);
    const owner = { cookie: cookie(TOKEN_A) };
    const pendingPath = `${origin}/api/public/workspaces/${SLUG_A}/booking-requests`;
    const revokePath = `${origin}/api/public/booking-requests/revoke`;
    const appointmentPath = `${origin}/api/owner/appointments`;
    try {
      await postJson(`${origin}/api/owner/availability-windows`, {
        startsAt: "2027-03-15T10:00:00+08:00", endsAt: "2027-03-15T13:00:00+08:00"
      }, owner);

      const firstSubmission = await postJson(pendingPath, {
        publicServiceId: publicService.publicServiceId,
        preferredAt: "2027-03-15T10:30:00+08:00",
        clientName: "Synthetic Confirmed Client",
        contactMethod: "email",
        contactValue: "confirmed@example.test",
        consent: true,
        consentVersion: BOOKING_CONSENT_NOTICE.version
      });
      assert.equal(firstSubmission.status, 201);
      const firstSubmissionBody = await firstSubmission.json() as { revocationToken: string };
      const firstToken = firstSubmissionBody.revocationToken;
      const firstTokenHash = createHash("sha256").update(firstToken).digest("hex");
      assert.deepEqual(Object.keys(firstSubmissionBody), ["status", "revocationToken"]);
      const firstStored = await pool.query<{ request_id: string; revocation_token_hash: string }>(
        "SELECT request_id, revocation_token_hash FROM booking_requests WHERE revocation_token_hash = $1",
        [firstTokenHash]
      );
      assert.equal(firstStored.rows.length, 1);
      assert.equal(firstStored.rows[0]?.revocation_token_hash, firstTokenHash);
      assert.equal(JSON.stringify(firstStored.rows).includes(firstToken), false);
      const firstRequestId = firstStored.rows[0]?.request_id;
      assert.ok(firstRequestId !== undefined);

      const firstConfirmation = await postJson(
        `${origin}/api/owner/booking-requests/${firstRequestId}/confirm`,
        { startAt: "2027-03-15T10:15:00+08:00" }, owner
      );
      assert.equal(firstConfirmation.status, 201);
      const confirmed = (await firstConfirmation.json() as {
        appointment: { appointmentId: string; clientName: string; startAt: string; endAt: string }
      }).appointment;
      assert.equal(confirmed.clientName, "Synthetic Confirmed Client");
      assert.equal(JSON.stringify(confirmed).includes(firstToken), false);
      const confirmedRequestState = await pool.query<{ revocation_token_hash: string | null; status: string }>(
        "SELECT revocation_token_hash, status FROM booking_requests WHERE request_id = $1", [firstRequestId]
      );
      assert.deepEqual(confirmedRequestState.rows[0], { status: "confirmed", revocation_token_hash: firstTokenHash });

      const firstRevocation = await postJson(revokePath, { revocationToken: firstToken });
      assert.equal(firstRevocation.status, 200);
      assert.equal((await postJson(revokePath, { revocationToken: firstToken })).status, 404);
      const afterRevocation = (await (await fetch(appointmentPath, { headers: owner })).json() as {
        appointments: Array<Record<string, unknown>>
      }).appointments;
      const retained = afterRevocation.find((appointment) => appointment.appointmentId === confirmed.appointmentId);
      assert.ok(retained !== undefined);
      assert.equal(retained.serviceTitle, "Synthetic revocable consultation");
      assert.equal(retained.startAt, confirmed.startAt);
      assert.equal(retained.endAt, confirmed.endAt);
      assert.equal(Object.hasOwn(retained, "clientName"), false);
      assert.equal(JSON.stringify(afterRevocation).includes("Synthetic Confirmed Client"), false);
      assert.equal(JSON.stringify(afterRevocation).includes("confirmed@example.test"), false);
      assert.equal(JSON.stringify(afterRevocation).includes(firstToken), false);
      const firstRevokedRow = await pool.query<{
        status: string; service_id: string | null; preferred_at: string | null; client_name: string | null;
        contact_method: string | null; contact_value: string | null; revocation_token_hash: string | null;
      }>(
        `SELECT status, service_id::text AS service_id, preferred_at::text AS preferred_at,
                client_name, contact_method, contact_value, revocation_token_hash
         FROM booking_requests WHERE request_id = $1`, [firstRequestId]
      );
      assert.deepEqual(firstRevokedRow.rows[0], {
        status: "revoked", service_id: null, preferred_at: null, client_name: null,
        contact_method: null, contact_value: null, revocation_token_hash: null
      });

      const concurrentSubmission = await postJson(pendingPath, {
        publicServiceId: publicService.publicServiceId,
        preferredAt: "2027-03-15T11:30:00+08:00",
        clientName: "Synthetic Concurrent Client",
        contactMethod: "phone",
        contactValue: "+1 (555) 010-3000",
        consent: true,
        consentVersion: BOOKING_CONSENT_NOTICE.version
      });
      assert.equal(concurrentSubmission.status, 201);
      const concurrentToken = (await concurrentSubmission.json() as { revocationToken: string }).revocationToken;
      const concurrentTokenHash = createHash("sha256").update(concurrentToken).digest("hex");
      const concurrentRequest = await pool.query<{ request_id: string }>(
        "SELECT request_id FROM booking_requests WHERE revocation_token_hash = $1", [concurrentTokenHash]
      );
      const concurrentRequestId = concurrentRequest.rows[0]?.request_id;
      assert.ok(concurrentRequestId !== undefined);

      const [concurrentConfirmation, concurrentRevocation] = await Promise.all([
        postJson(`${origin}/api/owner/booking-requests/${concurrentRequestId}/confirm`, {
          startAt: "2027-03-15T11:00:00+08:00"
        }, owner),
        postJson(revokePath, { revocationToken: concurrentToken })
      ]);
      assert.ok([201, 404].includes(concurrentConfirmation.status));
      assert.equal(concurrentRevocation.status, 200);
      assert.equal((await postJson(revokePath, { revocationToken: concurrentToken })).status, 404);
      const concurrentState = await pool.query<{ status: string; revocation_token_hash: string | null; client_name: string | null }>(
        "SELECT status, revocation_token_hash, client_name FROM booking_requests WHERE request_id = $1",
        [concurrentRequestId]
      );
      assert.deepEqual(concurrentState.rows[0], { status: "revoked", revocation_token_hash: null, client_name: null });
      const concurrentAppointments = (await (await fetch(appointmentPath, { headers: owner })).json() as {
        appointments: Array<Record<string, unknown>>
      }).appointments.filter((appointment) => appointment.startAt === "2027-03-15T03:00:00.000Z");
      assert.equal(concurrentAppointments.length, concurrentConfirmation.status === 201 ? 1 : 0);
      assert.ok(concurrentAppointments.every((appointment) => !Object.hasOwn(appointment, "clientName")));
    } finally {
      await closeServer(server);
    }
  } finally {
    await pool.end();
  }
});

test("confirmation rolls back appointment insertion when request transition fails", async () => {
  const { database, pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace(WORKSPACE_A, SLUG_A);
    await seedOwner(repository, OWNER_A, WORKSPACE_A, TOKEN_A);
    await repository.createService(WORKSPACE_A, {
      title: "Synthetic rollback consultation", description: "Synthetic", durationMinutes: 30, priceMinor: 1_000, currency: "USD"
    });
    const publicService = (await repository.publicServicesForSlug(SLUG_A))?.[0];
    assert.ok(publicService !== undefined);
    const { server, origin } = await startServer(repository);
    try {
      await postJson(`${origin}/api/owner/availability-windows`, {
        startsAt: "2027-03-15T10:00:00+08:00", endsAt: "2027-03-15T11:00:00+08:00"
      }, { cookie: cookie(TOKEN_A) });
      const requestId = await createRequest(origin, SLUG_A, publicService.publicServiceId, "Synthetic Rollback Client", TOKEN_A);
      await database.exec(`
        CREATE FUNCTION reject_synthetic_confirmation() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN
          IF NEW.status = 'confirmed' THEN RAISE EXCEPTION 'synthetic request transition failure'; END IF;
          RETURN NEW;
        END; $$;
        CREATE TRIGGER reject_synthetic_confirmation
        BEFORE UPDATE ON booking_requests FOR EACH ROW EXECUTE FUNCTION reject_synthetic_confirmation();
      `);
      const response = await postJson(`${origin}/api/owner/booking-requests/${requestId}/confirm`, {
        startAt: "2027-03-15T10:00:00+08:00"
      }, { cookie: cookie(TOKEN_A) });
      assert.equal(response.status, 503);
      assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM appointments")).rows[0]?.count, "0");
      assert.equal((await pool.query<{ status: string }>(
        "SELECT status FROM booking_requests WHERE request_id = $1", [requestId]
      )).rows[0]?.status, "pending");
      await database.exec(`
        DROP TRIGGER reject_synthetic_confirmation ON booking_requests;
        DROP FUNCTION reject_synthetic_confirmation();
      `);
    } finally {
      await closeServer(server);
    }
  } finally {
    await pool.end();
  }
});

test("concurrent overlapping confirmations in one workspace allow at most one appointment", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace(WORKSPACE_A, SLUG_A);
    await seedOwner(repository, OWNER_A, WORKSPACE_A, TOKEN_A);
    await repository.createService(WORKSPACE_A, {
      title: "Synthetic concurrent consultation", description: "Synthetic", durationMinutes: 45, priceMinor: 2_500, currency: "USD"
    });
    const publicService = (await repository.publicServicesForSlug(SLUG_A))?.[0];
    assert.ok(publicService !== undefined);
    const { server, origin } = await startServer(repository);
    try {
      await postJson(`${origin}/api/owner/availability-windows`, {
        startsAt: "2027-03-15T10:00:00+08:00", endsAt: "2027-03-15T12:00:00+08:00"
      }, { cookie: cookie(TOKEN_A) });
      const requestA = await createRequest(origin, SLUG_A, publicService.publicServiceId, "Synthetic Concurrent A", TOKEN_A);
      const requestB = await createRequest(origin, SLUG_A, publicService.publicServiceId, "Synthetic Concurrent B", TOKEN_A);
      const start = { startAt: "2027-03-15T10:30:00+08:00" };
      const [first, second] = await Promise.all([
        postJson(`${origin}/api/owner/booking-requests/${requestA}/confirm`, start, { cookie: cookie(TOKEN_A) }),
        postJson(`${origin}/api/owner/booking-requests/${requestB}/confirm`, start, { cookie: cookie(TOKEN_A) })
      ]);
      const statuses = [first.status, second.status];
      assert.ok(statuses.filter((status) => status === 201).length <= 1, `received statuses ${statuses.join(", ")}`);
      assert.ok(statuses.every((status) => status === 201 || status === 409));
      assert.equal((await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM appointments WHERE workspace_id = $1 AND status = 'confirmed'", [WORKSPACE_A]
      )).rows[0]?.count, "1");
    } finally {
      await closeServer(server);
    }
  } finally {
    await pool.end();
  }
});
