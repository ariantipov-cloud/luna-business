import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createAppServer, OWNER_SESSION_LIFETIME_SECONDS } from "../src/app.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import { runMigrations } from "../src/migrations.ts";
import { PostgresTenantRepository, type SqlClient, type SqlPool, type SqlQueryResult } from "../src/postgres-repository.ts";
import { processTelegramUpdate } from "../src/updates.ts";
import {
  SYNTHETIC_CONNECTION_ID,
  buildSignedInitData,
  SYNTHETIC_BOT_TOKEN,
  SYNTHETIC_OWNER_ID,
  SYNTHETIC_TENANT_ID,
  syntheticBusinessMessageUpdate,
  syntheticConnectionUpdate
} from "../synthetic-fixtures.ts";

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

test("PostgreSQL migration tests verify owner and connection tenant constraints", async () => {
  const { pool } = createPostgresHarness();
  try {
    assert.deepEqual(await runMigrations(pool, "up"), ["0001_tenant_persistence", "0002_owner_sessions"]);
    assert.deepEqual(await runMigrations(pool, "up"), []);
    const repository = createPostgresTenantRepository(pool);

    assert.equal(await repository.createWorkspace(SYNTHETIC_TENANT_ID), true);
    assert.equal(await repository.createWorkspace("tenant_demo_002"), true);
    assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID), true);
    assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, "tenant_demo_002"), false);
    assert.equal(await repository.bindOwner("700000002", "tenant_demo_002"), true);

    assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, repository)).status, "accepted");
    const crossTenantAttempt = structuredClone(syntheticConnectionUpdate);
    crossTenantAttempt.update_id = 100_040;
    crossTenantAttempt.business_connection.user.id = 700_000_002;
    assert.deepEqual(await processTelegramUpdate(crossTenantAttempt, repository), { status: "ignored" });
    assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), SYNTHETIC_TENANT_ID);
    await assert.rejects(pool.query(
      `INSERT INTO business_connections (connection_id, telegram_user_id, workspace_id, is_enabled)
       VALUES ($1, $2, $3, TRUE)`,
      [SYNTHETIC_CONNECTION_ID, "700000002", "tenant_demo_002"]
    ), /duplicate key value violates unique constraint/);

    const expectedColumns = new Map([
      ["workspaces", ["created_at", "workspace_id"]],
      ["telegram_owner_bindings", ["created_at", "telegram_user_id", "workspace_id"]],
      ["business_connections", ["connection_id", "is_enabled", "telegram_user_id", "updated_at", "workspace_id"]],
      ["processed_updates", ["connection_id", "event_type", "processed_at", "update_id"]],
      ["owner_sessions", ["created_at", "expires_at", "revoked_at", "telegram_user_id", "token_hash", "workspace_id"]]
    ]);
    for (const [tableName, expected] of expectedColumns) {
      const columns = await pool.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY column_name",
        [tableName]
      );
      assert.deepEqual(columns.rows.map((row) => row.column_name), expected);
    }
  } finally {
    await pool.end();
  }
});

test("processed updates survive repository recreation and disabled connections stop routing", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const firstRepository = createPostgresTenantRepository(pool);
    await firstRepository.createWorkspace(SYNTHETIC_TENANT_ID);
    await firstRepository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
    assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, firstRepository)).status, "accepted");

    const restartedRepository = new PostgresTenantRepository(pool, pool);
    assert.deepEqual(await processTelegramUpdate(syntheticConnectionUpdate, restartedRepository), {
      status: "duplicate",
      updateId: syntheticConnectionUpdate.update_id
    });
    assert.equal((await processTelegramUpdate(syntheticBusinessMessageUpdate, restartedRepository)).status, "accepted");

    const disabled = {
      update_id: 100_041,
      business_connection: { ...syntheticConnectionUpdate.business_connection, is_enabled: false }
    };
    assert.equal((await processTelegramUpdate(disabled, restartedRepository)).status, "accepted");
    assert.equal(await restartedRepository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);
    assert.equal((await processTelegramUpdate({ ...syntheticBusinessMessageUpdate, update_id: 100_042 }, restartedRepository)).status, "ignored");
  } finally {
    await pool.end();
  }
});

test("storage errors roll back both the update claim and connection mutation", async () => {
  const { database, pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    await repository.createWorkspace(SYNTHETIC_TENANT_ID);
    await repository.bindOwner(SYNTHETIC_OWNER_ID, SYNTHETIC_TENANT_ID);
    await database.exec(`
      CREATE FUNCTION reject_synthetic_connection_write() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic storage failure'; END; $$;
      CREATE TRIGGER reject_synthetic_connection_write
      BEFORE INSERT OR UPDATE ON business_connections
      FOR EACH ROW EXECUTE FUNCTION reject_synthetic_connection_write();
    `);

    await assert.rejects(processTelegramUpdate(syntheticConnectionUpdate, repository), /synthetic storage failure/);
    assert.equal(await repository.tenantForEnabledConnection(SYNTHETIC_CONNECTION_ID), undefined);

    await database.exec(`
      DROP TRIGGER reject_synthetic_connection_write ON business_connections;
      DROP FUNCTION reject_synthetic_connection_write();
    `);
    assert.equal((await processTelegramUpdate(syntheticConnectionUpdate, repository)).status, "accepted");
  } finally {
    await pool.end();
  }
});

test("migration rollback removes only the latest migration and supports reapply", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    assert.deepEqual(await runMigrations(pool, "down"), ["0002_owner_sessions"]);
    const tables = await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.workspaces') AS table_name"
    );
    assert.notEqual(tables.rows[0]?.table_name, null);
    assert.deepEqual(await runMigrations(pool, "up"), ["0002_owner_sessions"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0002_owner_sessions"]);
    assert.deepEqual(await runMigrations(pool, "down"), ["0001_tenant_persistence"]);
    assert.equal((await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.workspaces') AS table_name"
    )).rows[0]?.table_name, null);
    assert.deepEqual(await runMigrations(pool, "up"), ["0001_tenant_persistence", "0002_owner_sessions"]);
  } finally {
    await pool.end();
  }
});

test("Mini App login bootstraps isolated owner sessions with hashed tokens and revocation", async () => {
  const { database, pool } = createPostgresHarness();
  const now = { seconds: 1_800_000_000 };
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    const server = createAppServer({
      webhookSecret: "synthetic-webhook-secret-only",
      botToken: SYNTHETIC_BOT_TOKEN,
      botUsername: "example_business_bot",
      repository,
      nowSeconds: () => now.seconds,
      secureCookies: true,
      sessionPersistenceAvailable: true
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.notEqual(address, null);
    if (address === null || typeof address === "string") throw new Error("Expected a TCP listener");
    const origin = `http://127.0.0.1:${address.port}`;
    const login = async (initData: string, extra: Record<string, unknown> = {}) => fetch(`${origin}/api/mini-app/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData, ...extra })
    });
    const cookieFrom = (response: Response): { header: string; token: string } => {
      const header = response.headers.get("set-cookie");
      assert.notEqual(header, null);
      const match = /^luna_session=([A-Za-z0-9_-]{43});/.exec(header ?? "");
      assert.notEqual(match, null);
      return { header: header ?? "", token: match?.[1] ?? "" };
    };
    const sessionRequest = (cookie: string) => fetch(`${origin}/api/mini-app/session`, {
      headers: { cookie }
    });

    try {
      await database.exec(`
        CREATE FUNCTION reject_synthetic_owner_session() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic session storage failure'; END; $$;
        CREATE TRIGGER reject_synthetic_owner_session
        BEFORE INSERT ON owner_sessions
        FOR EACH ROW EXECUTE FUNCTION reject_synthetic_owner_session();
      `);
      assert.equal((await login(buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds, 700000003))).status, 503);
      assert.equal(await repository.workspaceForOwner("700000003"), undefined);
      assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM workspaces")).rows[0]?.count, "0");
      await database.exec(`
        DROP TRIGGER reject_synthetic_owner_session ON owner_sessions;
        DROP FUNCTION reject_synthetic_owner_session();
      `);

      const signed = buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds);
      const unsigned = signed.replace(/&hash=[^&]+/, "");
      const tampered = `${signed}&extra=changed`;
      const stale = buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds - 301);
      for (const invalid of [unsigned, tampered, stale]) {
        assert.equal((await login(invalid)).status, 401);
      }
      assert.equal((await pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM workspaces")).rows[0]?.count, "0");

      const firstLogin = await login(signed);
      assert.equal(firstLogin.status, 200);
      const firstLoginBody = await firstLogin.json();
      assert.deepEqual(firstLoginBody, { ok: true });
      const firstCookie = cookieFrom(firstLogin);
      assert.match(firstCookie.header, /; Path=\//);
      assert.match(firstCookie.header, /; HttpOnly/);
      assert.match(firstCookie.header, /; SameSite=Strict/);
      assert.match(firstCookie.header, /; Secure/);
      assert.match(firstCookie.header, new RegExp(`; Max-Age=${OWNER_SESSION_LIFETIME_SECONDS}(?:;|$)`));
      assert.doesNotMatch(firstCookie.header, /; Domain=/i);
      const workspaceA = await repository.workspaceForOwner(SYNTHETIC_OWNER_ID);
      assert.ok(workspaceA !== undefined);
      assert.match(workspaceA, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(JSON.stringify(firstLoginBody).includes(workspaceA), false);
      assert.equal(JSON.stringify(firstLoginBody).includes(firstCookie.token), false);
      const firstSession = await sessionRequest(`luna_session=${firstCookie.token}`);
      assert.equal(firstSession.status, 200);
      assert.deepEqual(await firstSession.json(), { authenticated: true });

      const storedFirst = await pool.query<{ token_hash: string; workspace_id: string }>(
        "SELECT token_hash, workspace_id FROM owner_sessions"
      );
      assert.equal(storedFirst.rows.length, 1);
      assert.equal(storedFirst.rows[0]?.token_hash, createHash("sha256").update(firstCookie.token).digest("hex"));
      assert.equal(storedFirst.rows[0]?.workspace_id, workspaceA);
      assert.equal(storedFirst.rows[0]?.token_hash.includes(firstCookie.token), false);

      const repeatLogin = await login(signed);
      assert.equal(repeatLogin.status, 200);
      const repeatCookie = cookieFrom(repeatLogin);
      assert.notEqual(repeatCookie.token, firstCookie.token);
      assert.equal(await repository.workspaceForOwner(SYNTHETIC_OWNER_ID), workspaceA);
      assert.equal((await pool.query("SELECT token_hash FROM owner_sessions")).rows.length, 2);

      const logout = await fetch(`${origin}/api/mini-app/logout`, {
        method: "POST",
        headers: { cookie: `luna_session=${firstCookie.token}` }
      });
      assert.equal(logout.status, 200);
      assert.match(logout.headers.get("set-cookie") ?? "", /luna_session=; Path=\/; HttpOnly; SameSite=Strict; Max-Age=0; Secure/);
      assert.equal((await sessionRequest(`luna_session=${firstCookie.token}`)).status, 401);
      assert.equal((await sessionRequest(`luna_session=${repeatCookie.token}`)).status, 200);
      const revoked = await pool.query<{ revoked_at: Date | null }>(
        "SELECT revoked_at FROM owner_sessions WHERE token_hash = $1",
        [createHash("sha256").update(firstCookie.token).digest("hex")]
      );
      assert.ok(revoked.rows[0]?.revoked_at instanceof Date);

      const ownerBId = "700000002";
      const ownerBData = buildSignedInitData(SYNTHETIC_BOT_TOKEN, now.seconds, Number(ownerBId));
      const ownerBLogin = await login(ownerBData, { workspaceId: workspaceA, tenantId: workspaceA });
      assert.equal(ownerBLogin.status, 200);
      const ownerBWorkspace = await repository.workspaceForOwner(ownerBId);
      assert.ok(ownerBWorkspace !== undefined);
      assert.notEqual(ownerBWorkspace, workspaceA);
      assert.equal(await repository.bindOwner(SYNTHETIC_OWNER_ID, ownerBWorkspace), false);

      now.seconds += OWNER_SESSION_LIFETIME_SECONDS;
      assert.equal((await sessionRequest(`luna_session=${repeatCookie.token}`)).status, 401);
      const ownerBCookie = cookieFrom(ownerBLogin);
      assert.equal((await sessionRequest(`luna_session=${ownerBCookie.token}`)).status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  } finally {
    await pool.end();
  }
});
