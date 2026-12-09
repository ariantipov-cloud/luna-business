# Mission 035: reversible Telegram webhook lifecycle

## Outcome

The owner can disconnect the webhook only when Telegram still reports the exact
LUNA endpoint. The server refuses to delete an unknown destination, requires an
authenticated same-origin owner request, and asks for confirmation in the
dashboard. Removing the endpoint passes `drop_pending_updates: false`, so
Telegram's queued updates are retained. A webhook can be removed even if its
secret is no longer configured, which provides a recovery path for the bot.

Telegram documents `deleteWebhook` as the way to remove webhook delivery; the
optional pending-update flag drops queued events only when explicitly set true
([Telegram Bot API](https://core.telegram.org/bots/api)). LUNA leaves that flag
false. Disconnecting does not enable long polling, contact Telegram clients, or
change the AI chat feature flag.

## Verification

- Synthetic tests cover authorized disconnect, same-origin enforcement,
  refusal to remove another destination, secret-independent cleanup, and
  preservation of pending updates.
- No actual Telegram Bot API request, AI provider request, customer message,
  database change, production change, or live webhook modification was made.
- The actual webhook destination remains unverified until the owner inspects
  it from the authenticated dashboard.

## Rollback

Revert the disconnect route, controller operation, dashboard button and
confirmation, tests, and this document. No database migration is required.
