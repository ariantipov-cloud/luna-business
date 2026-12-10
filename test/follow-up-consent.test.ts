import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAppServer } from "../src/app.ts";
import {
  BOOKING_CONSENT_NOTICE,
  BOOKING_FOLLOW_UP_CONSENT_NOTICE,
  followUpExpiryAfterVisit
} from "../src/booking-requests.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import { runMigrations } from "../src/migrations.ts";
import type { SqlClient, SqlPool, SqlQueryResult } from "../src/postgres-repository.ts";

const WORKSPACE_A = "tenant_follow_up_a";
const WORKSPACE_B = "tenant_follow_up_b";
const SLUG_A = `ws-${"1".repeat(32)}`;
const OWNER_TOKEN_A = "F".repeat(43);
const OWNER_TOKEN_B = "G".repeat(43);
const OWNER_A = "700000401";
const OWNER_B = "700000402";
const START_SECONDS = Math.floor(Date.parse("2027-03-01T00:00:00.000Z") / 1_000);

function createPostgresHarness(): { database: PGlite; pool: SqlPool } {
  const database = new PGlite();
  const query = async <Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[]
  ): Promise<SqlQueryResult<Row>> => {
    const result = await database.query<Row>(sql, parameters === undefined ? undefined : [...parameters] as never[]);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  };
  const client: SqlClient = { query, release: () => undefined };
  const pool: SqlPool = { query, connect: async () => client, end: () => database.close() };
  return { database, pool };
}

function cookie(token: string): string {
  return `luna_session=${token}`;
}

async function requestJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

test("follow-up consent is separate, tenant scoped, revocable, and expires from the visit date", async () => {
  const { pool } = createPostgresHarness();
  let nowSeconds = START_SECONDS;
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE_A, SLUG_A), true);
    assert.equal(await repository.createWorkspace(WORKSPACE_B), true);
    assert.equal(await repository.bindOwner(OWNER_A, WORKSPACE_A), true);
    assert.equal(await repository.bindOwner(OWNER_B, WORKSPACE_B), true);
    assert.equal(await repository.issueSession(
      createHash("sha256").update(OWNER_TOKEN_A).digest("hex"), OWNER_A, WORKSPACE_A, START_SECONDS + 100_000_000
    ), true);
    assert.equal(await repository.issueSession(
      createHash("sha256").update(OWNER_TOKEN_B).digest("hex"), OWNER_B, WORKSPACE_B, START_SECONDS + 100_000_000
    ), true);
    const service = await repository.createService(WORKSPACE_A, {
      title: "Synthetic follow-up visit", description: "Test only", durationMinutes: 30,
      priceMinor: 2_500, currency: "USD"
    });
    assert.ok(service !== undefined);
    const publicService = (await repository.publicServicesForSlug(SLUG_A))?.[0];
    const publicServiceId = publicService?.publicServiceId;
    if (publicServiceId === undefined) throw new Error("Expected a public service");
    assert.ok(await repository.transaction((transaction) => transaction.createAvailabilityWindow(WORKSPACE_A, {
      startsAt: "2027-03-15T08:00:00+08:00", endsAt: "2027-03-20T13:00:00+08:00"
    })));

    const server = createAppServer({
      webhookSecret: "synthetic-only-unused",
      botUsername: "synthetic_follow_up_bot",
      repository,
      nowSeconds: () => nowSeconds,
      sessionPersistenceAvailable: true
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address !== null && typeof address !== "string");
    if (address === null || typeof address === "string") throw new Error("Expected a local listener");
    const origin = `http://127.0.0.1:${address.port}`;
    const ownerA = { cookie: cookie(OWNER_TOKEN_A) };
    const ownerB = { cookie: cookie(OWNER_TOKEN_B) };

    async function createBooking(clientName: string, followUp: boolean) {
      const response = await requestJson(`${origin}/api/public/workspaces/${SLUG_A}/booking-requests`, {
        publicServiceId,
        preferredAt: "2027-03-15T09:00:00+08:00",
        clientName,
        contactMethod: "email",
        contactValue: `${clientName.toLowerCase().replaceAll(" ", ".")}@example.test`,
        consent: true,
        consentVersion: BOOKING_CONSENT_NOTICE.version,
        ...(followUp ? {
          followUpConsent: true,
          followUpConsentVersion: BOOKING_FOLLOW_UP_CONSENT_NOTICE.version
        } : {})
      });
      assert.equal(response.status, 201);
      const created = await response.json() as { revocationToken: string };
      const listResponse = await fetch(`${origin}/api/owner/booking-requests`, { headers: ownerA });
      assert.equal(listResponse.status, 200);
      const requests = (await listResponse.json() as {
        requests: Array<{ requestId: string; clientName: string; followUpConsentStatus: string }>;
      }).requests;
      const request = requests.find((candidate) => candidate.clientName === clientName);
      assert.ok(request !== undefined);
      assert.equal(request.followUpConsentStatus, followUp ? "active" : "not_given");
      const confirmed = await requestJson(
        `${origin}/api/owner/booking-requests/${request.requestId}/confirm`,
        { startAt: clientName.includes("Expiring")
          ? "2027-03-16T10:00:00+08:00"
          : clientName.includes("Late")
            ? "2027-03-18T10:00:00+08:00"
          : clientName.includes("No Consent")
            ? "2027-03-17T10:00:00+08:00"
            : "2027-03-15T10:00:00+08:00" },
        ownerA
      );
      const confirmedData = await confirmed.json() as {
        appointment?: { appointmentId: string; endAt: string };
        error?: string;
      };
      assert.equal(confirmed.status, 201, `${clientName}: ${JSON.stringify(confirmedData)}`);
      const appointment = confirmedData.appointment;
      assert.ok(appointment !== undefined);
      return { token: created.revocationToken, requestId: request.requestId, appointment };
    }

    async function createPendingOptIn() {
      const response = await requestJson(`${origin}/api/public/workspaces/${SLUG_A}/booking-requests`, {
        publicServiceId,
        preferredAt: "2027-03-19T09:00:00+08:00",
        clientName: "Synthetic Pending Client",
        contactMethod: "email",
        contactValue: "synthetic.pending.client@example.test",
        consent: true,
        consentVersion: BOOKING_CONSENT_NOTICE.version,
        followUpConsent: true,
        followUpConsentVersion: BOOKING_FOLLOW_UP_CONSENT_NOTICE.version
      });
      assert.equal(response.status, 201);
      const { revocationToken } = await response.json() as { revocationToken: string };
      const requests = (await (await fetch(`${origin}/api/owner/booking-requests`, {
        headers: ownerA
      })).json() as { requests: Array<{ requestId: string; clientName: string }> }).requests;
      const request = requests.find(({ clientName }) => clientName === "Synthetic Pending Client");
      assert.ok(request !== undefined);
      return { token: revocationToken, requestId: request.requestId };
    }

    try {
      const noticeResponse = await fetch(`${origin}/api/public/booking-follow-up-consent`);
      assert.equal(noticeResponse.status, 200);
      const notice = await noticeResponse.json() as typeof BOOKING_FOLLOW_UP_CONSENT_NOTICE;
      assert.equal(notice.version, BOOKING_FOLLOW_UP_CONSENT_NOTICE.version);
      assert.match(notice.retention, /12 months/i);
      assert.match(notice.howToRevoke, /without cancelling/i);

      const invalidConsent = await requestJson(`${origin}/api/public/workspaces/${SLUG_A}/booking-requests`, {
        publicServiceId,
        preferredAt: "2027-03-15T09:00:00+08:00",
        clientName: "Synthetic Invalid Consent",
        contactMethod: "email",
        contactValue: "invalid@example.test",
        consent: true,
        consentVersion: BOOKING_CONSENT_NOTICE.version,
        followUpConsent: true,
        followUpConsentVersion: "old-version"
      });
      assert.equal(invalidConsent.status, 400);

      const completedOptIn = await createBooking("Synthetic Completed Client", true);
      const expiryOptIn = await createBooking("Synthetic Expiring Client", true);
      const noConsent = await createBooking("Synthetic No Consent Client", false);
      const lateComplete = await createBooking("Synthetic Late Completion Client", true);
      const pendingOptIn = await createPendingOptIn();
      assert.equal((await fetch(`${origin}/api/owner/follow-up-contacts`, { headers: ownerB })).status, 200);
      assert.deepEqual((await (await fetch(`${origin}/api/owner/follow-up-contacts`, { headers: ownerB })).json() as {
        contacts: unknown[];
      }).contacts, []);
      assert.equal((await fetch(`${origin}/api/owner/follow-up-contacts`)).status, 401);

      const tooEarly = await requestJson(
        `${origin}/api/owner/appointments/${completedOptIn.appointment.appointmentId}/complete`, {}, ownerA
      );
      assert.equal(tooEarly.status, 400, "completion does not accept a caller-supplied body");
      const earlyCompletion = await fetch(
        `${origin}/api/owner/appointments/${completedOptIn.appointment.appointmentId}/complete`,
        { method: "POST", headers: ownerA }
      );
      assert.equal(earlyCompletion.status, 409);

      nowSeconds = Math.floor(Date.parse(completedOptIn.appointment.endAt) / 1_000) + 1;
      const completedResponse = await fetch(
        `${origin}/api/owner/appointments/${completedOptIn.appointment.appointmentId}/complete`,
        { method: "POST", headers: ownerA }
      );
      assert.equal(completedResponse.status, 200);
      const contactsAfterComplete = (await (await fetch(`${origin}/api/owner/follow-up-contacts`, {
        headers: ownerA
      })).json() as { contacts: Array<{ clientName: string; contactValue: string; serviceId: string; expiresAt: string }> }).contacts;
      const retained = contactsAfterComplete.find((contact) => contact.clientName === "Synthetic Completed Client");
      assert.ok(retained !== undefined);
      assert.equal(retained.contactValue, "synthetic.completed.client@example.test");
      assert.equal(retained.serviceId, String(service.serviceId));
      assert.equal(retained.expiresAt, followUpExpiryAfterVisit(completedOptIn.appointment.endAt));
      assert.deepEqual((await (await fetch(`${origin}/api/owner/follow-up-contacts`, {
        headers: ownerB
      })).json() as { contacts: unknown[] }).contacts, [], "another workspace cannot see opted-in contacts");

      const optOut = await requestJson(`${origin}/api/public/booking-requests/follow-up-opt-out`, {
        revocationToken: completedOptIn.token
      });
      assert.equal(optOut.status, 200);
      assert.deepEqual(await optOut.json(), { optedOut: true });
      assert.equal((await requestJson(`${origin}/api/public/booking-requests/follow-up-opt-out`, {
        revocationToken: completedOptIn.token
      })).status, 404);
      const completedCalendar = (await (await fetch(`${origin}/api/owner/appointments`, {
        headers: ownerA
      })).json() as { appointments: Array<{ appointmentId: string; status: string; clientName?: string }> }).appointments;
      const optedOutAppointment = completedCalendar.find(({ appointmentId }) =>
        appointmentId === completedOptIn.appointment.appointmentId);
      assert.equal(optedOutAppointment?.status, "completed");
      assert.equal(optedOutAppointment?.clientName, undefined, "opt-out removes contact identity without cancelling the appointment");

      const pendingOptOut = await requestJson(`${origin}/api/public/booking-requests/follow-up-opt-out`, {
        revocationToken: pendingOptIn.token
      });
      assert.equal(pendingOptOut.status, 200);
      const pendingAfterOptOut = (await (await fetch(`${origin}/api/owner/booking-requests`, {
        headers: ownerA
      })).json() as { requests: Array<{ requestId: string; followUpConsentStatus: string }> }).requests
        .find(({ requestId }) => requestId === pendingOptIn.requestId);
      assert.equal(pendingAfterOptOut?.followUpConsentStatus, "revoked");
      assert.ok(pendingAfterOptOut, "stopping reminders leaves the pending booking request in place");
      const fullWithdraw = await requestJson(`${origin}/api/public/booking-requests/revoke`, {
        revocationToken: pendingOptIn.token
      });
      assert.equal(fullWithdraw.status, 200, "the private code remains available for a separate full booking withdrawal");

      nowSeconds = Math.floor(Date.parse(expiryOptIn.appointment.endAt) / 1_000) + 1;
      const expiryCompletion = await fetch(
        `${origin}/api/owner/appointments/${expiryOptIn.appointment.appointmentId}/complete`,
        { method: "POST", headers: ownerA }
      );
      assert.equal(expiryCompletion.status, 200);
      const expiry = followUpExpiryAfterVisit(expiryOptIn.appointment.endAt);
      assert.ok(expiry !== undefined);
      nowSeconds = Math.floor(Date.parse(expiry) / 1_000) + 1;
      assert.equal(await repository.expireFollowUpContactData(nowSeconds), 1);
      const expiredRow = await pool.query<{
        follow_up_consent_status: string;
        client_name: string | null;
        contact_value: string | null;
        revocation_token_hash: string | null;
      }>(
        `SELECT follow_up_consent_status, client_name, contact_value, revocation_token_hash
         FROM booking_requests WHERE request_id = $1`,
        [expiryOptIn.requestId]
      );
      assert.deepEqual(expiredRow.rows[0], {
        follow_up_consent_status: "expired", client_name: null, contact_value: null,
        revocation_token_hash: createHash("sha256").update(expiryOptIn.token).digest("hex")
      });
      assert.equal((await repository.listFollowUpContacts(WORKSPACE_A, nowSeconds)).length, 0);

      nowSeconds = Math.floor(Date.parse(noConsent.appointment.endAt) / 1_000) + 1;
      const noConsentCompleted = await fetch(
        `${origin}/api/owner/appointments/${noConsent.appointment.appointmentId}/complete`,
        { method: "POST", headers: ownerA }
      );
      assert.equal(noConsentCompleted.status, 200);
      const noConsentRow = await pool.query<{
        follow_up_consent_status: string;
        client_name: string | null;
        contact_value: string | null;
        revocation_token_hash: string | null;
      }>(
        `SELECT follow_up_consent_status, client_name, contact_value, revocation_token_hash
         FROM booking_requests WHERE request_id = $1`,
        [noConsent.requestId]
      );
      assert.deepEqual(noConsentRow.rows[0], {
        follow_up_consent_status: "not_given", client_name: null, contact_value: null,
        revocation_token_hash: createHash("sha256").update(noConsent.token).digest("hex")
      });

      const lateExpiry = followUpExpiryAfterVisit(lateComplete.appointment.endAt);
      assert.ok(lateExpiry !== undefined);
      nowSeconds = Math.floor(Date.parse(lateExpiry) / 1_000) + 1;
      const lateCompleted = await fetch(
        `${origin}/api/owner/appointments/${lateComplete.appointment.appointmentId}/complete`,
        { method: "POST", headers: ownerA }
      );
      assert.equal(lateCompleted.status, 200);
      const lateRow = await pool.query<{ follow_up_consent_status: string; client_name: string | null }>(
        `SELECT follow_up_consent_status, client_name FROM booking_requests WHERE request_id = $1`,
        [lateComplete.requestId]
      );
      assert.deepEqual(lateRow.rows[0], { follow_up_consent_status: "expired", client_name: null },
        "a visit marked complete after its 12-month period is anonymized immediately");
      await pool.query("DELETE FROM workspace_event_outbox");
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
      await assert.rejects(runMigrations(pool, "down"), /check constraint|violates check/i,
        "rollback must be blocked after consent records or completed visits exist");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  } finally {
    await pool.end();
  }
});
