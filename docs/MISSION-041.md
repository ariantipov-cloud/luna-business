# Mission 041 — shared AI budget across providers

## Outcome

Added a database-backed regression test proving that the global monthly AI
limit aggregates reservations across both providers and separate workspaces.
An OpenAI reservation that fits on its own causes a later xAI reservation to
be rejected before provider dispatch when their combined worst-case amount
would exceed the global cap. Both workspaces remain below their separate
workspace limits in the scenario.

The Railway Development service's global limit is configured outside this
public repository. No provider request was made and API spend for this mission
is $0.

## Verification

- PostgreSQL/PGlite regression test: passed; verifies the shared OpenAI/xAI
  cap across separate workspaces and confirms rejection occurs before a second
  reservation is recorded.
- Full suite: 108 passed, 0 failed.
- `pnpm.cmd lint`: passed.
- `pnpm.cmd typecheck`: passed.
- `pnpm.cmd check:browser`: passed.
- `git diff --check`: passed (Git emitted only line-ending normalization
  warnings for the Windows working copy).

## Limits

The test proves local transactional accounting behavior; it does not replace
reconciliation with provider invoices or the isolated Telegram end-to-end test.

## Rollback

Remove the regression test and this mission record. No runtime code, database
migration, customer data, external message, or provider call is changed.
