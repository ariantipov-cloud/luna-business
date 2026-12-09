# Mission 024 — Owner-reviewed customer-message drafts

Status: implemented and locally verified; CI and Railway Development deployment
verification pending.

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

The live provider test uses a local fetch stub and synthetic content. No
OpenAI/xAI request or customer communication was made. UI behavior was checked
by automated page/script assertions; microphone, clipboard permissions, and an
authenticated Telegram owner session were not tested manually.

## Rollback

Revert the message-draft assistant types and prompt, authenticated preview and
preparation route, owner interface and tests, and this mission documentation.
The mission adds no database migration, saved message history, or external
send integration.
