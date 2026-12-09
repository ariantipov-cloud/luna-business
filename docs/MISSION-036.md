# Mission 036: Telegram consent ordering protection

## Outcome

Telegram can deliver webhook updates out of order. A message sent before a
client's opt-in must never reach an AI provider merely because it arrived later;
a delayed older opt-in must never restore consent after a newer opt-out.

Consent is now version 2 and records the message ID that granted it. Only
business messages with a greater message ID may create AI suggestions. This
remains valid when Telegram starts a new `update_id` sequence after an inactive
week. The repository checks message order again when it creates a suggestion
and stores a provider result, so an in-flight request cannot write a result
under a later consent. Older version-1 consent records remain stored but fail
closed and require renewed opt-in.

Opt-in and opt-out commands also update a per-workspace, per-connection,
per-chat watermark in the same database transaction as the consent change. The
watermark stores only the keyed chat hash, latest message ID, and expiry time;
it expires after 48 hours and is removed when the Business connection is
disabled. The period covers Telegram's documented maximum update queue age
while keeping the opt-out tombstone short-lived. It contains no message text or
client display name. Telegram's Bot API also notes update IDs can restart with a
random value after a week without updates, so the ordering guard uses message
IDs instead of relying on update IDs for consent chronology ([Bot API Update
object](https://core.telegram.org/bots/api#update) and [Telegram message
sequence details](https://core.telegram.org/api/updates#message-related-event-sequences)).

Processed Telegram update IDs are pruned after 48 hours, preventing the
deduplication table from growing forever and allowing reuse after Telegram's
documented sequence reset.

## Verification

- Synthetic PostgreSQL integration tests deliver an opt-in before an older
  message and confirm the older message causes no provider call.
- The same tests deliver an opt-out before an older opt-in and confirm consent
  stays revoked, then verify a newer opt-in restores normal processing.
- A synthetic test uses a smaller `update_id` after a valid opt-in and confirms
  a newer chat message still passes after Telegram's weekly ID sequence reset.
- Existing retry/idempotency, tenant isolation, revocation, migration rollback,
  and no-raw-message-storage checks remain covered.
- Full test suite passed: 102/102. TypeScript typecheck, lint, and browser
  JavaScript syntax checks passed.
- All Telegram updates and provider responses in these checks are synthetic;
  no Telegram Bot API or paid AI provider request was sent. Business-chat AI
  remains disabled in Railway Development until the owner completes an isolated
  synthetic Telegram Business validation.

## Migration and rollback

Migration `0012_business_chat_update_order` adds a nullable message-ID column
for existing consents, a processed-update cleanup index, and a short-lived
consent-command watermark table. Existing
version-1 consent is intentionally inactive until the client opts in again
using the updated notice. Rollback refuses to remove the ordering data while
consent or command-watermark rows remain, preserving privacy and revocation
history.

## Remaining gate

The Development release succeeded, and its deployment log confirms migration
`0012_business_chat_update_order` was applied. The current owner dashboard's
read-only status check reports Telegram is not connected to LUNA and no
conflicting destination was reported; no webhook change was made. A live
Telegram Business test still requires a synthetic business owner/client chat.
No live Telegram Bot API request or paid AI provider request was made for
Mission 036.
