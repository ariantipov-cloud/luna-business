# Mission 018 — Owner-reviewed campaign strategy ideas

Status: implemented, verified, and deployed to Railway `development`.

## Outcome

The owner can ask LUNA for three campaign ideas based on the saved business
profile and one or more selected active services. Each idea gives a title,
campaign goal, and audience. The owner reviews it, confirms replacement of
current form values, and can then use its goal and audience to prepare the
campaign draft.

Preview ideas are deterministic and use no provider. OpenAI and xAI/Grok use
the same selection already chosen for campaign generation. Live generation
requires the existing global live-request setting, a provider key, an owner
confirmation, and a matching hash of the previewed business facts. The live
request has a 700-token output cap and `store: false`.

## Data boundary

Only the workspace's saved business name, summary, default audience, brand
voice, marketing restrictions, and the owner's selected active service names
and descriptions are used. No price, discount, availability, appointment,
booking request, client, chat, or other workspace data enters the strategy
request. Tenant identity comes only from the authenticated session.

The response parser accepts exactly three bounded idea objects. The owner
reviews each suggestion before replacing the current campaign goal or
audience. Nothing is saved, published, or sent to customers by this feature.

## Changed files

- Strategy request/facts validation, mock ideas, provider adapter, and strict
  response parser: `src/marketing.ts`.
- Authenticated, tenant-scoped ideas endpoint and approval hash:
  `src/app.ts`.
- Suggestion UI, explicit live confirmation, and owner apply action:
  `public/owner-dashboard.html`, `public/owner-dashboard.js`, and
  `public/owner-dashboard.css`.
- Parser, provider-stub, tenant isolation, live-request gate, and dashboard
  asset tests: `test/marketing.test.ts` and `test/dashboard.test.ts`.

## Verification and limits

Local checks passed:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (56 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS.
- Changed-file secret-pattern scan: no matches.

Additional verification:

- GitHub CI run 21: PASS.
- Railway development deployment `5fda3126-6685-47ec-a13c-1aa438abf610` from
  feature commit `b5f26ef281168556de344084489df6ed59145fc3`: SUCCESS.
- Direct HTTP GET checks for `/health`, `/owner`, `/owner-dashboard.js`, and
  `/owner-dashboard.css`: all returned 200; the served dashboard script
  contains the campaign-ideas endpoint.
- `AI_LIVE_REQUESTS_ENABLED` was set to `false` before deployment. No real
  provider request or client-data processing was part of verification.

The HTTP check verifies the page and assets, not a signed-in production owner
session. Railway still needs persistent PostgreSQL and `TELEGRAM_BOT_TOKEN` for
the owner to sign in and use the dashboard.

This only suggests goal and audience; it does not analyze historical campaign
performance, choose discounts, or publish content. The product-wide AI
assistant, retention workflows, and consent-gated CRM assistance remain open.

## Rollback

Revert the strategy endpoint, provider method, dashboard controls, tests, and
this document. No schema or database migration is added.
