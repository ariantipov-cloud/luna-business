# luna-business
Personal AI business office for independent professionals.

## Local foundation

This repository contains a synthetic-only Telegram foundation with optional
tenant-scoped PostgreSQL persistence, an authenticated Mini App owner session
flow, an owner-managed service catalog, consent-based pending booking requests,
and owner-managed availability with atomic appointment confirmation. It does
not store business message text, send messages, call AI APIs, or connect to
Telegram during tests.

Requirements: Node.js 22.18 or newer and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The server listens on `127.0.0.1:3000` by default. `GET /health` is available
without credentials. Telegram webhook and Mini App validation routes remain
unavailable until their environment values are set. `.env.example` documents
the private environment variable names; it contains no credentials and is not
loaded by the server. With no `DATABASE_URL`, the server uses the in-memory
adapter, keeps the initData validation route available, and disables login
because sessions would not persist. Set `DATABASE_URL` in the private process
environment for persistent login and workspace bootstrap.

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

Run the project checks with:

```sh
pnpm lint
pnpm typecheck
pnpm test
```

See [Mission 000](docs/MISSION-000.md) for initial official Telegram findings
and consent boundaries, [Mission 001](docs/MISSION-001.md) for PostgreSQL
foundation details, and [Mission 002](docs/MISSION-002.md) for owner sessions.
