# Mission 021 — Assistant-prepared availability window

Status: implemented; local verification passed. Railway Development deployment pending.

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
disabled by default. No provider call or real calendar write is part of this
mission's validation.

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
