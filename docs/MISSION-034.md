# Mission 034: guarded Telegram webhook setup

## Outcome

The authenticated owner dashboard can inspect Telegram's current webhook and,
after an explicit confirmation, register the LUNA endpoint for Business updates.
Registration is refused if Telegram already points to a different URL. The
request sets only the four Business update types and explicitly preserves
pending updates. Bot tokens, webhook secrets, remote webhook URLs, and Telegram
API error details are never returned to the browser or logged by this feature.

The expected endpoint is built from the app's configured HTTPS base URL; on
Railway the server may use its generated `RAILWAY_PUBLIC_DOMAIN`. Setup is a
manual owner action and requires an authenticated same-origin request. Checking
status is read-only. Registration does not enable chat AI, analyze a message,
send a reply, or change bookings. Business-chat AI stays disabled until an
isolated synthetic Telegram Business chat passes end-to-end validation.

## Verification

- Synthetic tests verify webhook status and registration, owner authentication,
  same-origin protection, refusal to replace a different destination, and
  preservation of queued updates.
- `pnpm.cmd test`: 99 passed, 0 failed.
- `pnpm.cmd typecheck`, `pnpm.cmd lint`, and `pnpm.cmd check:browser`: passed.
- `git diff --check`: passed.
- No Telegram Bot API request, AI provider request, customer message, database
  change, Railway setting, webhook registration, or production change was made
  by this mission.

## Known limitation

The Development webhook secret is not yet configured in Railway. The owner
dashboard will report this and keep registration disabled. A real Telegram
Business connection and synthetic end-to-end test remain outstanding.

## Rollback

Revert the owner webhook routes, controller module, dashboard controls, tests,
and this documentation. No database migration or external webhook change is
required.
