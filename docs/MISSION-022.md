# Mission 022 — Assistant-prepared manual ledger entry

Status: implemented, locally verified, CI-passed, and deployed to Railway Development.

## Outcome

The owner assistant can prepare one manual income or expense entry from an
owner command. It uses the existing ledger's exact integer minor units and
supported currency validation. The row is created only after the owner reviews
the complete entry and confirms the save in a separate step.

The entry remains a manual owner record. It does not verify that a payment
occurred, process a payment, confirm a booking, or give financial or tax advice.

## Provider and confirmation flow

- Mock is selected by default and makes no provider request. It accepts an
  explicit kind, decimal amount, currency, exact business date, and category;
  the description is optional.
- OpenAI and xAI/Grok are available only when the shared live-request switch is
  enabled and that provider has a configured key.
- Before a live request, the owner sees the exact command and chooses to send
  it. A provider-bound SHA-256 hash prevents a changed command or provider from
  using that review.
- The provider receives only the task, response language, and owner command.
  The feature does not load client, chat, booking, or appointment records.
  Common direct contact patterns and customer-reference terms are blocked;
  the owner is also asked to remove personal details and review the exact
  command before sending it.
- Provider output must be strict JSON with either a complete entry or
  `needs_details`. The server validates each field and converts the decimal
  string to currency-specific minor units using integer arithmetic. Live
  requests use `store: false` and a 400-token output cap.
- A separate owner confirmation is required before a tenant-scoped repository
  transaction creates the ledger entry. The confirmation hash binds all
  normalized fields to the signed-in workspace.
- Commands, provider responses, and confirmation drafts are not persisted as
  assistant history. No database migration is added.

## Verification

Automated checks use only synthetic workspaces, owners, ledger commands, and a
stubbed provider response. They make no paid provider requests and do not use
real financial or customer data. Local verification passed:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (66 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS (Git reported only existing working-copy line-ending
  notices; no whitespace errors).

Remote verification:

- GitHub Actions [CI run 29](https://github.com/ariantipov-cloud/luna-business/actions/runs/48207012986): PASS for commit `f1ae82f27c00c992d899db250f4437cfce449285`.
- Railway Development deployment [`c12db820-415e-4b5b-8927-0ea680560403`](https://railway.com/project/cd328378-8757-4d2a-bff6-dc2768805055/service/3e7f60e3-a42d-45c8-94c7-b27ad879a770?id=c12db820-415e-4b5b-8927-0ea680560403&environmentId=b6694366-98d6-4be7-a2c7-2ddd3b1a0cb6): SUCCESS from `codex/owner-ai-assistant`, commit `f1ae82f`.
- `/health`, `/owner`, `/owner-dashboard.js`, `/assistant-dashboard.js`,
  `/ledger-dashboard.js`, and `/owner-dashboard.css` returned HTTP 200. The
  served owner page contains the new ledger-entry form, and the assistant
  script contains the confirmation route.

Live OpenAI/xAI behavior, a real Railway PostgreSQL connection, and owner
interaction in Telegram are not verified by automated tests. Live requests
remain disabled (`AI_LIVE_REQUESTS_ENABLED=false`); the provider key names are
configured in Development but their values remain hidden. No paid provider
request was made. Persistent owner login and calendar/ledger writes still need
`DATABASE_URL` and `TELEGRAM_BOT_TOKEN` in Development.

## Changed files

- `src/ledger.ts`: exact decimal-to-minor-unit parsing for model output.
- `src/assistant.ts`: command parsing, PII-pattern checks, strict output
  validation, and workspace-bound approval hashes.
- `src/marketing.ts`: one-task provider prompt and private Responses request.
- `src/app.ts`: authenticated preview, selected-provider request, and separate
  tenant-scoped confirmation routes.
- `public/assistant-dashboard.js`, `public/owner-dashboard.js`,
  `public/owner-dashboard.html`: command review,
  exact entry preview, explicit confirmation, reset, and ledger refresh.
- `test/assistant.test.ts`, `test/ledger.test.ts`, `test/dashboard.test.ts`:
  synthetic parser, amount conversion, provider, confirmation, privacy,
  tenant-isolation, and UI checks.
- `README.md`, `docs/DEVELOPMENT.md`: feature and plan index.

## Limits and rollback

The text filter catches common email, phone, handle, and customer-reference
patterns, but cannot identify every possible personal name in free-form text.
The owner must inspect the command before any live request. AI can misinterpret
an instruction, so the exact amount, kind, currency, category, description,
and date are shown before the separate save confirmation.

Rollback by reverting the assistant ledger-entry routes, amount parser and
provider adapter, dashboard controls, associated tests, and this mission
documentation. No schema or Railway resource change is required.
