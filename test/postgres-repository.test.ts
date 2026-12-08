import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresTenantRepository } from "../src/database.ts";
import { runMigrations } from "../src/migrations.ts";
import { PostgresTenantRepository, type SqlClient, type SqlPool, type SqlQueryResult } from "../src/postgres-repository.ts";
import { processTelegramUpdate } from "../src/updates.ts";
import {
  SYNTHETIC_CONNECTION_ID,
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
    assert.deepEqual(await runMigrations(pool, "up"), ["0001_tenant_persistence"]);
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
      ["processed_updates", ["connection_id", "event_type", "processed_at", "update_id"]]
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
    assert.deepEqual(await runMigrations(pool, "down"), ["0001_tenant_persistence"]);
    const tables = await pool.query<{ table_name: string | null }>(
      "SELECT to_regclass('public.workspaces') AS table_name"
    );
    assert.equal(tables.rows[0]?.table_name, null);
    assert.deepEqual(await runMigrations(pool, "up"), ["0001_tenant_persistence"]);
  } finally {
    await pool.end();
  }
});
