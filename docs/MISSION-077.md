# Mission 077: Stable Telegram Business AI idempotency

## Outcome

Business-chat AI usage reservations now use a keyed identity for the source
message rather than relying on Telegram's recyclable `update_id`. The identity
combines the existing keyed chat hash (which binds workspace, Business
connection, and chat) with the positive message ID, then HMACs it with a
purpose-specific label. It contains neither raw Telegram identifiers nor
message text. Re-delivering the same message under a different update ID is
therefore rejected by the existing AI usage ledger before a provider request.
There is no schema migration; existing usage rows and accounting remain in
place.

For one release bridge, each eligible new request also checks the old
`telegram:<update_id>` hash in the same workspace. This legacy check fails
closed when it finds a matching row created within the last six days,
inclusive. The old key did not encode message identity, so the bridge cannot
distinguish a delayed replay from a reused update ID inside that interval. It
may suppress a legitimate new message in an ambiguous collision. Update IDs
whose legacy strings were shorter than the old validator's 12-character
minimum do not get a legacy alias: those values could not have made a prior
usage reservation, and the new stable key accepts them.

The six-day window is bounded by Telegram's documented behavior: pending
updates are retained for no more than 24 hours, while after at least a week
without updates Telegram chooses a random next `update_id` instead of
continuing the sequence ([Telegram Bot API](https://core.telegram.org/bots/api)).
The existing processed-update marker lasts 48 hours. The six-day bridge covers
both these documented delivery and marker windows, ending before a weekly
sequence reset can occur. At exactly six days the legacy match still blocks;
one second beyond the boundary it does not. A legacy event replayed
arbitrarily after the six-day window is not protected by its old key. A request
first reserved by the new code is protected by its stable key for as long as
the AI usage row is retained and the hashing secret remains unchanged.

## Rollout and scope

The shared `processed_updates` unique claim is unchanged. Old and new server
instances using the same database still compete for the same update ID, and
the existing 48-hour claim covers Telegram's documented maximum 24-hour queue.
This was verified through the synthetic same-update retry and expired-marker
legacy replay tests; a live mixed-version rollout was not performed. Outside
the shared 48-hour claim, old binaries do not know the stable message key. In
particular, arbitrary/manual replays after that interval and concurrent mixed
version operation beyond it are not guaranteed safe. An old binary can also
still treat a recycled ID as a permanent duplicate under its prior behavior.

No real Telegram webhook, paid AI provider, customer data, Production service,
merge, or deployment was used for this mission.

## Verification

- Synthetic PostgreSQL integration verifies a historical legacy usage event
  blocks a redelivered event after its processed-update marker has expired;
  a legacy row older than the six-day cutoff does not block a new message with
  the recycled ID.
- Boundary tests verify the six-day point is inclusive and one second beyond
  the cutoff is outside the compatibility check.
- Synthetic integration verifies a message replayed with a different update
  ID makes no second provider request, a duplicate delivery of the same update
  makes no second provider request, and short valid Telegram update IDs work.
- Key tests verify determinism, message/workspace/connection separation, and
  that the key does not expose raw identifiers or the hashing secret.
