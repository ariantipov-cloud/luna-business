# Mission 028: consented Telegram chat AI suggestions

Status: implemented locally; synthetic tests only. No real Telegram chat,
provider API, Railway setting, deployment, push, or merge was used.

## Outcome

An owner can prepare a notice for one selected provider and language, then copy
and manually send it in a Telegram chat. A client opts in by sending exactly
one provider-specific command in that chat:

- OpenAI: #LUNA_AI_YES_OPENAI
- xAI (Grok): #LUNA_AI_YES_GROK
- Revoke: #LUNA_AI_STOP

Consent applies to one chat and expires no later than 12 months after opt-in.
Each new text message after consent is sent only to that selected provider for
the bounded purpose of extracting a short service request, an explicitly
agreed price, and a fixed booking-status value. Media and edited messages are
not sent for analysis. The owner reviews every result; there are no AI replies,
booking changes, or Telegram sends.

The dashboard shows provider availability, a copyable consent notice, and
owner-only suggestions. It allows the owner to delete suggestions. Cross-
workspace requests return no other workspace's results.

## Privacy, cost, and failure behavior

- The original message text is passed transiently to the selected provider but
  is not written to the database or application logs. Do not describe this as
  zero retention by the provider; provider API retention remains governed by
  that provider's settings and terms.
- The provider receives the message text itself because extraction requires it.
  The app does not add the Telegram display name or contact fields as separate
  provider input fields. The strict response parser rejects common direct
  contact details and stores only the bounded extraction result.
- LUNA stores the Telegram display name, selected provider, opaque chat HMAC,
  source message ID, result, and timestamps for up to the consent expiry. A
  notice explains this retention.
- The feature requires both AI_LIVE_REQUESTS_ENABLED=true and
  AI_CHAT_LIVE_REQUESTS_ENABLED=true, a configured provider key, and durable
  PostgreSQL storage. The chat-specific flag is absent by default. No paid
  provider request was made during this mission.
- Telegram update IDs are claimed before the provider request. Failed requests
  become unavailable and are not retried automatically, avoiding duplicate
  paid calls. Pending rows older than five minutes become unavailable during
  hourly cleanup.
- Client opt-out deletes consent and suggestions. Telegram message edits and
  deletions remove suggestions derived from those messages. Disconnecting the
  Business connection removes its consents and suggestions. Expiry cleanup is
  tenant-scoped by repository logic.
- The database migration has a rollback guard and refuses to drop consent or
  suggestion tables while records remain.

## Verification

The local PGlite suite uses synthetic Telegram updates and a provider stub. It
checks the dedicated live gate, consent commands, selected-provider routing,
deduplication, owner-session authorization, workspace isolation, result
validation, removal after opt-out/edit/delete, absence of raw-message columns
and stored raw text, and the migration schema. These checks do not establish a
live Telegram delivery or provider call.

No client records or real secrets were used. API spend: $0 for this mission.

## Limits and next steps

At the time this mission was completed, Railway Development did not yet have a
database or Telegram bot token. Those prerequisites were added later:
Development now has PostgreSQL and the bot token, and Mission 031 verified the
owner-facing Mini App and eight paid AI requests with synthetic business data.
Owner-facing provider requests use an approved global/workspace budget; the
separate `AI_CHAT_LIVE_REQUESTS_ENABLED` gate remains false.

A live Business-chat consent flow has still not been verified. The Telegram
webhook must be registered for the Development API, then tested with a
dedicated synthetic Telegram Business account before enabling chat analysis.
Until that test passes, keep business-chat AI disabled. Do not use a real
client's messages. Review the client notice and provider retention settings
before any future customer-facing use.

Before paid real-user traffic, the commercial architecture gate in
[ARCHITECTURE.md](ARCHITECTURE.md) requires per-workspace and global usage
accounting and hard budgets. This mission adds no autoposting, multi-user
roles, visual builder, subscriptions, or Super Admin functions.

## Rollback

Disable AI_CHAT_LIVE_REQUESTS_ENABLED first. Remove the owner dashboard section,
routes, webhook extraction path, repository methods, and migration only after
all persisted consent and suggestion rows have been deleted under the
approved retention process. The down migration deliberately blocks removal
while those rows exist.
