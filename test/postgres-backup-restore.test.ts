import assert from "node:assert/strict";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertTemporaryDatabaseNamesAvailable,
  cleanupBackupArtifacts,
  dropCreatedDatabases,
  makeTemporaryDatabaseNames,
  parseDrillAdminUrl,
  type TemporaryDatabaseNames
} from "../scripts/postgres-backup-restore.ts";

const VALID_URL = "postgresql://postgres:synthetic@127.0.0.1:5432/postgres";
const VALID_NAMES = makeTemporaryDatabaseNames("0123456789abcdef");

test("accepts only an explicit loopback PostgreSQL admin URL", () => {
  const config = parseDrillAdminUrl(VALID_URL);
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 5432);
  assert.equal(config.database, "postgres");
  assert.equal(config.ssl, false);

  assert.throws(() => parseDrillAdminUrl(undefined));
  assert.throws(() => parseDrillAdminUrl("not a URL"));
  assert.throws(() => parseDrillAdminUrl("https://user:pass@127.0.0.1:5432/postgres"));
  assert.throws(() => parseDrillAdminUrl("postgresql://user:pass@example.com:5432/postgres"));
  assert.throws(() => parseDrillAdminUrl("postgresql://user:pass@localhost:5432/postgres"));
  assert.throws(() => parseDrillAdminUrl("postgresql://user:pass@127.0.0.1:5432/app"));
  assert.throws(() => parseDrillAdminUrl("postgresql://user:pass@127.0.0.1:5432/postgres?sslmode=require"));
  assert.throws(() => parseDrillAdminUrl("postgresql://user:pass@127.0.0.1/postgres"));
});

test("rejects malformed, identical, or pre-existing temporary database names", () => {
  assertTemporaryDatabaseNamesAvailable(VALID_NAMES, []);
  assert.throws(() => makeTemporaryDatabaseNames("not-a-token"));

  const identical: TemporaryDatabaseNames = {
    source: VALID_NAMES.source,
    restore: VALID_NAMES.source
  };
  assert.throws(() => assertTemporaryDatabaseNamesAvailable(identical, []));
  assert.throws(() => assertTemporaryDatabaseNamesAvailable(VALID_NAMES, [VALID_NAMES.source]));
  assert.throws(() => assertTemporaryDatabaseNamesAvailable(VALID_NAMES, [VALID_NAMES.restore]));
});

test("drops only databases recorded as created by this drill", async () => {
  const statements: string[] = [];
  await dropCreatedDatabases({
    query: async (sql: string) => {
      statements.push(sql);
      return { rows: [], rowCount: 1 };
    }
  }, VALID_NAMES, new Set([VALID_NAMES.restore]));
  assert.deepEqual(statements, [`DROP DATABASE "${VALID_NAMES.restore}"`]);

  statements.length = 0;
  await assert.rejects(dropCreatedDatabases({
    query: async (sql: string) => {
      statements.push(sql);
      return { rows: [], rowCount: 1 };
    }
  }, VALID_NAMES, new Set(["unrelated_database"])));
  assert.deepEqual(statements, []);
});

test("removes only the run's backup file and leaves other files untouched", async () => {
  const directory = await mkdtemp(join(tmpdir(), "luna-backup-cleanup-test-"));
  const backup = join(directory, "backup.dump");
  const unrelated = join(directory, "keep.txt");
  try {
    await writeFile(backup, "synthetic archive");
    await writeFile(unrelated, "preserve");
    await cleanupBackupArtifacts(backup, directory);
    await assert.rejects(readFile(backup));
    assert.equal(await readFile(unrelated, "utf8"), "preserve");
    await assert.rejects(cleanupBackupArtifacts(join(directory, "elsewhere.dump"), directory));
  } finally {
    await unlink(unrelated).catch(() => undefined);
    await unlink(backup).catch(() => undefined);
    await rmdir(directory).catch(() => undefined);
  }
});
