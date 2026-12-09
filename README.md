# luna-business
Personal AI business office for independent professionals.

## Local foundation

This repository contains a synthetic-only Telegram foundation with optional
tenant-scoped PostgreSQL persistence, an authenticated Mini App owner session
flow, an owner-managed service catalog, a mobile-first public booking and
withdrawal page, consent-based pending booking requests,
an owner-managed availability flow with atomic appointment confirmation, an
opt-in follow-up contact list with automatic contact deletion, a manual
tenant-scoped income and expense ledger, and a mobile-first owner dashboard
served by the local Node server. Ledger entries are manual records,
not payment processing. The repository does not store raw business-message text,
send Telegram messages, or connect to Telegram during tests. Live AI requests
are off by default and require an explicit runtime flag, a configured provider
key, exact-model provider rates, global and workspace monthly limits, and owner
review of the exact data for each request. The owner assistant can also
prepare a one-time availability window or manual income/expense entry; each
change requires a separate owner confirmation. The assistant can prepare a
general customer-message draft from one selected service after the owner
reviews the exact facts; the draft is only copied manually and is never sent
or saved by LUNA.

Requirements: Node.js 22.18 or newer and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The owner dashboard is served at `http://127.0.0.1:3000/` (or `/owner`) with
its CSS and browser script from the same server. The owner can copy a public
booking link from the services panel. Clients use `/booking?workspace=<slug>`
to submit a request and `/booking/revoke` to withdraw it with the private code
shown once after submission. Optional follow-up consent is separate from
booking consent, and `/booking/follow-up-opt-out` stops follow-up without
cancelling the booking. LUNA never sends client details to an AI provider or
follow-up messages automatically. The server listens on
`127.0.0.1:3000` by default. `GET /health` is available
without credentials. Telegram webhook and Mini App validation routes remain
unavailable until their environment values are set. `.env.example` documents
the private environment variable names; it contains no credentials and is not
loaded by the server. With no `DATABASE_URL`, the server uses the in-memory
adapter, keeps the initData validation route available, and disables login
because sessions would not persist. Set `DATABASE_URL` in the private process
environment for persistent login and workspace bootstrap.

Outside Telegram, the dashboard shows an instruction unless the browser already
has a valid owner session cookie. The full login and Mini App experience cannot
be previewed in an ordinary browser because it needs Telegram's signed
`initData`; do not add a demo login. A full local owner flow needs a private
PostgreSQL database with migrations applied and the private bot token configured,
then must be opened from the owner's Telegram Mini App. The automated tests use
synthetic signed data and do not connect to Telegram. See
[Mission 007](docs/MISSION-007.md) for dashboard behavior and preview limits.

## PostgreSQL setup

Create a private PostgreSQL database and make its connection string available
as `DATABASE_URL` to the current process. Do not put credentials in source
control or terminal transcripts. Then apply migrations before starting the
server:

```sh
pnpm db:migrate
pnpm start
```

`pnpm db:rollback` reverses exactly the latest migration. This drops the tables
created by that migration and their data, so back up a database before rolling
back. Re-run `pnpm db:migrate` to reapply it. Migration commands read only
`DATABASE_URL`; the server does not load `.env` files or run migrations on
startup.

The automated PostgreSQL repository tests use PGlite, an embedded PostgreSQL
WASM engine. They exercise migrations, SQL constraints, transactions and
parameterized queries with synthetic values; they are not a connection test
against an external PostgreSQL server. See [Mission 001](docs/MISSION-001.md)
for storage fields, test limits, and remaining integration blockers.

See [Mission 002](docs/MISSION-002.md) for owner login routes, cookie/session
behavior, private setup, threat limits, and local-only verification evidence.
See [Mission 003](docs/MISSION-003.md) for the public workspace slug, service
fields, owner and public API examples, migration rollback, and booking/privacy
limitations.
See [Mission 004](docs/MISSION-004.md) for client-submitted request consent and
revocation. See [Mission 005](docs/MISSION-005.md) for availability routes,
appointment state transitions, conflict handling, and its concurrency limits.
See [Mission 008](docs/MISSION-008.md) for the manual ledger schema, owner API,
validation rules, currency-separated summaries, and rollback behavior.
See [Mission 012](docs/MISSION-012.md) for mock-first AI campaign generation,
and [Mission 013](docs/MISSION-013.md) for reusable marketing profiles, saved
campaign history, owner feedback, workspace isolation, and deletion behavior.
See [Mission 014](docs/MISSION-014.md) for explicit, one-request use of helpful
saved campaigns as optional style examples. See [Mission 015](docs/MISSION-015.md)
for owner-selected promotion discounts with deterministic price calculation.
See [Mission 016](docs/MISSION-016.md) for optional owner-selected calendar
periods in campaigns with client-free availability facts.
See [Mission 017](docs/MISSION-017.md) for locally rendered branded campaign image cards.
See [Mission 018](docs/MISSION-018.md) for owner-reviewed campaign goal and audience ideas.
See [Mission 019](docs/MISSION-019.md) for the read-only owner business assistant and its provider-data review.
See [Mission 020](docs/MISSION-020.md) for on-device voice input to read-only assistant questions.
See [Mission 021](docs/MISSION-021.md) for the owner-reviewed assistant flow to prepare and separately confirm one-time calendar availability.
See [Mission 022](docs/MISSION-022.md) for assistant-prepared manual ledger entries, exact currency conversion, workspace isolation, and the separate save confirmation.
See [Mission 023](docs/MISSION-023.md) for on-device dictation of assistant questions, calendar commands, and ledger commands.
See [Mission 024](docs/MISSION-024.md) for owner-reviewed general customer-message drafts based only on selected service facts.
See [Mission 025](docs/MISSION-025.md) for the public booking form and booking consent. See [Mission 026](docs/MISSION-026.md) for optional follow-up consent, the owner contact list, opt-out, and 12-month contact deletion. See [Mission 027](docs/MISSION-027.md) for owner-reviewed AI return-visit drafts without sending client data to AI providers. See [Mission 028](docs/MISSION-028.md) for per-chat Telegram AI consent and owner-reviewed booking suggestions. See [Mission 029](docs/MISSION-029.md) for pre-call AI spend reservations, usage accounting, configuration names, and live-call limits.

Run the project checks with:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm check:browser
pnpm check:secrets
```

See [Mission 000](docs/MISSION-000.md) for initial official Telegram findings
and consent boundaries, [Mission 001](docs/MISSION-001.md) for PostgreSQL
foundation details, and [Mission 002](docs/MISSION-002.md) for owner sessions.
Mission [044](docs/MISSION-044.md) documents the repository credential scan
used by `pnpm check:secrets` and GitHub CI.
