# Mission 008 — Tenant-scoped manual income and expense ledger

## Scope and semantics

Migration `0007_manual_ledger` adds `ledger_entries`, a workspace-scoped store
for manual income and expense records. Each entry has a positive integer
`amountMinor`, an uppercase three-letter currency code, `kind` (`income` or
`expense`), a category, optional description, and a calendar `businessDate` in
`YYYY-MM-DD` form. Money is stored as PostgreSQL `INTEGER` minor units, never
as floating-point values. Individual amounts are capped at 2,147,483,647 minor
units. Summary amounts are returned as decimal strings to preserve exact sums.

Entries are manual owner records. They are not verified payment events, do not
confirm bookings, and do not process or initiate payments. There is no payment
provider or automatic import. Finance values remain separate for each
currency; a USD total is never combined with an EUR total.

## Owner API

All routes use the authenticated `luna_session` cookie. The backend obtains the
workspace from its persisted owner session; request bodies and query strings
cannot choose a workspace. Unknown fields, including `workspaceId`, are
rejected.

- `POST /api/owner/ledger-entries` creates an entry and returns
  `201 { "entry": ... }`.
- `GET /api/owner/ledger-entries` lists entries ordered by business date and
  creation time. Optional `from` and `to` values filter an inclusive date
  range. Optional `page` defaults to 1 and `pageSize` defaults to 50; page size
  is capped at 100 and page at 10,000. The response includes `entries`,
  `page`, `pageSize`, and `hasMore`.
- `PATCH /api/owner/ledger-entries/{entryId}` updates supplied fields. Send
  `description: null` to clear a description. A missing or cross-workspace ID
  returns `404`.
- `DELETE /api/owner/ledger-entries/{entryId}` removes an entry. A missing or
  cross-workspace ID returns `404`.
- `GET /api/owner/ledger-summary?from=YYYY-MM-DD&to=YYYY-MM-DD` returns
  inclusive period totals grouped by currency and kind. Periods may span at
  most 366 calendar dates. Each summary has `currency`, `kind`, `entryCount`,
  and exact decimal-string `amountMinor`.

Descriptions are limited to 500 characters and categories to 80. Dates must
be real ISO calendar dates. Amounts must be positive safe integers within the
database limit. Currency values are checked against the runtime's supported
ISO-style three-letter currency codes and stored uppercase. All repository
queries use parameters, and each read or write includes the authenticated
workspace ID.

## Migration and rollback

Apply the migration with `pnpm db:migrate`. `pnpm db:rollback` removes only
`0007_manual_ledger`; this drops the table and all ledger rows. Reapplying
`pnpm db:migrate` recreates an empty ledger table. Back up a database before
rolling back.

## Local verification and limits

Automated coverage uses synthetic values, PGlite and local loopback HTTP. It
checks schema application and rollback/reapply, PostgreSQL integer and
positive-value constraints, parser limits, CRUD and tenant isolation,
authenticated API access, pagination, and summary grouping. PGlite is an
embedded PostgreSQL WASM engine; this is not verification against an external
PostgreSQL service. The owner dashboard ledger interface is documented in
[Mission 009](MISSION-009.md). No Telegram behavior changed, so no Telegram
research or live test was needed for this API mission. No customer data,
payment provider, paid API, Railway resource, deployment, merge, or push was
used.
