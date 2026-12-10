# Mission 039: Telegram Business setup guidance

## Outcome

The owner dashboard now shows a compact setup checklist beside the Telegram
Business connection controls. It covers BotFather Secretary Mode, connecting
the bot from Telegram Business, limiting access to selected chats, keeping
reply and other permissions disabled for suggestion-only use, and checking
the webhook before registration.

The guidance says that webhook registration routes Business updates to LUNA,
but does not enable AI or send replies. The existing guarded connection
controls and per-chat consent remain unchanged.

## Verification

- The dashboard asset test verifies the setup checklist and its privacy and
  least-privilege instructions are served.
- Full suite: 107 passed, 0 failed.
- `pnpm.cmd typecheck`, `pnpm.cmd lint`, `pnpm.cmd check:browser`, and
  `git diff --check`: passed.
- No Telegram Bot API call, webhook change, AI provider request, customer
  message, database migration, or deployment was performed for this mission.

## Limits

The checklist does not verify a user's BotFather or Telegram Business settings.
An isolated synthetic Telegram chat and the guarded Development webhook
connection still require owner-side setup before live message validation.

## Rollback

Remove the setup checklist, its small CSS rules and dashboard assertions, and
this mission entry. No backend, database, or external service state changes.
