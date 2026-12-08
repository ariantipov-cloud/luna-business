# Mission 015 — Deterministic campaign promotion prices

## Scope and behavior

The owner may optionally choose an integer discount percentage from 1 through
99 while preparing a campaign. LUNA computes the promotional price for each
selected service from the catalog price in integer minor currency units. The
live-request confirmation displays both regular and exact computed prices
before the provider request. The AI must preserve them and may not invent
another discount or offer term.

Without a discount, campaign generation stays unchanged. Preview output shows
the same computed price facts without calling a provider. Saved campaigns keep
the exact prices in their brief, so copying and later review refer to the values
used at generation time.

The calculation uses integer arithmetic with half-up rounding to the currency's
minor unit. If a price cannot be safely calculated, campaign generation stops;
it does not silently substitute the regular price. The calculation does not
alter catalog prices, create a ledger entry, or claim that the promotion was
published or booked.

## Changed files

- Optional discount parsing, safe integer calculation, prompt facts, and mock
  preview: `src/marketing.ts`.
- Catalog-based price calculation in the authenticated generation route:
  `src/app.ts`.
- Optional discount input and calculated-price disclosure:
  `public/owner-dashboard.html` and `public/owner-dashboard.js`.
- Parser, rounding, preview, and authenticated API coverage:
  `test/marketing.test.ts`.
- Product concept and mission index: `docs/PRODUCT.md`, `README.md`, and
  `docs/DEVELOPMENT.md`.

## Privacy and provider behavior

The discount percentage is supplied by the owner. Regular and calculated
prices come from that owner's selected services only. Existing owner-session
tenant isolation, provider selection, explicit live confirmation, and
`AI_LIVE_REQUESTS_ENABLED` controls still apply. Mock mode makes no provider
request. No customer data is included.

## Verification and limits

Local verification used synthetic prices and provider stubs only:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (49 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS.

Railway development deployment from `codex/marketing-promotion-math` completed
successfully as deployment `0bb0408b-f419-46a9-89b3-3179d675af9a` (commit
`7eb992ff5c7f8a350e0f1c0bbdf518116089a9bc`). `GET /health` returned HTTP 200
with `{"status":"ok","mode":"synthetic-foundation"}`. The environment has
`AI_LIVE_REQUESTS_ENABLED=false`; the OpenAI and xAI key names are present in
Railway but their values remain hidden from this verification. No OpenAI or
xAI API calls, production migration, Telegram connection, or customer-data
processing were performed. A database and Telegram bot token are not configured
in this environment, so persistent owner login is unavailable.

## Rollback

This mission adds no schema migration. Reverting the code removes the optional
discount input and price calculation; catalog prices and saved campaign rows
remain unchanged.
