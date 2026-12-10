# Mission 019 — Read-only owner business assistant

Status: implemented, locally verified, CI-passed, and deployed to Railway `development`.

## Outcome

The owner dashboard has a text assistant for questions about active services
and a selected period in the manual income and expense ledger. LUNA classifies
the question into one of those read-only tools. Unsupported or ambiguous
questions are rejected without a provider call.

The assistant request uses the signed-in owner's workspace. It does not accept
a workspace or tenant selector. The application does not load client requests,
appointments, calendar records, contacts, or Telegram messages for this feature.
The raw question is used only to choose a supported tool; it is not included in
an OpenAI or xAI/Grok request and is not stored by this feature.

## Provider and data controls

- Mock preview is the default and makes no provider request.
- Before a live request, the owner sees the exact task, reply language, selected
  service catalog fields or currency-separated ledger totals, and confirms via
  an explicit checkbox and button.
- Approval is bound to the selected provider and a SHA-256 hash of the exact
  provider input. LUNA recomputes it before calling the provider and rejects
  stale facts.
- Service requests include at most 20 active services and at most 300
  characters of each description. The preview marks partial catalogs and
  shortened descriptions. Ledger requests include only period totals grouped
  by currency and income/expense kind; raw entries, descriptions, and categories
  are excluded.
- Live calls use the shared `AI_LIVE_REQUESTS_ENABLED` gate and the selected
  provider's existing key. Requests use `store: false`, a 700-token output cap,
  and the existing timeout. No request is made when live generation is disabled.
- AI output is displayed as commentary beside the owner-recorded workspace
  data. The assistant has no write tools and cannot edit, delete, save, publish,
  or send anything.
- AI commentary containing digits or currency symbols is rejected so numerical
  claims stay in the deterministic, owner-recorded facts displayed by LUNA.

The owner must review service titles and descriptions for private details before
approving a live request. The application does not independently verify those
owner-entered fields.

## Changed files

- Request classification, exact money formatting, bounded provider facts, and
  mock replies: `src/assistant.ts`.
- Authenticated, tenant-scoped query route and same-origin static asset:
  `src/app.ts`.
- Shared gated OpenAI/Grok assistant generation: `src/marketing.ts`.
- Owner dashboard panel and explicit provider review flow:
  `public/owner-dashboard.html`, `public/owner-dashboard.js`,
  `public/assistant-dashboard.js`, and `public/owner-dashboard.css`.
- Parser, data-boundary, provider, approval-hash, and UI checks:
  `test/assistant.test.ts` and `test/dashboard.test.ts`.

## Verification and limits

Local checks:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (62 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS.
- Changed-file secret scan: 13 files scanned, no matches.

The tests use synthetic services, ledger entries, and provider fetch stubs. They
do not make a paid API request or process real customer data. CI and deployment
results:

- GitHub Actions CI run 23: PASS for commit
  `70c51670b44f801cc58f6c49a70e1cb08838eca2`.
- Railway deployment `392fefe4-f557-42c8-a3d0-a6ec67638102`: SUCCESS from the
  same commit on `codex/owner-ai-assistant`.
- Direct HTTP checks for `/health`, `/owner`, `/owner-dashboard.js`, and
  `/assistant-dashboard.js`: all returned 200; the main dashboard script loads
  the assistant module and the module contains the assistant API route.
- `AI_LIVE_REQUESTS_ENABLED` was set to `false` before deployment and was not
  changed during the source switch. No paid API request was made. Railway's
  connected read access withholds variable values.

This first assistant stage is text-only and read-only. It supports only service
catalog and manual ledger-summary questions. Voice commands, writes requiring
confirmation, retention messages for opted-in clients, and consent-gated CRM
assistance remain future missions. Real owner login through Telegram still
requires a PostgreSQL service and `TELEGRAM_BOT_TOKEN` in Railway Development;
neither variable is present on the service.

## Rollback

Revert the assistant route, provider method, dashboard module and controls, and
this document. The mission adds no database migration or stored assistant
history.
