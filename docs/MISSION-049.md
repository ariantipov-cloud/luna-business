# Mission 049: Order Telegram Business connection setup safely

## Scope

Make the first-time Business-chat setup sequence explicit so LUNA binds the
Telegram owner account to the workspace before Telegram sends its
`business_connection` update.

## Outcome

The owner checklist now instructs the owner to open LUNA with the same Telegram
account first, wait for the dashboard to load, and then connect the bot to only
the selected synthetic test chat. If the account link is still missing, the
checklist says to reconnect only that test chat and refresh status. Least-
privilege guidance remains explicit: no Reply to Messages or other permissions.

This is an onboarding guard, not a backend queue for early connection updates.
If Telegram sends the update before the workspace owner identity is bound, the
server continues to fail closed and the owner must reconnect the selected test
chat.

## Verification

- `pnpm.cmd test -- test/dashboard.test.ts`: passed (3 tests).
- `pnpm.cmd test`: passed (121 tests, 0 failed).
- `pnpm.cmd lint`: passed.
- `pnpm.cmd typecheck`: passed.
- `pnpm.cmd check:browser`: passed.
- `pnpm.cmd check:secrets`: passed.
- `git diff --check`: passed before this verification note was finalized.
- No Telegram API call, AI provider request, message, database migration, or
  runtime configuration change is part of this mission.

## Rollback

Restore the previous Telegram Business checklist and its dashboard assertions.
No server or database behavior changes.
