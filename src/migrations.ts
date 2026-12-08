import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SqlClient, SqlPool } from "./postgres-repository.ts";

const MIGRATION_DIRECTORY = fileURLToPath(new URL("../migrations/", import.meta.url));
const MIGRATION_LOCK_ID = 1_903_220_014;

interface MigrationFile {
  version: string;
  up: string;
  down: string;
}

async function migrationFiles(): Promise<MigrationFile[]> {
  const names = await readdir(MIGRATION_DIRECTORY);
  const versions = new Set(names.flatMap((name) => {
    const match = /^(\d{4}_[a-z0-9_]+)\.(up|down)\.sql$/.exec(name);
    return match === null ? [] : [match[1]!];
  }));
  return [...versions].sort().map((version) => {
    const up = join(MIGRATION_DIRECTORY, `${version}.up.sql`);
    const down = join(MIGRATION_DIRECTORY, `${version}.down.sql`);
    if (!names.includes(`${version}.up.sql`) || !names.includes(`${version}.down.sql`)) {
      throw new Error(`Migration ${version} must provide both up and down SQL`);
    }
    return { version, up, down };
  });
}

async function executeSqlFile(client: SqlClient, path: string): Promise<void> {
  const contents = await readFile(path, "utf8");
  for (const statement of contents.split(";").map((part) => part.trim()).filter(Boolean)) {
    await client.query(statement);
  }
}

async function withMigrationLock<T>(pool: SqlPool, operation: (client: SqlClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK_ID]);
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the migration failure.
    }
    throw error;
  } finally {
    client.release();
  }
}

/** Apply pending migrations, or roll back exactly the most recent migration. */
export async function runMigrations(pool: SqlPool, direction: "up" | "down"): Promise<string[]> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const files = await migrationFiles();

  if (direction === "up") {
    const appliedVersions: string[] = [];
    for (const migration of files) {
      const applied = await withMigrationLock(pool, async (client) => {
        const current = await client.query<{ version: string }>(
          "SELECT version FROM schema_migrations WHERE version = $1",
          [migration.version]
        );
        if (current.rows.length > 0) return false;
        await executeSqlFile(client, migration.up);
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [migration.version]);
        return true;
      });
      if (applied) appliedVersions.push(migration.version);
    }
    return appliedVersions;
  }

  return withMigrationLock(pool, async (client) => {
    const current = await client.query<{ version: string }>(
      "SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1"
    );
    const version = current.rows[0]?.version;
    if (version === undefined) return [];
    const migration = files.find((candidate) => candidate.version === version);
    if (migration === undefined) throw new Error(`No rollback SQL exists for migration ${version}`);
    await executeSqlFile(client, migration.down);
    await client.query("DELETE FROM schema_migrations WHERE version = $1", [version]);
    return [version];
  });
}
