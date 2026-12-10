import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, rmdir, stat, unlink } from "node:fs/promises";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Pool, type PoolConfig } from "pg";
import { runMigrations } from "../src/migrations.ts";
import type { SqlPool, SqlQueryable } from "../src/postgres-repository.ts";

export interface TemporaryDatabaseNames {
  source: string;
  restore: string;
}

const DATABASE_NAME_PATTERN = /^luna_backup_(?:source|restore)_[a-f0-9]{16}$/;

function normalizedHost(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

function isLoopbackAddress(address: string | null | undefined): boolean {
  if (address === null || address === undefined) return false;
  const host = normalizedHost(address.toLowerCase());
  if (!isIP(host)) return false;
  if (host === "::1") return true;
  return host.startsWith("127.");
}

/** Accept only an explicit IPv4/IPv6 loopback URL to the local postgres admin database. */
export function parseDrillAdminUrl(value: string | undefined): PoolConfig {
  if (value === undefined || value.trim().length === 0) throw new Error("Invalid drill configuration.");

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid drill configuration.");
  }

  const host = normalizedHost(url.hostname.toLowerCase());
  const port = Number(url.port);
  let user: string;
  let password: string;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    throw new Error("Invalid drill configuration.");
  }

  if (
    (url.protocol !== "postgres:" && url.protocol !== "postgresql:") ||
    url.search.length > 0 ||
    url.hash.length > 0 ||
    !isLoopbackAddress(host) ||
    !Number.isInteger(port) || port < 1 || port > 65_535 ||
    decodeURIComponentSafe(url.pathname) !== "/postgres" ||
    user.length === 0 || user.length > 63 ||
    password.includes("\0") || user.includes("\0")
  ) {
    throw new Error("Invalid drill configuration.");
  }

  return {
    host,
    port,
    user,
    password,
    database: "postgres",
    ssl: false,
    max: 2,
    application_name: "luna-synthetic-backup-restore-drill"
  };
}

function decodeURIComponentSafe(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function makeTemporaryDatabaseNames(token: string): TemporaryDatabaseNames {
  if (!/^[a-f0-9]{16}$/.test(token)) throw new Error("Invalid temporary database name.");
  return {
    source: `luna_backup_source_${token}`,
    restore: `luna_backup_restore_${token}`
  };
}

function validateDatabaseNames(names: TemporaryDatabaseNames): void {
  if (
    !DATABASE_NAME_PATTERN.test(names.source) ||
    !DATABASE_NAME_PATTERN.test(names.restore) ||
    names.source === names.restore
  ) {
    throw new Error("Invalid temporary database name.");
  }
}

export function assertTemporaryDatabaseNamesAvailable(
  names: TemporaryDatabaseNames,
  existingNames: Iterable<string>
): void {
  validateDatabaseNames(names);
  const existing = new Set(existingNames);
  if (existing.has(names.source) || existing.has(names.restore)) {
    throw new Error("Temporary database already exists.");
  }
}

function quotedDatabaseName(name: string): string {
  if (!DATABASE_NAME_PATTERN.test(name)) throw new Error("Invalid temporary database name.");
  return `"${name}"`;
}

/** Drop only drill databases whose successful creation this run recorded. */
export async function dropCreatedDatabases(
  admin: SqlQueryable,
  names: TemporaryDatabaseNames,
  createdNames: ReadonlySet<string>
): Promise<void> {
  validateDatabaseNames(names);
  const allowed = new Set([names.source, names.restore]);
  if ([...createdNames].some((name) => !allowed.has(name))) {
    throw new Error("Refusing to clean up an unowned database.");
  }

  let failed = false;
  for (const name of [names.restore, names.source]) {
    if (!createdNames.has(name)) continue;
    try {
      await admin.query(`DROP DATABASE ${quotedDatabaseName(name)}`);
    } catch {
      failed = true;
    }
  }
  if (failed) throw new Error("Temporary database cleanup failed.");
}

/** Remove exactly backup.dump and remove its directory only when it is empty. */
export async function cleanupBackupArtifacts(backupPath: string, directoryPath: string): Promise<void> {
  const directory = resolve(directoryPath);
  const backup = resolve(backupPath);
  if (dirname(backup) !== directory || basename(backup) !== "backup.dump") {
    throw new Error("Refusing to clean up an unexpected backup path.");
  }

  try {
    await unlink(backup);
  } catch (error) {
    if (!isFileNotFound(error)) throw new Error("Backup artifact cleanup failed.");
  }
  try {
    await rmdir(directory);
  } catch (error) {
    if (!isDirectoryNotEmpty(error) && !isFileNotFound(error)) {
      throw new Error("Backup directory cleanup failed.");
    }
  }
}

function isFileNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function isDirectoryNotEmpty(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error.code === "ENOTEMPTY" || error.code === "EEXIST");
}

interface SyntheticClientRow {
  client_id: string;
  workspace_id: string;
  name: string;
  source: string;
  source_detail: string;
  contact_label: string;
  contact_value: string;
  profile_url: string;
  created_at: Date;
}

const SYNTHETIC_WORKSPACES = [
  { workspace_id: "mission075_workspace_alpha", public_slug: `ws-${"1".repeat(32)}` },
  { workspace_id: "mission075_workspace_beta", public_slug: `ws-${"2".repeat(32)}` }
] as const;

const SYNTHETIC_CLIENTS: SyntheticClientRow[] = [
  {
    client_id: `cl-${"0".repeat(31)}1`,
    workspace_id: SYNTHETIC_WORKSPACES[0].workspace_id,
    name: "Synthetic Client Alpha",
    source: "manual",
    source_detail: "synthetic_ci",
    contact_label: "email",
    contact_value: "alpha@example.invalid",
    profile_url: "https://example.invalid/mission-075/alpha",
    created_at: new Date("2026-12-10T00:00:00.000Z")
  },
  {
    client_id: `cl-${"0".repeat(31)}2`,
    workspace_id: SYNTHETIC_WORKSPACES[1].workspace_id,
    name: "Synthetic Client Beta",
    source: "manual",
    source_detail: "synthetic_ci",
    contact_label: "email",
    contact_value: "beta@example.invalid",
    profile_url: "https://example.invalid/mission-075/beta",
    created_at: new Date("2026-12-10T00:00:00.000Z")
  }
];

interface SchemaSnapshot {
  migrations: string[];
  constraints: Array<{ name: string; type: string; validated: boolean; definition: string }>;
  indexes: Array<{ name: string; definition: string }>;
}

async function schemaSnapshot(pool: Pool): Promise<SchemaSnapshot> {
  const [migrations, constraints, indexes] = await Promise.all([
    pool.query<{ version: string }>("SELECT version FROM schema_migrations ORDER BY version"),
    pool.query<{ name: string; type: string; validated: boolean; definition: string }>(`
      SELECT conname AS name, contype AS type, convalidated AS validated,
        pg_get_constraintdef(oid, true) AS definition
      FROM pg_constraint
      WHERE conrelid = 'public.client_records'::regclass
      ORDER BY conname
    `),
    pool.query<{ name: string; definition: string }>(`
      SELECT indexname AS name, indexdef AS definition
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'client_records'
      ORDER BY indexname
    `)
  ]);

  if (!constraints.rows.some((row) => row.type === "f") ||
      !constraints.rows.some((row) => row.type === "c") ||
      !indexes.rows.some((row) => row.name === "client_records_workspace_recent_idx")) {
    throw new Error("Expected client schema constraints or indexes are missing.");
  }

  return {
    migrations: migrations.rows.map((row) => row.version),
    constraints: constraints.rows,
    indexes: indexes.rows
  };
}

async function syntheticDataSnapshot(pool: Pool): Promise<{
  workspaces: Array<{ workspace_id: string; public_slug: string }>;
  clients: Array<Omit<SyntheticClientRow, "created_at"> & { created_at: string }>;
}> {
  const [workspaces, clients] = await Promise.all([
    pool.query<{ workspace_id: string; public_slug: string }>(
      "SELECT workspace_id, public_slug FROM workspaces ORDER BY workspace_id"
    ),
    pool.query<Omit<SyntheticClientRow, "created_at"> & { created_at: Date }>(`
      SELECT client_id, workspace_id, name, source, source_detail, contact_label,
        contact_value, profile_url, created_at
      FROM client_records ORDER BY client_id
    `)
  ]);

  return {
    workspaces: workspaces.rows,
    clients: clients.rows.map((row) => ({ ...row, created_at: row.created_at.toISOString() }))
  };
}

function expectedSyntheticData(): Awaited<ReturnType<typeof syntheticDataSnapshot>> {
  return {
    workspaces: [...SYNTHETIC_WORKSPACES].sort((left, right) =>
      left.workspace_id.localeCompare(right.workspace_id)),
    clients: SYNTHETIC_CLIENTS.map(({ created_at, ...row }) => ({
      ...row,
      created_at: created_at.toISOString()
    })).sort((left, right) => left.client_id.localeCompare(right.client_id))
  };
}

async function seedSyntheticData(pool: Pool): Promise<void> {
  await pool.query(
    "INSERT INTO workspaces (workspace_id, public_slug) VALUES ($1, $2), ($3, $4)",
    SYNTHETIC_WORKSPACES.flatMap(({ workspace_id, public_slug }) => [workspace_id, public_slug])
  );
  for (const row of SYNTHETIC_CLIENTS) {
    await pool.query(`
      INSERT INTO client_records (
        client_id, workspace_id, name, source, source_detail, contact_label,
        contact_value, profile_url, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [
      row.client_id,
      row.workspace_id,
      row.name,
      row.source,
      row.source_detail,
      row.contact_label,
      row.contact_value,
      row.profile_url,
      row.created_at
    ]);
  }
}

function childProcessEnvironment(config: PoolConfig, database: string): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    PGPASSWORD: typeof config.password === "string" ? config.password : "",
    PGHOST: config.host,
    PGPORT: String(config.port),
    PGUSER: config.user,
    PGDATABASE: database,
    PGSSLMODE: "disable"
  };
  for (const key of ["SystemRoot", "WINDIR", "TEMP", "TMP"]) {
    const value = process.env[key];
    if (value !== undefined) environment[key] = value;
  }
  return environment;
}

async function runPostgresTool(command: "pg_dump" | "pg_restore", args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  await new Promise<void>((resolveProcess, rejectProcess) => {
    let settled = false;
    const fail = (): void => {
      if (settled) return;
      settled = true;
      rejectProcess(new Error("PostgreSQL backup/restore command failed."));
    };
    let child;
    try {
      child = spawn(command, args, { env, stdio: "ignore", windowsHide: true });
    } catch {
      fail();
      return;
    }
    child.once("error", fail);
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) resolveProcess();
      else rejectProcess(new Error("PostgreSQL backup/restore command failed."));
    });
  });
}

async function executeDrill(): Promise<void> {
  const config = parseDrillAdminUrl(process.env.LUNA_BACKUP_DRILL_ADMIN_URL);
  const names = makeTemporaryDatabaseNames(randomBytes(8).toString("hex"));
  const admin = new Pool(config);
  const createdNames = new Set<string>();
  let source: Pool | undefined;
  let restored: Pool | undefined;
  let temporaryDirectory: string | undefined;
  let backupPath: string | undefined;
  let phase = "connecting to the local database";
  let operationFailed = false;
  let cleanupFailed = false;

  try {
    // parseDrillAdminUrl requires a numeric loopback destination. Querying
    // inet_server_addr() would report a container interface for GitHub's
    // loopback-published service, not the host address we connected to.
    await admin.query("SELECT 1");

    phase = "checking temporary database names";
    const existing = await admin.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE datname = ANY($1::text[])",
      [[names.source, names.restore]]
    );
    assertTemporaryDatabaseNamesAvailable(names, existing.rows.map((row) => row.datname));

    phase = "creating the source database";
    await admin.query(`CREATE DATABASE ${quotedDatabaseName(names.source)}`);
    createdNames.add(names.source);
    phase = "creating the restore database";
    await admin.query(`CREATE DATABASE ${quotedDatabaseName(names.restore)}`);
    createdNames.add(names.restore);

    phase = "applying current migrations and seeding synthetic data";
    source = new Pool({ ...config, database: names.source, max: 2 });
    restored = new Pool({ ...config, database: names.restore, max: 2 });
    await runMigrations(source as unknown as SqlPool, "up");
    await seedSyntheticData(source);
    const sourceSchema = await schemaSnapshot(source);
    const sourceData = await syntheticDataSnapshot(source);
    if (!deepEqual(sourceData, expectedSyntheticData())) {
      throw new Error("Synthetic source data verification failed.");
    }

    phase = "creating the isolated backup artifact";
    temporaryDirectory = await mkdtemp(join(tmpdir(), "luna-backup-restore-"));
    backupPath = join(temporaryDirectory, "backup.dump");

    phase = "creating the custom-format PostgreSQL backup";
    await runPostgresTool("pg_dump", [
      "--no-password",
      "--format=custom",
      `--file=${backupPath}`,
      `--host=${config.host}`,
      `--port=${String(config.port)}`,
      `--username=${config.user}`,
      names.source
    ], childProcessEnvironment(config, names.source));
    const backup = await stat(backupPath);
    if (!backup.isFile() || backup.size === 0) throw new Error("Backup artifact is empty.");

    phase = "restoring into the new isolated database";
    await runPostgresTool("pg_restore", [
      "--no-password",
      "--exit-on-error",
      "--single-transaction",
      "--no-owner",
      "--no-privileges",
      `--host=${config.host}`,
      `--port=${String(config.port)}`,
      `--username=${config.user}`,
      `--dbname=${names.restore}`,
      backupPath
    ], childProcessEnvironment(config, names.restore));

    phase = "verifying restored schema and synthetic data";
    const restoredSchema = await schemaSnapshot(restored);
    const restoredData = await syntheticDataSnapshot(restored);
    if (!deepEqual(restoredSchema, sourceSchema) ||
        !deepEqual(restoredData, expectedSyntheticData()) ||
        !deepEqual(restoredData, sourceData)) {
      throw new Error("Restored database verification failed.");
    }
  } catch {
    operationFailed = true;
  } finally {
    for (const pool of [restored, source]) {
      if (pool !== undefined) {
        try {
          await pool.end();
        } catch {
          cleanupFailed = true;
        }
      }
    }
    try {
      await dropCreatedDatabases(admin as unknown as SqlQueryable, names, createdNames);
    } catch {
      cleanupFailed = true;
    }
    if (backupPath !== undefined && temporaryDirectory !== undefined) {
      try {
        await cleanupBackupArtifacts(backupPath, temporaryDirectory);
      } catch {
        cleanupFailed = true;
      }
    } else if (temporaryDirectory !== undefined) {
      try {
        const contents = await readdir(temporaryDirectory);
        if (contents.length === 0) await rmdir(temporaryDirectory);
        else cleanupFailed = true;
      } catch {
        cleanupFailed = true;
      }
    }
    try {
      await admin.end();
    } catch {
      cleanupFailed = true;
    }
  }

  if (operationFailed || cleanupFailed) {
    process.stderr.write(`Synthetic PostgreSQL backup/restore drill failed while ${phase}.` +
      (cleanupFailed ? " Cleanup was incomplete.\n" : "\n"));
    process.exitCode = 1;
    return;
  }
  process.stdout.write("Synthetic PostgreSQL backup/restore drill passed; schema and synthetic rows matched.\n");
}

function deepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

if (process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await executeDrill();
}
