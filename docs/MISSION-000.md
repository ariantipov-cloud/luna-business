# Mission 000 — Telegram feasibility and local foundation

Status: local foundation implemented; no Telegram account was connected and no deployment was performed.
This document records the state at the close of Mission 000. Tenant-scoped persistence added later is described in [Mission 001](MISSION-001.md).
Research checked: 2026-12-08 against the official Telegram pages linked below.

## Supported by official Telegram documentation

### Business connection and management

- Telegram documents Business bots (Secretary Mode) as bots a business account owner may connect at their discretion. The owner chooses which private chats are in scope. The current connected-bot schema represents recipient scope across existing or new chats, contacts or non-contacts, with selected include/exclude lists. Telegram documents one connected business bot per user account; connection does not require Premium. A business bot must be eligible for Business use.
- Telegram's Bot Features guide says to enable Secretary Mode through @BotFather, handle `business_connection` updates, and process the Bot API's `business_message`, `edited_business_message`, and `deleted_business_messages` updates. The owner sees a “Manage Bot” quick action in managed chats; it opens the bot with `/start bizChat<user_chat_id>`. Connected bot settings can be changed, paused per chat, or disconnected by the owner. Exact in-app setting labels can change by client version.
- Business rights are explicit. They include `can_reply` (send/edit in private chats with an incoming message in the last 24 hours), `can_read_messages` (mark incoming private messages as read), separate delete rights, business-profile edit rights, gift/Stars rights, and story management. The prototype requests no rights and does not send, edit, read, delete, or manage business-account data.

### Updates, history, and reply limits

- The Bot API exposes business-connection updates plus new, edited, and deleted business-message updates. Business message objects carry a `business_connection_id`; deleted-message updates carry the same connection identifier. Webhooks can filter `allowed_updates` and can be protected with `secret_token`, delivered in the `X-Telegram-Bot-Api-Secret-Token` header.
- Telegram says Bot API updates are kept for no longer than 24 hours. `update_id` is unique and documented for ignoring repeated updates and restoring order. This prototype uses a bounded in-memory set only; production deduplication must be durable.
- The Bot API reference consulted documents update delivery and `readBusinessMessage` (marking a message as read), but no Bot API method for listing historical business-chat messages. The connected-business-bots page describes new/edit/delete updates and warns that a bot cannot receive old messages sent before the bot was logged into the session. Do not rely on historical backfill.
- `can_reply` is limited to private chats with an incoming message in the previous 24 hours. General Telegram send limits and the recipient's permission to contact a bot still apply to bot messages; this prototype contains no send method.

### Mini Apps and booking links

- Telegram supports Mini Apps launched from bot menu buttons and documented `t.me` direct links. A `startapp` value is passed to the Mini App as a start parameter. The direct-link Mini App documentation says that this launch mode does not give the Mini App access to chat messages and does not let it send messages on the user's behalf.
- Telegram says to send `Telegram.WebApp.initData` to the backend and validate it there. The bot-token scheme builds a sorted data-check string and verifies an HMAC-SHA-256 using the bot token and `WebAppData`. Telegram also recommends checking `auth_date` to reject outdated data. `initDataUnsafe` must not be trusted.
- The local booking-link parser accepts only HTTPS `t.me` links for the configured bot, an optional app short name, one `startapp=booking_<safe-id>` parameter, and a restricted booking identifier. Parsing a link does not authorize access to a booking; a future lookup must still verify that the booking belongs to the authenticated tenant.

### Consent, purpose, and data processing

Telegram's [Bot Platform Developer Terms](https://telegram.org/tos/bot-developers) require a privacy policy that describes collected/stored data and purpose, deletion on request and when retention is no longer needed, data minimization, and reasonable security. Section 5.4 says Business message data may only be used to provide the Business chatbot service, must not be disclosed to third parties (including third-party APIs) without user authorization, and the business user must be informed about data retention, purpose, and significant changes. Section 4.3 permits processing data users submit directly and voluntarily only when the intended use is clear and the user gives individual, explicit, active, revocable consent.

The existing product idea of automatically extracting booking facts from connected private chats or sending chat text to an AI API is therefore stopped. The consulted terms do not support that as a default path. A future manual CRM alternative should collect booking details directly from the client through a booking form or other explicit opt-in flow, state its purpose and retention, collect only what the booking service needs, and provide deletion/revocation. Manual copying from a Telegram chat does not bypass Telegram's purpose and authorization requirements. No AI provider or other third party may receive Telegram Business content without user authorization.

## Local foundation implemented

- Node.js TypeScript HTTP server with `GET /health`, a webhook endpoint that validates Telegram's documented secret header, a Mini App initData validation endpoint, and a booking-link parser endpoint.
- Synthetic connection and message fixtures; owner-to-tenant and business-connection-to-tenant mapping; enabled/disabled connection handling; bounded in-memory update deduplication.
- The update router returns only event metadata to internal callers and the webhook responds with `{ "ok": true }`. It does not retain, return, or log message text. There is no database, message store, AI integration, outgoing Telegram API call, or customer messaging.
- initData validation verifies HMAC, requires one unique `auth_date` and user field, uses a five-minute local freshness window and a 30-second future-skew allowance, and has negative tests for changed/missing/duplicate/stale/future data and another bot token. Telegram recommends freshness checking but does not prescribe these local timing values.
- `.env.example`, ignore rules for local secrets/data/build output, minimal GitHub Actions permissions (`contents: read`), test fixtures, and automated checks.

## Manual synthetic-account steps

These are instructions for a future isolated integration check; they were not performed for this mission.

1. Create a dedicated test bot through @BotFather and enable Secretary Mode / Business bot support. Configure a test Mini App URL on a private HTTPS test host if Mini App launch testing is needed.
2. Use two dedicated test Telegram accounts: one business owner and one client/test sender. Keep personal conversations and real client data out of both accounts. Use only synthetic booking text in one explicitly selected test chat.
3. Connect the test bot from the business account and select only the dedicated test chat. Grant no reply, read, delete, profile, gift, or story permissions unless a separately reviewed test requires one. Verify that the owner can pause or disconnect the bot from the managed-chat controls.
4. Before a live Bot API webhook test is authorized, provide the endpoint through HTTPS on a Bot API supported webhook port (443, 80, 88, or 8443), keep the bot token and random webhook secret in private runtime environment variables, and set `allowed_updates` to only the business connection/new/edit/delete events under test. Do not paste tokens into this repository or logs.
5. Exercise the local automated suite with only fixture data: it checks health, rejects missing/wrong webhook secrets, maps a connected fixture to a synthetic tenant, deduplicates retries, drops disabled/unmapped connections, validates signed and tampered initData, and accepts/rejects booking links. For a real Telegram delivery test, first implement the authenticated owner/workspace binding that seeds `TenantRegistry`; the current server starts with an empty in-memory registry and intentionally cannot associate a real connection with a tenant.
6. If a future owner explicitly enables the client booking flow, validate the direct booking Mini App link with the synthetic booking ID. Do not send a Telegram message or process chat history as part of this test.
7. Disconnect the test bot, delete local test values, and confirm no updates or message text were persisted.

## Deployment blockers and status

- No Telegram live test was performed. There are no Telegram credentials in the repository or test environment. The owner/workspace authentication and persistent tenant mapping needed to associate real connections are not implemented, so do not connect or deploy this service for actual business chats yet.
- No Railway deployment was performed. A future Railway service needs a publicly reachable HTTPS domain, `PORT` binding, `HOST=0.0.0.0`, private bot-token and webhook-secret variables, explicit Bot API webhook setup, privacy/retention implementation, durable tenant/update storage, and a reviewed consent flow. This mission adds no Railway resource and has no Railway cost.
- Message deduplication and tenant mappings are in memory and reset on restart. There is no production session/authentication, persistence, rate limiting, privacy-policy page, consent registry, deletion workflow, database encryption, or durable audit mechanism.
- No automatic messages, actual client processing, external AI calls, or deployment were performed.

## Verification record

- Environment: Node.js 24.22.3, pnpm 11.25.0.
- `pnpm install --frozen-lockfile`: PASS.
- `pnpm lint`: PASS.
- `pnpm typecheck`: PASS (`tsc --noEmit`).
- `pnpm test`: PASS (16 tests). The HTTP checks used an ephemeral local loopback server and fixed synthetic-only values.
- Telegram live test: NOT RUN. Research claims above come from current official Telegram pages; no claim is made that Telegram delivered a webhook, accepted a live initData payload, or displayed a Mini App in an account.

A passing local suite does not establish that Telegram delivered a live update or accepted a live webhook.

## Rollback and next mission

Rollback by reverting this branch's foundation commit; it has no database migrations, deployed service, webhook registration, or external side effects. Before any later integration, the next mission should implement authenticated owner/workspace binding and a client-submitted booking intake flow with explicit, revocable consent, retention/deletion policy, durable tenant-scoped storage, and no chat-history analysis or third-party AI transfer.

## Official Telegram sources

- [Telegram Bot API](https://core.telegram.org/bots/api)
- [Telegram Business](https://core.telegram.org/api/business)
- [Connected business bots](https://core.telegram.org/api/bots/connected-business-bots)
- [Telegram Mini Apps](https://core.telegram.org/bots/webapps)
- [Bot features](https://core.telegram.org/bots/features)
- [Telegram Bot Platform Developer Terms of Service](https://telegram.org/tos/bot-developers)
