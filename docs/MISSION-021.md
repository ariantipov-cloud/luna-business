# Mission 021 — Assistant-prepared availability window

Status: implemented, locally verified, CI-passed, and deployed to Railway Development.

## Outcome

The owner assistant can prepare one one-time availability window from an owner
command. The existing workspace calendar changes only after the owner reviews
the exact proposed start and end values and confirms the save in a separate
step. The feature creates an availability window; it does not create or modify
an appointment, reserve a customer, or send a message.

## Provider and confirmation flow

- Mock is selected by default. It makes no provider request and only accepts an
  explicit date, start time, end time, and numeric UTC offset.
- OpenAI and xAI/Grok are available only when the shared live-request switch is
  enabled and that provider has a configured key.
- Before a live request, the owner sees the exact command and chooses to send
  it. A provider-bound SHA-256 hash prevents a changed command or provider from
  using that review.
- The provider receives only the task, response language, and exact owner
  command. LUNA does not load client, chat, booking, or appointment records for
  this feature. The owner is told not to include personal or customer details
  and must review the command before sending it.
- Responses must be strict JSON with exactly one valid time window or a
  `needs_details` result. The provider request disables storage and caps output
  at 400 tokens.
- A second, explicit owner confirmation is required before the tenant-scoped
  repository transaction creates the availability window. Its confirmation
  hash binds the normalized time range to the signed-in workspace.
- Inputs, provider outputs, and confirmation drafts are not persisted as
  assistant history. No database migration is added.

## Verification

Automated tests use only synthetic owners, workspaces, schedule commands, and a
stubbed provider response. No paid provider request or real client data was
used. Local verification passed:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (64 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS (Git reported only existing working-copy line-ending
  notices; no whitespace errors).

Live OpenAI/xAI behavior, a real Railway PostgreSQL connection, and owner
interaction in Telegram are not verified by these tests. Live requests remain
disabled (`AI_LIVE_REQUESTS_ENABLED=false`). No provider call or real calendar
write was part of this mission's validation. The Railway Development service
has both key variable names (`OPENAI_API_KEY`, `XAI_API_KEY`); the key values
remain hidden. Its current configuration still lacks `DATABASE_URL` and
`TELEGRAM_BOT_TOKEN`, so a real persistent owner session is not ready.

## Deployment verification

- GitHub Actions [CI run 27](https://github.com/ariantipov-cloud/luna-business/actions/runs/48204153522): PASS for commit `9d21713349fabb426abd97c2403dc706bb51461a`.
- Railway Development deployment [`531a80bd-ae19-4630-92b6-488a12156b9b`](https://railway.com/project/cd328378-8757-4d2a-bff6-dc2768805055/service/3e7f60e3-a42d-45c8-94c7-b27ad879a770?id=531a80bd-ae19-4630-92b6-488a12156b9b&environmentId=b6694366-98d6-4be7-a2c7-2ddd3b1a0cb6): SUCCESS from branch `codex/owner-ai-assistant`, commit `9d21713`.
- The Development endpoints `/health`, `/owner`, `/owner-dashboard.js`, `/assistant-dashboard.js`, and `/owner-dashboard.css` returned HTTP 200. The deployed assistant script contains the availability review and confirmation flow.

## Changed files

- `src/assistant.ts`: command, output, PII-pattern, and workspace-bound hash
  parsing.
- `src/marketing.ts`: strict provider prompt and private Responses request.
- `src/app.ts`: authenticated provider-review and separately confirmed,
  tenant-scoped write routes.
- `public/assistant-dashboard.js`, `public/owner-dashboard.js`,
  `public/owner-dashboard.html`, `public/owner-dashboard.css`: owner review,
  mock preview, separate save confirmation, reset, and calendar refresh.
- `test/assistant.test.ts`, `test/dashboard.test.ts`: synthetic route,
  parser, privacy, tenant-isolation, and UI assertions.
- `README.md`, `docs/DEVELOPMENT.md`: feature and plan index.

## Limits and rollback

The command checker blocks common email, phone, handle, and customer-reference
patterns. It cannot identify every possible personal name in free-form text;
the owner must inspect the exact command. The model can still return a wrong
time window, so the final screen displays the exact values and requires a
separate save confirmation.

Rollback by reverting the assistant availability routes, command parser and
provider adapter, dashboard section and event handlers, associated tests, and
this mission documentation. No schema or Railway resource change is required.
