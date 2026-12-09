import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAppServer } from "../src/app.ts";
import { BOOKING_CONSENT_NOTICE } from "../src/booking-requests.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import { runMigrations } from "../src/migrations.ts";
import {
  PostgresTenantRepository,
  type SqlClient,
  type SqlPool,
  type SqlQueryResult
} from "../src/postgres-repository.ts";
import type { TenantRepositorySession } from "../src/repository.ts";

const OWNER_A = "700000101";
const OWNER_B = "700000102";
const WORKSPACE_A = "tenant_booking_a";
const WORKSPACE_B = "tenant_booking_b";
const SLUG_A = `ws-${"a".repeat(32)}`;
const SLUG_B = `ws-${"b".repeat(32)}`;
const TOKEN_A = "A".repeat(43);
const TOKEN_B = "B".repeat(43);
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
  const client: SqlClient = { query, release: () => undefined };
  const pool: SqlPool = { query, connect: async () => client, end: () => database.close() };
  return { database, pool };
}

function cookie(token: string): string {
  return `luna_session=${token}`;
}

function syntheticRequest(publicServiceId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    publicServiceId,
    preferredAt: "2027-03-15T10:30:00+08:00",
    clientName: "Synthetic Client",
    contactMethod: "email",
    contactValue: "synthetic.client@example.test",
    consent: true,
    consentVersion: BOOKING_CONSENT_NOTICE.version,
    ...extra
  };
}

async function requestJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

test("booking requests require current consent, use opaque services, isolate owners and anonymize on revocation", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE_A, SLUG_A), true);
    assert.equal(await repository.createWorkspace(WORKSPACE_B, SLUG_B), true);
    assert.equal(await repository.bindOwner(OWNER_A, WORKSPACE_A), true);
    assert.equal(await repository.bindOwner(OWNER_B, WORKSPACE_B), true);
    assert.equal(await repository.issueSession(createHash("sha256").update(TOKEN_A).digest("hex"), OWNER_A, WORKSPACE_A, NOW_SECONDS + 86_400), true);
    assert.equal(await repository.issueSession(createHash("sha256").update(TOKEN_B).digest("hex"), OWNER_B, WORKSPACE_B, NOW_SECONDS + 86_400), true);
    assert.ok(await repository.createService(WORKSPACE_A, {
      title: "Synthetic consultation A", description: "Synthetic service", durationMinutes: 45, priceMinor: 4_500, currency: "USD"
    }));
    assert.ok(await repository.createService(WORKSPACE_B, {
      title: "Synthetic consultation B", description: "Synthetic service", durationMinutes: 60, priceMinor: 6_000, currency: "USD"
    }));
    const publicServicesA = await repository.publicServicesForSlug(SLUG_A);
    const publicServicesB = await repository.publicServicesForSlug(SLUG_B);
    const serviceA = publicServicesA?.[0];
    const serviceB = publicServicesB?.[0];
    assert.ok(serviceA !== undefined && serviceB !== undefined);
    assert.match(serviceA.publicServiceId, /^ps-[a-f0-9]{32}$/);
    assert.match(serviceB.publicServiceId, /^ps-[a-f0-9]{32}$/);

    const server = createAppServer({
      webhookSecret: "synthetic-only-unused",
      botUsername: "synthetic_booking_bot",
      repository,
      nowSeconds: () => NOW_SECONDS,
      sessionPersistenceAvailable: true
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address !== null && typeof address !== "string");
    if (address === null || typeof address === "string") throw new Error("Expected a local listener");
    const origin = `http://127.0.0.1:${address.port}`;
    const publicPathA = `${origin}/api/public/workspaces/${SLUG_A}/booking-requests`;
    const publicPathB = `${origin}/api/public/workspaces/${SLUG_B}/booking-requests`;
    const ownerAHeaders = { cookie: cookie(TOKEN_A) };
    const ownerBHeaders = { cookie: cookie(TOKEN_B) };

    try {
      const noticeResponse = await fetch(`${origin}/api/public/booking-consent`);
      assert.equal(noticeResponse.status, 200);
      const notice = await noticeResponse.json() as typeof BOOKING_CONSENT_NOTICE;
      assert.equal(notice.version, BOOKING_CONSENT_NOTICE.version);
      assert.match(notice.purpose, /booking request/i);
      assert.match(notice.howToRevoke, /one-time revocation token/i);

      const withoutConsent = await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId, {
        consent: false,
        clientName: "Synthetic Unconsented Client",
        contactValue: "unconsented@example.test"
      }));
      assert.equal(withoutConsent.status, 400);
      assert.deepEqual(await withoutConsent.json(), { error: "consent_required" });
      const staleConsent = await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId, {
        consentVersion: "booking-request-old"
      }));
      assert.equal(staleConsent.status, 400);
      assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM booking_requests")).rows[0]?.count, "0");

      assert.equal((await requestJson(publicPathA, syntheticRequest("1"))).status, 400);
      assert.equal((await requestJson(publicPathA, syntheticRequest(`ps-${"f".repeat(32)}`))).status, 404);
      assert.equal((await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId, {
        preferredAt: "2027-02-30T10:30:00+08:00"
      }))).status, 400);
      assert.equal((await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId, {
        preferredAt: "2026-12-01T10:30:00+08:00"
      }))).status, 400, "past preferred dates must not create booking requests");
      assert.equal((await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId, {
        contactMethod: "email",
        contactValue: "not-an-email"
      }))).status, 400);
      assert.equal((await requestJson(publicPathA, syntheticRequest(serviceB.publicServiceId))).status, 404);
      assert.equal((await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId, { workspaceId: WORKSPACE_B }))).status, 400);

      const createdAResponse = await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId));
      assert.equal(createdAResponse.status, 201);
      const createdA = await createdAResponse.json() as { status: string; revocationToken: string };
      assert.equal(createdA.status, "pending");
      assert.deepEqual(Object.keys(createdA).sort(), ["revocationToken", "status"]);
      assert.match(createdA.revocationToken, /^[A-Za-z0-9_-]{43}$/);
      const tokenHashA = createHash("sha256").update(createdA.revocationToken).digest("hex");
      assert.notEqual(tokenHashA, createdA.revocationToken);
      const storedA = await pool.query<{
        request_id: string;
        revocation_token_hash: string;
        client_name: string;
        contact_method: string;
        contact_value: string;
        service_id: string;
        preferred_at: string;
        preferred_offset_minutes: number;
        status: string;
      }>(
        `SELECT request_id, revocation_token_hash, client_name, contact_method, contact_value,
                service_id::text AS service_id, preferred_at::text AS preferred_at,
                preferred_offset_minutes, status
         FROM booking_requests WHERE revocation_token_hash = $1`,
        [tokenHashA]
      );
      assert.equal(storedA.rows.length, 1);
      assert.equal(storedA.rows[0]?.revocation_token_hash, tokenHashA);
      assert.equal(storedA.rows[0]?.client_name, "Synthetic Client");
      assert.equal(storedA.rows[0]?.contact_value, "synthetic.client@example.test");
      assert.equal(storedA.rows[0]?.preferred_offset_minutes, 480);
      assert.equal(storedA.rows[0]?.status, "pending");

      const createdASecondResponse = await requestJson(publicPathA, syntheticRequest(serviceA.publicServiceId, {
        clientName: "Synthetic Removable Client",
        contactMethod: "phone",
        contactValue: "+1 (555) 010-2000"
      }));
      assert.equal(createdASecondResponse.status, 201);
      const createdASecond = await createdASecondResponse.json() as { revocationToken: string };
      const createdBResponse = await requestJson(publicPathB, syntheticRequest(serviceB.publicServiceId, {
        clientName: "Synthetic Tenant B Client",
        contactValue: "tenant-b@example.test"
      }));
      assert.equal(createdBResponse.status, 201);

      const listA = await fetch(`${origin}/api/owner/booking-requests`, { headers: ownerAHeaders });
      const listB = await fetch(`${origin}/api/owner/booking-requests`, { headers: ownerBHeaders });
      assert.equal(listA.status, 200);
      assert.equal(listB.status, 200);
      const requestsA = (await listA.json() as { requests: Array<{ requestId: string; clientName: string; status: string }> }).requests;
      const requestsB = (await listB.json() as { requests: Array<{ requestId: string; clientName: string }> }).requests;
      assert.equal(requestsA.length, 2);
      const firstARequest = requestsA.find((request) => request.clientName === "Synthetic Client");
      const removableARequest = requestsA.find((request) => request.clientName === "Synthetic Removable Client");
      assert.ok(firstARequest !== undefined && removableARequest !== undefined);
      assert.equal(firstARequest.status, "pending");
      assert.equal(JSON.stringify(requestsA).includes(createdA.revocationToken), false);
      assert.deepEqual(requestsB.map((request) => request.clientName), ["Synthetic Tenant B Client"]);
      assert.equal((await fetch(`${origin}/api/owner/booking-requests?workspaceId=${WORKSPACE_B}`, { headers: ownerAHeaders })).status, 400);
      assert.equal((await fetch(`${origin}/api/owner/booking-requests`, { headers: {} })).status, 401);

      const tenantBRequestId = requestsB[0]?.requestId;
      const ownerACannotRemoveB = await fetch(`${origin}/api/owner/booking-requests/${tenantBRequestId}`, {
        method: "DELETE",
        headers: ownerAHeaders
      });
      assert.equal(ownerACannotRemoveB.status, 404);
      assert.equal((await fetch(`${origin}/api/owner/booking-requests/${removableARequest.requestId}?tenant_id=${WORKSPACE_B}`, {
        method: "DELETE",
        headers: ownerAHeaders
      })).status, 400);
      assert.equal((await fetch(`${origin}/api/owner/booking-requests/${removableARequest.requestId}`, {
        method: "DELETE",
        headers: { ...ownerAHeaders, "content-type": "application/json" },
        body: JSON.stringify({ tenantId: WORKSPACE_B })
      })).status, 400);

      const revokeResponse = await requestJson(`${origin}/api/public/booking-requests/revoke`, {
        revocationToken: createdA.revocationToken
      });
      assert.equal(revokeResponse.status, 200);
      assert.deepEqual(await revokeResponse.json(), { revoked: true });
      assert.equal((await requestJson(`${origin}/api/public/booking-requests/revoke`, {
        revocationToken: createdA.revocationToken
      })).status, 404);
      const anonymized = await pool.query<{
        request_id: string;
        workspace_id: string;
        service_id: string | null;
        preferred_at: string | null;
        preferred_offset_minutes: number | null;
        client_name: string | null;
        contact_method: string | null;
        contact_value: string | null;
        consent_version: string;
        consented_at: string;
        revoked_at: string;
        status: string;
        revocation_token_hash: string | null;
        created_at: string;
      }>(
        `SELECT request_id, workspace_id, service_id::text AS service_id, preferred_at::text AS preferred_at,
                preferred_offset_minutes, client_name, contact_method, contact_value, consent_version,
                consented_at::text AS consented_at, revoked_at::text AS revoked_at, status,
                revocation_token_hash, created_at::text AS created_at
         FROM booking_requests WHERE request_id = $1`,
        [storedA.rows[0]?.request_id]
      );
      assert.equal(anonymized.rows.length, 1);
      const revoked = anonymized.rows[0];
      assert.ok(revoked !== undefined);
      assert.equal(revoked.workspace_id, WORKSPACE_A);
      assert.equal(revoked.service_id, null);
      assert.equal(revoked.preferred_at, null);
      assert.equal(revoked.preferred_offset_minutes, null);
      assert.equal(revoked.client_name, null);
      assert.equal(revoked.contact_method, null);
      assert.equal(revoked.contact_value, null);
      assert.equal(revoked.revocation_token_hash, null);
      assert.equal(revoked.consent_version, BOOKING_CONSENT_NOTICE.version);
      assert.equal(revoked.status, "revoked");
      assert.ok(revoked.consented_at.length > 0 && revoked.created_at.length > 0 && revoked.revoked_at.length > 0);
      assert.deepEqual((await (await fetch(`${origin}/api/owner/booking-requests`, { headers: ownerAHeaders })).json() as {
        requests: Array<{ clientName: string }>
      }).requests.map(({ clientName }) => clientName), ["Synthetic Removable Client"]);

      const removedA = await fetch(`${origin}/api/owner/booking-requests/${removableARequest.requestId}`, {
        method: "DELETE",
        headers: ownerAHeaders
      });
      assert.equal(removedA.status, 200);
      assert.deepEqual(await removedA.json(), { removed: true });
      assert.equal((await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM booking_requests WHERE request_id = $1",
        [removableARequest.requestId]
      )).rows[0]?.count, "0");
      assert.equal((await fetch(`${origin}/api/owner/booking-requests`, { headers: ownerBHeaders })).status, 200);
      assert.equal((await repository.listPendingBookingRequests(WORKSPACE_B))[0]?.clientName, "Synthetic Tenant B Client");
      assert.equal(createdASecond.revocationToken.length, 43);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  } finally {
    await pool.end();
  }
});

test("booking request transaction rolls storage back after a post-insert failure", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE_A, SLUG_A), true);
    assert.ok(await repository.createService(WORKSPACE_A, {
      title: "Synthetic rollback service", description: "", durationMinutes: 30, priceMinor: 2_500, currency: "USD"
    }));
    const publicService = (await repository.publicServicesForSlug(SLUG_A))?.[0];
    assert.ok(publicService !== undefined);

    class FailAfterBookingWriteRepository extends PostgresTenantRepository {
      override async transaction<T>(operation: (session: TenantRepositorySession) => Promise<T>): Promise<T> {
        return super.transaction(async (session) => {
          await operation(session);
          throw new Error("synthetic post-insert transaction failure");
        });
      }
    }

    const failingRepository = new FailAfterBookingWriteRepository(pool, pool);
    const server = createAppServer({
      webhookSecret: "synthetic-only-unused",
      botUsername: "synthetic_booking_bot",
      repository: failingRepository,
      nowSeconds: () => NOW_SECONDS,
      sessionPersistenceAvailable: true
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address !== null && typeof address !== "string");
    if (address === null || typeof address === "string") throw new Error("Expected a local listener");
    try {
      const response = await requestJson(
        `http://127.0.0.1:${address.port}/api/public/workspaces/${SLUG_A}/booking-requests`,
        syntheticRequest(publicService.publicServiceId, {
          clientName: "Synthetic Rollback Client",
          contactValue: "rollback@example.test"
        })
      );
      assert.equal(response.status, 503);
      assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM booking_requests")).rows[0]?.count, "0");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  } finally {
    await pool.end();
  }
});
