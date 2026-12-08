# Mission 002 — Authenticated owner sessions

## Status and official Telegram support

The local implementation now accepts verified Mini App initData for owner
login, creates or finds a workspace, and issues a server-managed PostgreSQL
session. No live Telegram account or external database was used.

The current official [Telegram Mini Apps documentation](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app),
checked on 2026-12-08,
says to send `Telegram.WebApp.initData` to the backend for validation, warns
that `initDataUnsafe` must not be trusted, documents the bot-token HMAC-SHA-256
check, and recommends checking `auth_date` to reject outdated data. Telegram
does not set this project's freshness values. The local validator allows five
minutes of age and 30 seconds of future skew. HMAC verification completes
before the implementation reads the Telegram user ID.

## Local behavior

- `POST /api/mini-app/login` accepts `initData`, verifies its signature and
  freshness, then creates or reuses the workspace bound to that verified
  Telegram user. Browser-supplied workspace/tenant fields are ignored.
- Workspace IDs are generated from 32 cryptographically random bytes. Owner
  binding and session issuance happen in one repository transaction; a
  concurrent first login retries after the winning owner binding commits.
- `owner_sessions` stores only the lowercase SHA-256 hash of a 32-byte random
  cookie token. The row binds the verified owner and workspace, records expiry,
  and supports revocation. The browser receives no token or workspace ID in the
  JSON response.
- The host-only `luna_session` cookie has `Path=/`, `HttpOnly`,
  `SameSite=Strict`, and a seven-day `Max-Age`. It has no `Domain` attribute.
  The server adds `Secure` when `NODE_ENV=production`.
- `GET /api/mini-app/session` returns only `{ "authenticated": true }` for a
  live session. `POST /api/mini-app/logout` revokes the current session and
  clears the cookie.
- The existing `POST /api/mini-app/validate` remains a validation-only route.
  It does not create a workspace or session.

## Private local setup

Use Node.js 22.18 or newer and pnpm 11.25.0. Install dependencies, create a
private PostgreSQL database, and provide `DATABASE_URL` and
`TELEGRAM_BOT_TOKEN` to the process environment. `TELEGRAM_BOT_USERNAME` is
used by public deep-link parsing. The server and migration command do not load
`.env` files. Keep these values in a private environment; never place live
values in source, fixtures, shell transcripts, or tests.

Apply migrations before starting the server:

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm start
```

Without `DATABASE_URL`, the server uses its synthetic in-memory repository.
The initData validation-only route can still be used, but owner login is
disabled because in-memory sessions would not survive restart. For production,
serve only over HTTPS and set `NODE_ENV=production` so session cookies include
`Secure`. Rollback with `pnpm db:rollback`; migration 0002 rollback drops all
owner session rows.

## Threat limits

- The five-minute initData window limits stale payload use, but there is no
  one-time replay store or login rate limiter. A fresh signed payload can be
  replayed during that window to create another session for the same owner.
- Logout revokes only the presented session. Expired and revoked rows remain in
  PostgreSQL; no cleanup job or retention policy is implemented.
- The cookie is a bearer credential. `HttpOnly`, `SameSite=Strict`, and
  production `Secure` reduce exposure, but do not protect a compromised client
  or server. The bot token and database must remain private.
- This work does not implement account recovery, session listing, device
  management, consent, deletion workflows, or business-message processing.

## Local verification and limits

Automated tests use synthetic signed initData and PGlite, an embedded
PostgreSQL WASM engine. They cover unsigned, tampered, and stale login rejection
without workspace creation; first and repeat login; owner isolation even when
the browser submits another workspace ID; stored token hashes; cookie flags;
session expiry; and logout revocation. This verifies local HTTP behavior and
repository SQL against PGlite, not an external PostgreSQL service or Telegram's
Mini App client.

No live Telegram account was tested because this work is constrained to
synthetic identities; private Telegram credentials were not inspected or used.
The official documentation supports the initData verification
method; it does not establish that a live Telegram client or this deployment
has been exercised. No customer data, paid service, Railway resource, or
deployment was used.

## Rollback

Revert this worktree change and apply `pnpm db:rollback` to remove migration
0002. The rollback deletes session records. It does not alter migration 0001's
workspace and owner-binding rows.
