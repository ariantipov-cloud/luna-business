import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAppServer } from "../src/app.ts";
import { createPostgresTenantRepository } from "../src/database.ts";
import {
  parseLedgerDecimalAmount,
  parseLedgerEntryInput,
  parseLedgerEntryListQuery,
  parseLedgerEntryPatch,
  parseLedgerSummaryPeriod
} from "../src/ledger.ts";
import { runMigrations } from "../src/migrations.ts";
import type { SqlClient, SqlPool, SqlQueryResult } from "../src/postgres-repository.ts";
import { buildSignedInitData, SYNTHETIC_BOT_TOKEN } from "../synthetic-fixtures.ts";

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

const validEntry = {
  amountMinor: 4_500,
  currency: "USD",
  kind: "income",
  category: "Consultation",
  description: "Synthetic manual record",
  businessDate: "2027-03-15"
} as const;

test("ledger input and query parsers reject malformed values and enforce limits", () => {
  assert.equal(parseLedgerDecimalAmount("125.50", "USD"), 12_550);
  assert.equal(parseLedgerDecimalAmount("125", "JPY"), 125);
  assert.equal(parseLedgerDecimalAmount("1.234", "KWD"), 1_234);
  for (const [amount, currency] of [
    ["0", "USD"], ["-1.00", "USD"], ["1,000.00", "USD"], ["1.234", "USD"],
    ["21474836.48", "USD"], ["1.0", "JPY"], ["1.00", "ZZZ"]
  ]) assert.equal(parseLedgerDecimalAmount(amount, currency), undefined);

  assert.deepEqual(parseLedgerEntryInput({ ...validEntry, currency: "usd", category: " Consultation " }), {
    ...validEntry,
    currency: "USD",
    category: "Consultation"
  });
  for (const invalid of [
    { ...validEntry, amountMinor: 0 },
    { ...validEntry, amountMinor: -1 },
    { ...validEntry, amountMinor: 1.5 },
    { ...validEntry, amountMinor: 2_147_483_648 },
    { ...validEntry, currency: "US" },
    { ...validEntry, currency: "US1" },
    { ...validEntry, currency: "ZZZ" },
    { ...validEntry, kind: "transfer" },
    { ...validEntry, category: "   " },
    { ...validEntry, category: "c".repeat(81) },
    { ...validEntry, description: "d".repeat(501) },
    { ...validEntry, businessDate: "2027-02-29" },
    { ...validEntry, businessDate: "0000-01-01" },
    { ...validEntry, workspaceId: "tenant_injected" }
  ]) assert.equal(parseLedgerEntryInput(invalid), undefined);

  assert.deepEqual(parseLedgerEntryPatch({ description: null, amountMinor: 1 }), { description: null, amountMinor: 1 });
  assert.equal(parseLedgerEntryPatch({}), undefined);
  assert.equal(parseLedgerEntryPatch({ amountMinor: 0 }), undefined);
  assert.equal(parseLedgerEntryPatch({ tenant_id: "tenant_injected" }), undefined);

  assert.deepEqual(parseLedgerEntryListQuery(new URLSearchParams()), {
    limit: 51, offset: 0, page: 1, pageSize: 50
  });
  assert.equal(parseLedgerEntryListQuery(new URLSearchParams("workspaceId=tenant_injected")), undefined);
  assert.equal(parseLedgerEntryListQuery(new URLSearchParams("page=0")), undefined);
  assert.equal(parseLedgerEntryListQuery(new URLSearchParams("pageSize=101")), undefined);
  assert.equal(parseLedgerEntryListQuery(new URLSearchParams("pageSize=50&pageSize=20")), undefined);
  assert.equal(parseLedgerEntryListQuery(new URLSearchParams("from=2027-01-01")), undefined);
  assert.equal(parseLedgerEntryListQuery(new URLSearchParams("from=2027-01-01&to=2028-01-02")), undefined);
  assert.deepEqual(parseLedgerEntryListQuery(new URLSearchParams("from=2027-03-15&to=2027-03-15&page=2&pageSize=10")), {
    fromDate: "2027-03-15", toDate: "2027-03-15", limit: 11, offset: 10, page: 2, pageSize: 10
  });
  assert.equal(parseLedgerSummaryPeriod(new URLSearchParams("from=2027-01-01")), undefined);
  assert.equal(parseLedgerSummaryPeriod(new URLSearchParams("from=2027-01-01&to=2028-01-02")), undefined);
  assert.deepEqual(parseLedgerSummaryPeriod(new URLSearchParams("from=2027-03-01&to=2027-03-31")), {
    fromDate: "2027-03-01", toDate: "2027-03-31"
  });
});

test("ledger migration, tenant-scoped repository CRUD, currency grouping, and rollback work in PGlite", async () => {
  const { pool } = createPostgresHarness();
  try {
    assert.equal((await runMigrations(pool, "up")).at(-1), "0020_business_chat_source_order");
    const repository = createPostgresTenantRepository(pool);
    assert.equal(await repository.createWorkspace("ledger_workspace_a"), true);
    assert.equal(await repository.createWorkspace("ledger_workspace_b"), true);

    const income = await repository.createLedgerEntry("ledger_workspace_a", { ...validEntry, description: "Synthetic income" });
    const secondIncome = await repository.createLedgerEntry("ledger_workspace_a", {
      ...validEntry, amountMinor: 3_000, description: "Synthetic second income", businessDate: "2027-03-16"
    });
    const expense = await repository.createLedgerEntry("ledger_workspace_a", {
      ...validEntry, amountMinor: 900, kind: "expense", category: "Supplies", description: "Synthetic expense"
    });
    const otherCurrency = await repository.createLedgerEntry("ledger_workspace_a", {
      ...validEntry, amountMinor: 700, currency: "EUR", description: "Synthetic EUR income"
    });
    const otherTenant = await repository.createLedgerEntry("ledger_workspace_b", { ...validEntry, description: "Other tenant" });
    assert.ok(income !== undefined && secondIncome !== undefined && expense !== undefined && otherCurrency !== undefined && otherTenant !== undefined);

    const dateFiltered = await repository.listLedgerEntries("ledger_workspace_a", {
      fromDate: "2027-03-15", toDate: "2027-03-15", limit: 10, offset: 0
    });
    assert.deepEqual(new Set(dateFiltered.map((entry) => entry.entryId)), new Set([otherCurrency.entryId, expense.entryId, income.entryId]));
    assert.equal((await repository.listLedgerEntries("ledger_workspace_b", {
      limit: 10, offset: 0
    })).length, 1);
    assert.equal(await repository.updateLedgerEntry("ledger_workspace_a", otherTenant.entryId, { amountMinor: 99 }), undefined);
    assert.equal(await repository.removeLedgerEntry("ledger_workspace_a", otherTenant.entryId), false);

    const summary = await repository.summarizeLedgerEntries("ledger_workspace_a", {
      fromDate: "2027-03-15", toDate: "2027-03-31"
    });
    assert.deepEqual(summary, [
      { currency: "EUR", kind: "income", entryCount: 1, amountMinor: "700" },
      { currency: "USD", kind: "expense", entryCount: 1, amountMinor: "900" },
      { currency: "USD", kind: "income", entryCount: 2, amountMinor: "7500" }
    ]);

    const edited = await repository.updateLedgerEntry("ledger_workspace_a", income.entryId, {
      amountMinor: 5_000, description: null, businessDate: "2027-03-20"
    });
    assert.deepEqual(edited, {
      entryId: income.entryId, amountMinor: 5_000, currency: "USD", kind: "income", category: "Consultation",
      businessDate: "2027-03-20"
    });
    assert.equal(await repository.removeLedgerEntry("ledger_workspace_a", income.entryId), true);
    assert.equal(await repository.removeLedgerEntry("ledger_workspace_a", income.entryId), false);

    await assert.rejects(pool.query(
      `INSERT INTO ledger_entries (entry_id, workspace_id, amount_minor, currency, kind, category, business_date)
       VALUES ($1, $2, 0, 'USD', 'income', 'Synthetic', '2027-03-15')`,
      [`le-${"1".repeat(32)}`, "ledger_workspace_a"]
    ));
    const amountColumn = await pool.query<{ data_type: string }>(
      "SELECT data_type FROM information_schema.columns WHERE table_name = 'ledger_entries' AND column_name = 'amount_minor'"
    );
    assert.equal(amountColumn.rows[0]?.data_type, "integer");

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
    assert.equal((await pool.query<{ table_name: string | null }>("SELECT to_regclass('public.ledger_entries') AS table_name")).rows[0]?.table_name, null);
    assert.deepEqual(await runMigrations(pool, "up"), ["0007_manual_ledger", "0008_marketing_workspace", "0009_booking_follow_up_consent", "0010_business_chat_ai", "0011_ai_usage_budget", "0012_business_chat_update_order", "0013_business_chat_consent_v3", "0014_business_connection_update_order", "0015_opaque_business_connection_ids", "0016_workspace_event_outbox", "0017_business_chat_recommendation_freshness", "0018_client_records", "0019_client_notes", "0020_business_chat_source_order"]);
    assert.equal((await repository.listLedgerEntries("ledger_workspace_a", { limit: 10, offset: 0 })).length, 0);
  } finally {
    await pool.end();
  }
});

test("owner ledger API authorizes every operation, validates input, paginates, and isolates workspaces", async () => {
  const { pool } = createPostgresHarness();
  await runMigrations(pool, "up");
  const repository = createPostgresTenantRepository(pool);
  const nowSeconds = 1_800_000_000;
  const server = createAppServer({
    webhookSecret: "synthetic-only",
    botToken: SYNTHETIC_BOT_TOKEN,
    botUsername: "synthetic_business_bot",
    repository,
    nowSeconds: () => nowSeconds,
    secureCookies: false
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.notEqual(address, null);
  if (address === null || typeof address === "string") throw new Error("Expected a local TCP listener");
  const origin = `http://127.0.0.1:${address.port}`;

  try {
    const unauthenticatedRequests: Array<{ url: string; method?: string; body?: object }> = [
      { url: "/api/owner/ledger-entries" },
      { url: "/api/owner/ledger-entries", method: "POST", body: validEntry },
      { url: "/api/owner/ledger-entries/le-11111111111111111111111111111111", method: "PATCH", body: { amountMinor: 2 } },
      { url: "/api/owner/ledger-entries/le-11111111111111111111111111111111", method: "DELETE" },
      { url: "/api/owner/ledger-summary?from=2027-03-01&to=2027-03-31" }
    ];
    for (const request of unauthenticatedRequests) {
      const response = await fetch(`${origin}${request.url}`, {
        method: request.method ?? "GET",
        ...(request.body === undefined ? {} : {
          headers: { "content-type": "application/json" }, body: JSON.stringify(request.body)
        })
      });
      assert.equal(response.status, 401);
    }

    async function login(ownerId: number): Promise<string> {
      const response = await fetch(`${origin}/api/mini-app/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData: buildSignedInitData(SYNTHETIC_BOT_TOKEN, nowSeconds, ownerId) })
      });
      assert.equal(response.status, 200);
      const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
      assert.ok(cookie !== undefined);
      return cookie;
    }

    const cookieA = await login(700_000_001);
    const cookieB = await login(700_000_002);
    const create = await fetch(`${origin}/api/owner/ledger-entries`, {
      method: "POST", headers: { "content-type": "application/json", cookie: cookieA }, body: JSON.stringify(validEntry)
    });
    assert.equal(create.status, 201);
    const created = (await create.json() as { entry: { entryId: string; amountMinor: number } }).entry;
    assert.match(created.entryId, /^le-[a-f0-9]{32}$/);
    assert.equal(created.amountMinor, validEntry.amountMinor);

    const badAmount = await fetch(`${origin}/api/owner/ledger-entries`, {
      method: "POST", headers: { "content-type": "application/json", cookie: cookieA },
      body: JSON.stringify({ ...validEntry, amountMinor: 0 })
    });
    assert.equal(badAmount.status, 400);
    const browserTenant = await fetch(`${origin}/api/owner/ledger-entries?workspaceId=tenant_injected`, {
      headers: { cookie: cookieA }
    });
    assert.equal(browserTenant.status, 400);
    const bodyTenant = await fetch(`${origin}/api/owner/ledger-entries`, {
      method: "POST", headers: { "content-type": "application/json", cookie: cookieA },
      body: JSON.stringify({ ...validEntry, workspaceId: "tenant_injected" })
    });
    assert.equal(bodyTenant.status, 400);
    const overLimit = await fetch(`${origin}/api/owner/ledger-entries?pageSize=101`, { headers: { cookie: cookieA } });
    assert.equal(overLimit.status, 400);

    const ownerBList = await fetch(`${origin}/api/owner/ledger-entries`, { headers: { cookie: cookieB } });
    assert.deepEqual(await ownerBList.json(), { entries: [], page: 1, pageSize: 50, hasMore: false });
    const ownerBUpdate = await fetch(`${origin}/api/owner/ledger-entries/${created.entryId}`, {
      method: "PATCH", headers: { "content-type": "application/json", cookie: cookieB },
      body: JSON.stringify({ amountMinor: 1 })
    });
    assert.equal(ownerBUpdate.status, 404);
    const ownerBDelete = await fetch(`${origin}/api/owner/ledger-entries/${created.entryId}`, {
      method: "DELETE", headers: { cookie: cookieB }
    });
    assert.equal(ownerBDelete.status, 404);

    const createExpense = await fetch(`${origin}/api/owner/ledger-entries`, {
      method: "POST", headers: { "content-type": "application/json", cookie: cookieA },
      body: JSON.stringify({ ...validEntry, amountMinor: 1_200, kind: "expense", category: "Synthetic supplies" })
    });
    assert.equal(createExpense.status, 201);
    const expense = (await createExpense.json() as { entry: { entryId: string } }).entry;
    const update = await fetch(`${origin}/api/owner/ledger-entries/${created.entryId}`, {
      method: "PATCH", headers: { "content-type": "application/json", cookie: cookieA },
      body: JSON.stringify({ amountMinor: 5_000, description: null })
    });
    assert.equal(update.status, 200);
    assert.deepEqual((await update.json() as { entry: Record<string, unknown> }).entry, {
      entryId: created.entryId, amountMinor: 5_000, currency: "USD", kind: "income", category: "Consultation", businessDate: "2027-03-15"
    });

    const list = await fetch(`${origin}/api/owner/ledger-entries?pageSize=1`, { headers: { cookie: cookieA } });
    const page = await list.json() as { entries: Array<{ entryId: string }>; hasMore: boolean; page: number; pageSize: number };
    assert.equal(page.entries.length, 1);
    assert.equal(page.hasMore, true);
    assert.equal(page.page, 1);
    assert.equal(page.pageSize, 1);
    const summary = await fetch(`${origin}/api/owner/ledger-summary?from=2027-03-01&to=2027-03-31`, { headers: { cookie: cookieA } });
    assert.equal(summary.status, 200);
    assert.deepEqual((await summary.json() as { summaries: unknown }).summaries, [
      { currency: "USD", kind: "expense", entryCount: 1, amountMinor: "1200" },
      { currency: "USD", kind: "income", entryCount: 1, amountMinor: "5000" }
    ]);

    const remove = await fetch(`${origin}/api/owner/ledger-entries/${expense.entryId}`, {
      method: "DELETE", headers: { cookie: cookieA }
    });
    assert.equal(remove.status, 200);
    const missing = await fetch(`${origin}/api/owner/ledger-entries/${expense.entryId}`, {
      method: "DELETE", headers: { cookie: cookieA }
    });
    assert.equal(missing.status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
  }
});
