# Mission 045 — Clarify Telegram Business connection states

## Scope

Make the difference between server webhook delivery and the Telegram Business
account link visible to an owner. Explain that refreshing status is read-only
and cannot create the missing link; the selected synthetic test chat must first
be connected or reconnected in Telegram.

## Outcome

The owner dashboard now describes the webhook as update delivery only and says
separately whether the Business account is linked to the workspace. When the
link is missing, the page gives the narrow reconnect steps and states that the
chat cannot be matched or analyzed until Telegram sends that link. The button
is labelled “Refresh status”; its setup step says what it checks.

## Verification

- `pnpm.cmd test test/dashboard.test.ts`: passed, 3 tests.
- `pnpm.cmd test`: passed, 111 tests.
- `pnpm.cmd check:browser`, `pnpm.cmd lint`, `pnpm.cmd typecheck`,
  `pnpm.cmd check:secrets`, and `git diff --check`: passed.
- No Telegram setting was changed, no Telegram message was sent, and no AI
  provider request or database migration was made for this mission.

## Limits

The dashboard cannot cause Telegram to send a Business account link. The owner
must reconnect only the selected synthetic test chat; until the workspace
mapping is confirmed, no live Telegram AI scenario can be validated.

## Rollback

Revert the Mission 045 dashboard copy, static assertions, and documentation
changes. No schema or external service change is required.
