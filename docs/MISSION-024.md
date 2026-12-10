# Mission 024 — Owner-reviewed customer-message drafts

Status: implemented, locally verified, CI-passed, and deployed to Railway
Development.

## Outcome

The owner can prepare one short, general customer-message draft based on a
single active service. The owner selects one of four purposes, a tone, and a
language. LUNA does not accept a customer name, customer message, chat, booking,
appointment, or free-form client-specific prompt for this flow.

Before preparing a draft, the assistant displays the exact service title and
up to 300 characters of its description. The owner must approve those facts.
The request is bound to the signed-in workspace, provider, purpose, tone,
language, and selected service; changed facts invalidate the approval. The
result appears as editable text. It is not saved or sent, and copying requires
a separate owner action.

The live provider receives only the approved purpose, tone, language, and
selected service facts. Service prices, currencies, customer records, booking
details, appointment data, and chat messages are excluded. The model is asked
to produce one short JSON draft without prices, dates, contact details, links,
results, or guarantees. The server rejects malformed output and output that
contains numbers, currency symbols, common contact patterns, or links.

## Privacy and cost controls

- The local mock is the default. It creates a fixed template only after the
  owner reviews and approves the selected service facts, and makes no provider
  request.
- OpenAI or xAI/Grok can be selected only when the shared live-request setting
  is enabled and that provider has a configured key. A live request is made
  only after approval of the exact service facts; only the selected provider
  receives it.
- Provider requests set `store: false` to avoid persisting Responses API state
  for later retrieval. This is not a provider-wide zero-retention guarantee;
  see the provider retention limits in [DEVELOPMENT.md](DEVELOPMENT.md).
- Service records are loaded only from the signed-in owner's workspace. The
  API accepts no workspace selector and returns not found for another
  workspace's service ID.
- The server writes no draft to storage and adds no message-send, schedule, or
  publish route. LUNA does not contact a customer.
- API tests use a stub provider and synthetic services. No paid provider call,
  real customer data, Telegram message, or database change was used.

The owner should review service titles and descriptions before approving a live
request because existing owner-entered business fields are not independently
checked for every possible personal detail.

## Changed files

- `src/assistant.ts`: fixed request choices, bounded service facts, workspace
  and provider-bound review hash, deterministic mock, and strict draft parser.
- `src/marketing.ts`: prompt and selected-provider call with storage disabled.
- `src/app.ts`: authenticated tenant-scoped preview and draft route; no send or
  persistence behavior.
- `public/owner-dashboard.html` and `public/assistant-dashboard.js`: review,
  approval, draft display, and manual copy action.
- `public/owner-dashboard.js`: service list loading and form dirty-state/reset
  behavior.
- `test/assistant.test.ts` and `test/dashboard.test.ts`: parser, tenant,
  approval, provider, no-send, privacy, and interface checks.
- `README.md` and `docs/DEVELOPMENT.md`: product and mission index.

## Verification

Local checks:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (69 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS (Git printed only working-copy line-ending notices).
- Changed-file secret-pattern scan: PASS (0 matches).

Remote verification:

- GitHub Actions [CI run 33](https://github.com/ariantipov-cloud/luna-business/actions/runs/48212330640): PASS for commit `06009bc7a0e11e7db5f26fbd27ff26fc9a2707a0`.
- Railway Development [deployment `b1dc9899-7941-423a-9447-bf538ccacdb5`](https://railway.com/project/cd328378-8757-4d2a-bff6-dc2768805055/service/3e7f60e3-a42d-45c8-94c7-b27ad879a770?id=b1dc9899-7941-423a-9447-bf538ccacdb5&environmentId=b6694366-98d6-4be7-a2c7-2ddd3b1a0cb6): SUCCESS from `codex/owner-ai-assistant`, commit `06009bc`.
- `/health`, `/owner`, `/owner-dashboard.js`, `/assistant-dashboard.js`, `/ledger-dashboard.js`, and `/owner-dashboard.css` returned HTTP 200. The deployed page contains the draft form, and the served assistant script contains the approved draft route and manual copy action.
- An unauthenticated POST to the new route returned HTTP 503 because Railway Development has no `DATABASE_URL`, so the service cannot validate persistent owner sessions. Synthetic-session integration tests verify the route's authorization, workspace isolation, approvals, and provider behavior.

The live provider test uses a local fetch stub and synthetic content. No
OpenAI/xAI request or customer communication was made. UI behavior was checked
by automated page/script assertions; microphone, clipboard permissions, and an
authenticated Telegram owner session were not tested manually. Persistent
owner login still requires PostgreSQL and `TELEGRAM_BOT_TOKEN` in Railway
Development.

## Rollback

Revert the message-draft assistant types and prompt, authenticated preview and
preparation route, owner interface and tests, and this mission documentation.
The mission adds no database migration, saved message history, or external
send integration.
