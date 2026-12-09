# Mission 029: AI spend reservation and usage accounting

## Purpose

Protect the active AI vertical before any paid request by reserving a
conservative cost estimate for the bounded request against both a global
monthly limit and the shared workspace monthly limit. OpenAI remains the
primary selectable provider; xAI/Grok is an alternative. One request is sent
to one selected provider.

## Implemented in the local working tree

- Adds PostgreSQL migration `0011_ai_usage_budget` for monthly global and
  per-workspace counters and request events. Events record provider, exact
  model, feature, hashed idempotency key, token counts, estimated cost, and
  status; they do not store prompts or client messages.
- Reserves before contacting a provider. Unknown configuration, mismatched
  model pricing, database failure, repeated request key, or exhausted cap
  prevents the call.
- Requires explicit monthly global/workspace budgets and exact-model input,
  output, and fixed per-request cost settings for both providers. Costs are
  stored in integer micro-USD to avoid floating-point budget comparisons.
- Settles completed calls using provider-reported token counts. A timeout,
  malformed result, provider failure, or missing usage is conservatively
  counted at the reservation amount. There are no automatic paid retries.
- Adds an authenticated workspace-usage summary to the existing marketing
  status endpoint and disables live provider choices until the spend guard is
  configured.
- Returns stable AI error codes to the owner UI, which distinguishes stale
  previews, disabled live access, budget limits, duplicate attempts, accounting
  outages, and provider failures that may have incurred a charge.
- Stores an opaque idempotency UUID in tab-scoped `sessionStorage`, keyed by a
  SHA-256 hash of the route and request body. The request body, owner session,
  client information, and provider key are never stored. A page refresh in the
  same tab reuses the UUID after a lost network response; any received HTTP
  response ends the attempt and clears the UUID, so an owner-initiated retry
  gets a new budget reservation. Closing the tab also removes the session-
  scoped storage. If storage is unavailable, same-page retries use memory only.
- Refuses to roll back migration `0011` after any usage event exists.

## Configuration and release boundary

`.env.example` leaves both monthly budgets blank, so it does not enable paid
requests. It includes verified standard public rates for the selected exact
models as of 2026-12-09: GPT-6 Luna at $0.10/$0.50 per million input/output
tokens and Grok 4.7 at $2/$6 per million tokens for the global endpoint and
short context. These standard rates conservatively count cached input at the
uncached rate; the configured request body limit keeps prompts below xAI's
long-context threshold. Live calls remain off by default. Configure only
through a protected runtime environment; never put secrets in chat or source
control. Before enabling a provider, recheck the provider's current price for
the exact deployed model and endpoint, then set an owner-approved monthly
limit. Current provider price references:
[OpenAI API pricing](https://developers.openai.com/api/docs/pricing) and
[xAI API pricing](https://docs.x.ai/developers/pricing).

These records produce an estimate, not a guaranteed financial ceiling or
provider-invoice reconciliation; actual provider billing may differ from
configured rates or returned token counts. The
same workspace cap currently applies to all workspaces; individual caps and
an aggregate Super Admin cost view are future commercial-administration work.
Changing any budget or price within an active month blocks calls under the
previous policy until the next month, preventing mixed-rate accounting.

No production migration, Railway configuration change, live provider API
request, or paid smoke test was performed. Commit `96318a4` was deployed to
Railway `development`; `/health` returned HTTP 200 with
`mode: synthetic-foundation`. That environment has no `DATABASE_URL` or
PostgreSQL service, and has no model prices or monthly budget settings. The
request guard therefore blocks live AI before contacting either provider.
Persistent usage reservations and owner sessions are not active in that
environment. Do not enable paid calls until the database is provisioned and
migrated and the owner has supplied a spend limit through protected
configuration and accepted the rate basis.

## Verification and rollback

Automated tests use synthetic rates, workspaces, and mocked providers. They
verify reservations, cap enforcement, workspace separation, idempotency across
page refresh, uncertain-call charging, migration constraints, and refusal to
drop recorded usage. They do not verify external provider billing or
production database locking. The current local working tree passed:

- `pnpm.cmd test`: 85 tests passed, 0 failed.
- `pnpm.cmd typecheck`: passed.
- `pnpm.cmd lint`: passed.
- `pnpm.cmd check:browser`: passed.
- Focused marketing tests: 12 passed, 0 failed. They verify that all seven AI
  features fail closed for both providers when the spend controller is absent.
- Focused idempotency and dashboard tests: 7 passed, 0 failed. They verify
  every owner-facing AI request path, exclude separate confirmation paths,
  start a fresh attempt after an HTTP response, and keep the same key after a
  network interruption.
- Focused API-error, idempotency, dashboard, assistant, and marketing tests:
  35 passed, 0 failed, including safe HTTP error-code parsing and the matching
  provider/budget messages shown to owners.

No provider API call or spend occurred. The usage migration can be rolled back
only before its event table contains data; once live accounting begins, roll
forward with a compatible migration instead of deleting the ledger.
