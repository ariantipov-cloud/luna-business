# Mission 001 — Tenant-scoped PostgreSQL persistence

## Scope and status

This mission adds asynchronous workspace, Telegram owner binding, business
connection, and processed-update repositories. PostgreSQL is selected when the
private `DATABASE_URL` process variable is set. Without it, the application
uses the in-memory adapter for synthetic local work.

Incoming webhook bodies are parsed only to route supported event metadata. The
database stores workspace IDs, Telegram owner IDs, business connection IDs,
the connection enabled flag, update IDs, supported event types, and timestamps.
It has no columns for message text, media, chat IDs, contact details, or webhook
bodies. Processed update keys are retained indefinitely in this version; a
reviewed retention and cleanup policy is still needed before production use.

## Database invariants and routing

- `telegram_owner_bindings.telegram_user_id` is a primary key, so one Telegram
  owner cannot be bound to multiple workspaces.
- `business_connections.connection_id` is a primary key, and the composite
  owner/workspace foreign key ensures each connection maps to its bound owner
  and workspace. The repository refuses cross-workspace reassignment.
- `processed_updates.update_id` is a primary key. The current schema assumes a
  single Telegram bot identity per database.
- Update claiming, connection enable/disable, route lookup, and the processed
  key are handled in one transaction. A duplicate returns `duplicate`. An
  unmapped or rejected event removes its provisional key before commit. A
  storage exception rolls the transaction back and returns a server error.
- The memory adapter mirrors these rules for fast tests. It is not durable.

## Setup and migrations

Install Node.js 22.18 or newer and pnpm 11.25.0, then install locked
dependencies with `pnpm install --frozen-lockfile`. Create a private PostgreSQL
database and expose its connection string as `DATABASE_URL` in the process
environment. The app and migration commands do not load `.env` files, and no
connection value belongs in this repository.

Apply all pending migrations before starting the server:

```sh
pnpm db:migrate
pnpm start
```

Migrations are in `migrations/` and are tracked in `schema_migrations`. Applying
them again is safe. `pnpm db:rollback` reverses exactly the latest migration.
The current rollback drops the tables created by migration 0001, including
their data. Back up any database before rollback. Reapply with `pnpm db:migrate`.
The server intentionally does not apply migrations on startup.

## Telegram support and local test evidence

The current official [Telegram Bot API reference](https://core.telegram.org/bots/api)
describes `update_id` as the update's unique identifier and says it is useful
for ignoring repeated updates. It also documents retrying unsuccessful webhook
deliveries and the `business_connection_id` used by business message objects.
These documented identifiers support the routing and idempotency design; they
do not establish that this service has received a live Telegram update.

Automated repository and migration tests use PGlite, an embedded PostgreSQL
WASM engine. They use only synthetic identifiers and cover migration apply,
rollback and reapply, owner/connection isolation, deduplication after creating
a new repository instance, disabled connections, and transaction rollback
after an injected storage error. The local HTTP, initData, webhook-secret and
booking-link tests remain fixture-only. This is local embedded PostgreSQL test
evidence, not a network connection or integration test against an external
PostgreSQL server. No Telegram account, webhook, customer data, AI API, or
deployment is used.

## Limitations and next work

- No authenticated workflow currently creates and binds workspaces for real
  owners. The database foundation alone does not authorize production use.
- No external PostgreSQL server or managed database was configured or tested.
  Server TLS settings, provider-specific connection behavior, backups, pooling
  limits, monitoring, and operational migration review remain unverified.
- Processed update IDs have no retention cleanup and will accumulate. The
  current global update key assumes one bot per database; multi-bot operation
  would need a bot namespace in the unique key.
- The migration rollback intentionally drops persisted identity mappings and
  processed keys; it must not be treated as a harmless production downgrade.
- No consent registry, privacy policy, deletion workflow, durable audit trail,
  or actual business processing is implemented.

No paid service, live Telegram test, Railway resource, or deployment was used.
