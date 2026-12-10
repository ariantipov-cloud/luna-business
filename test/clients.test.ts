import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAppServer } from "../src/app.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import { parseClientInput, parseClientListOffset } from "../src/clients.ts";
import { parseClientNoteInput } from "../src/client-notes.ts";
import { MemoryTenantRepository } from "../src/memory-repository.ts";
import { runMigrations } from "../src/migrations.ts";
import type { SqlPool, SqlQueryResult } from "../src/postgres-repository.ts";

const WORKSPACE_A = "tenant_clients_a";
const WORKSPACE_B = "tenant_clients_b";
const OWNER_A = "700000301";
const OWNER_B = "700000302";
const SLUG_A = `ws-${"e".repeat(32)}`;
const SLUG_B = `ws-${"f".repeat(32)}`;
const TOKEN_A = "E".repeat(43);
const TOKEN_B = "F".repeat(43);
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

async function startServer(repository: ReturnType<typeof createPostgresTenantRepository>) {
  const server = createAppServer({
    webhookSecret: "synthetic-client-test-only",
    botUsername: "synthetic_client_test_bot",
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

async function postJson(url: string, body: unknown, token?: string): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token === undefined ? {} : { cookie: cookie(token) })
    },
    body: JSON.stringify(body)
  });
}

test("manual client card input is bounded, source-independent, and safe for profile links", () => {
  assert.deepEqual(parseClientInput({
    name: "  Synthetic person  ",
    source: "Instagram",
    sourceDetail: "Referral",
    contactLabel: "@handle",
    contactValue: "@synthetic",
    profileUrl: "https://example.test/profile/synthetic"
  }), {
    name: "Synthetic person",
    source: "Instagram",
    sourceDetail: "Referral",
    contactLabel: "@handle",
    contactValue: "@synthetic",
    profileUrl: "https://example.test/profile/synthetic"
  });
  assert.equal(parseClientInput({ name: "Synthetic", source: "Other", contactLabel: "email" }), undefined);
  assert.equal(parseClientInput({ name: "Synthetic", source: "Other", contactValue: "x@example.test" }), undefined);
  assert.equal(parseClientInput({ name: "Synthetic", source: "Other", profileUrl: "javascript:alert(1)" }), undefined);
  assert.equal(parseClientInput({
    name: "Synthetic", source: "Other", profileUrl: "https://user:password@example.test"
  }), undefined);
  assert.equal(parseClientInput({ name: "Synthetic\nName", source: "Other" }), undefined);
  assert.equal(parseClientInput({ name: "Synthetic", source: "Other", telegramChatId: "123" }), undefined);
  assert.equal(parseClientInput({ name: "Synthetic", source: " ".repeat(10) }), undefined);
});

test("client list offset parsing is bounded and canonical", () => {
  assert.equal(parseClientListOffset(null), 0);
  assert.equal(parseClientListOffset("0"), 0);
  assert.equal(parseClientListOffset("10000"), 10_000);
  assert.equal(parseClientListOffset("01"), undefined);
  assert.equal(parseClientListOffset("10001"), undefined);
  assert.equal(parseClientListOffset("-1"), undefined);
  assert.equal(parseClientListOffset("1.5"), undefined);
});

test("client note input is private text, bounded, and permits ordinary line breaks", () => {
  assert.deepEqual(parseClientNoteInput({ body: "  Synthetic visit\nPrefers an afternoon slot.  " }), {
    body: "Synthetic visit\nPrefers an afternoon slot."
  });
  assert.equal(parseClientNoteInput({ body: " \n\t " }), undefined);
  assert.equal(parseClientNoteInput({ body: "x".repeat(3_001) }), undefined);
  assert.equal(parseClientNoteInput({ body: "synthetic\u0001text" }), undefined);
  assert.equal(parseClientNoteInput({ body: "Synthetic", clientId: `cl-${"a".repeat(32)}` }), undefined);
});

test("memory client repository isolates workspaces and rolls failed transactions back", async () => {
  const repository = new MemoryTenantRepository();
  assert.equal(await repository.createWorkspace(WORKSPACE_A), true);
  assert.equal(await repository.createWorkspace(WORKSPACE_B), true);
  const clientA = await repository.createClient(WORKSPACE_A, { name: "Synthetic A", source: "Manual entry" });
  assert.ok(clientA !== undefined);
  const clientB = await repository.createClient(WORKSPACE_B, { name: "Synthetic B", source: "Other" });
  assert.ok(clientB !== undefined);
  const noteA = await repository.createClientNote(WORKSPACE_A, clientA.clientId, {
    body: "Synthetic note for workspace A"
  });
  assert.ok(noteA !== undefined);
  assert.deepEqual((await repository.listClients(WORKSPACE_A, { limit: 10, offset: 0 }))
    .map((client) => client.name), ["Synthetic A"]);
  assert.deepEqual((await repository.listClients(WORKSPACE_B, { limit: 10, offset: 0 }))
    .map((client) => client.name), ["Synthetic B"]);
  assert.deepEqual(await repository.listClientNotes(WORKSPACE_A, clientA.clientId, { limit: 10, offset: 0 }), [noteA]);
  assert.equal(await repository.listClientNotes(WORKSPACE_B, clientA.clientId, { limit: 10, offset: 0 }), undefined);
  assert.equal(await repository.createClientNote(WORKSPACE_B, clientA.clientId, { body: "Cross-workspace note" }), undefined);
  await assert.rejects(repository.transaction(async (session) => {
    await session.createClient(WORKSPACE_A, { name: "Uncommitted synthetic", source: "Other" });
    await session.createClientNote(WORKSPACE_A, clientA.clientId, { body: "Uncommitted synthetic note" });
    throw new Error("synthetic transaction failure");
  }), /synthetic transaction failure/u);
  assert.deepEqual((await repository.listClients(WORKSPACE_A, { limit: 10, offset: 0 }))
    .map((client) => client.name), ["Synthetic A"]);
  assert.deepEqual(await repository.listClientNotes(WORKSPACE_A, clientA.clientId, { limit: 10, offset: 0 }), [noteA]);
});

test("owner client cards are authenticated, tenant-isolated, paged, and guarded against lossy rollback", async () => {
  const { pool } = createPostgresHarness();
  try {
    await runMigrations(pool, "up");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace(WORKSPACE_A, SLUG_A), true);
    assert.equal(await repository.createWorkspace(WORKSPACE_B, SLUG_B), true);
    await seedOwner(repository, OWNER_A, WORKSPACE_A, TOKEN_A);
    await seedOwner(repository, OWNER_B, WORKSPACE_B, TOKEN_B);
    const { server, origin } = await startServer(repository);
    const clientsPath = `${origin}/api/owner/clients`;
    try {
      assert.equal((await fetch(clientsPath)).status, 401);
      assert.equal((await fetch(`${clientsPath}?workspaceId=${WORKSPACE_B}`, {
        headers: { cookie: cookie(TOKEN_A) }
      })).status, 400);
      assert.equal((await fetch(`${clientsPath}?offset=01`, {
        headers: { cookie: cookie(TOKEN_A) }
      })).status, 400);
      assert.equal((await postJson(`${clientsPath}?source=Instagram`, { name: "Synthetic", source: "Other" }, TOKEN_A)).status, 400);
      assert.equal((await postJson(clientsPath, {
        name: "Synthetic", source: "Other", profileUrl: "http://example.test/client"
      }, TOKEN_A)).status, 400);

      const first = await postJson(clientsPath, {
        name: "Synthetic Instagram client",
        source: "Instagram",
        sourceDetail: "Introduced by a friend",
        contactLabel: "handle",
        contactValue: "@synthetic_instagram",
        profileUrl: "https://example.test/profile/synthetic-instagram"
      }, TOKEN_A);
      assert.equal(first.status, 201);
      const firstClient = (await first.json() as { client: { clientId: string; name: string; source: string } }).client;
      assert.match(firstClient.clientId, /^cl-[a-f0-9]{32}$/u);
      assert.equal(firstClient.name, "Synthetic Instagram client");
      assert.equal(firstClient.source, "Instagram");

      const notesPath = `${clientsPath}/${firstClient.clientId}/notes`;
      assert.equal((await fetch(notesPath)).status, 401);
      assert.equal((await fetch(`${notesPath}?workspaceId=${WORKSPACE_B}`, {
        headers: { cookie: cookie(TOKEN_A) }
      })).status, 400);
      assert.equal((await fetch(`${clientsPath}/${firstClient.clientId}/notes`, {
        headers: { cookie: cookie(TOKEN_B) }
      })).status, 404);
      assert.equal((await postJson(`${clientsPath}/${firstClient.clientId}/notes?workspaceId=${WORKSPACE_A}`, {
        body: "Not accepted with tenant selector"
      }, TOKEN_A)).status, 400);
      assert.equal((await postJson(notesPath, { body: " \n " }, TOKEN_A)).status, 400);
      assert.equal((await postJson(notesPath, { body: "x".repeat(3_001) }, TOKEN_A)).status, 400);

      const createdNote = await postJson(notesPath, {
        body: "  Synthetic appointment\nPrefers a weekday afternoon.  "
      }, TOKEN_A);
      assert.equal(createdNote.status, 201);
      const noteA = (await createdNote.json() as {
        note: { noteId: string; clientId: string; body: string; createdAt: string };
      }).note;
      assert.match(noteA.noteId, /^cn-[a-f0-9]{32}$/u);
      assert.equal(noteA.clientId, firstClient.clientId);
      assert.equal(noteA.body, "Synthetic appointment\nPrefers a weekday afternoon.");
      const listedNotes = await fetch(notesPath, { headers: { cookie: cookie(TOKEN_A) } });
      assert.equal(listedNotes.status, 200);
      assert.deepEqual((await listedNotes.json() as { notes: Array<{ noteId: string; body: string }> }).notes,
        [{ noteId: noteA.noteId, clientId: firstClient.clientId, body: noteA.body, createdAt: noteA.createdAt }]);

      await pool.query(
        `INSERT INTO client_notes (note_id, workspace_id, client_id, body)
         SELECT 'cn-' || lpad(to_hex(note_number), 32, '0'), $1, $2, 'Synthetic pagination note'
         FROM generate_series(1, 50) AS series(note_number)`,
        [WORKSPACE_A, firstClient.clientId]
      );
      const firstNotesPage = await fetch(notesPath, { headers: { cookie: cookie(TOKEN_A) } });
      const firstNotesPageBody = await firstNotesPage.json() as {
        notes: Array<{ noteId: string }>; hasMore: boolean; nextOffset: number | null;
      };
      assert.equal(firstNotesPageBody.notes.length, 50);
      assert.equal(firstNotesPageBody.hasMore, true);
      assert.equal(firstNotesPageBody.nextOffset, 50);
      const lastNotesPage = await fetch(`${notesPath}?offset=50`, { headers: { cookie: cookie(TOKEN_A) } });
      const lastNotesPageBody = await lastNotesPage.json() as {
        notes: Array<{ noteId: string }>; hasMore: boolean; nextOffset: number | null;
      };
      assert.equal(lastNotesPageBody.notes.length, 1);
      assert.equal(lastNotesPageBody.hasMore, false);
      assert.equal(lastNotesPageBody.nextOffset, null);
      assert.equal(new Set([...firstNotesPageBody.notes, ...lastNotesPageBody.notes]
        .map(({ noteId }) => noteId)).size, 51);

      const second = await postJson(clientsPath, { name: "Synthetic referral", source: "Other" }, TOKEN_A);
      assert.equal(second.status, 201);
      assert.equal((await postJson(clientsPath, { name: "Synthetic tenant B", source: "VK" }, TOKEN_B)).status, 201);

      const listedA = await fetch(clientsPath, { headers: { cookie: cookie(TOKEN_A) } });
      assert.equal(listedA.status, 200);
      const bodyA = await listedA.json() as {
        clients: Array<{ clientId: string; name: string }>;
        hasMore: boolean;
        nextOffset: number | null;
      };
      assert.equal(bodyA.clients.length, 2);
      assert.equal(bodyA.hasMore, false);
      assert.equal(bodyA.nextOffset, null);
      assert.deepEqual(new Set(bodyA.clients.map((client) => client.name)),
        new Set(["Synthetic Instagram client", "Synthetic referral"]));

      const listedB = await fetch(clientsPath, { headers: { cookie: cookie(TOKEN_B) } });
      assert.deepEqual((await listedB.json() as { clients: Array<{ name: string }> }).clients.map((client) => client.name),
        ["Synthetic tenant B"]);
      const nextPage = await fetch(`${clientsPath}?offset=1`, { headers: { cookie: cookie(TOKEN_A) } });
      assert.equal((await nextPage.json() as { clients: unknown[] }).clients.length, 1);

      assert.deepEqual(await runMigrations(pool, "down"), ["0020_business_chat_source_order"]);
      await assert.rejects(runMigrations(pool, "down"), /check constraint|violates check/i,
        "rollback must preserve manually entered notes and client records");
      assert.equal((await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM client_notes WHERE workspace_id = $1", [WORKSPACE_A]
      )).rows[0]?.count, "51");
      assert.equal((await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM client_records WHERE workspace_id = $1", [WORKSPACE_A]
      )).rows[0]?.count, "2");
      await pool.query("DELETE FROM client_notes");
      assert.deepEqual(await runMigrations(pool, "down"), ["0019_client_notes"]);
      await pool.query("DELETE FROM client_records");
      assert.deepEqual(await runMigrations(pool, "down"), ["0018_client_records"]);
      assert.equal((await pool.query<{ table_name: string | null }>(
        "SELECT to_regclass('public.client_records') AS table_name"
      )).rows[0]?.table_name, null);
    } finally {
      await closeServer(server);
    }
  } finally {
    await pool.end();
  }
});
