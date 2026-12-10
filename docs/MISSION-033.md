# Mission 033: Telegram webhook readiness reporting

## Outcome

The authenticated owner status endpoint now reports whether the server has a
Telegram webhook secret configured. It returns only a boolean and never the
secret value. The owner dashboard explains when this required security setting
is absent, so the owner can see why chat consent cannot be received.

Secret presence does not prove that Telegram has registered the webhook URL.
Business-chat AI remains behind its separate disabled flag until webhook setup
and an end-to-end test with a dedicated synthetic Telegram Business account.

## Verification

- The synthetic status test verifies both missing and configured webhook
  secrets.
- `pnpm.cmd test`: 92 passed, 0 failed.
- `pnpm.cmd typecheck`: passed.
- `pnpm.cmd lint`: passed.
- `pnpm.cmd check:browser`: passed.
- No paid provider request, customer data, Telegram message, database change,
  or production change was used.

## Rollback

Remove the boolean from the authenticated status response, revert the dashboard
message, and remove the corresponding status assertions. No database migration
or secret value is stored by this mission.
