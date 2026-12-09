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
- A random webhook secret was generated in memory and stored only in Railway
  Development; its value was not displayed or added to the repository.
- No Telegram Bot API request, AI provider request, customer message, database
  change, Telegram webhook modification, or production change was made by this
  mission. Existing Telegram webhook state was not queried, so its actual
  destination must be checked in the authenticated owner dashboard.

## Known limitation

The Development webhook secret is configured. This mission did not register or
delete a Telegram webhook, but any pre-existing Bot API registration was not
checked. The owner must inspect the live destination in the dashboard before
deciding whether to connect or disconnect. A real synthetic end-to-end test
remains outstanding.

## Rollback

Revert the owner webhook routes, controller module, dashboard controls, tests,
and this documentation. No database migration or external webhook change is
required.
