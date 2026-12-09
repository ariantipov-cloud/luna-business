# Mission 038: check consent at AI dispatch

## Outcome

Telegram Business messages that were eligible when received are checked again
after monthly spend has been reserved and immediately before the provider HTTP
request. The dispatch check requires the same provider, an active consent for
the same chat, a message newer than the current consent grant, and the separate
Business-chat live gate.

If consent has been revoked or the consent lookup fails, LUNA sends no message
text to the provider. It settles the spend reservation at zero, removes it from
reserved usage and provider-request counts, and leaves the idempotency record in
place so a retry cannot send the old message after a later opt-in. The
suggestion is marked unavailable. A provider result that returns after a later
opt-out is still discarded by the existing repository check.

## Verification

- The provider-unit test changes consent during reservation and confirms the
  provider is never called and the reservation is cancelled.
- The PostgreSQL/PGlite usage test confirms cancellation returns spend and
  reserved usage to zero, decrements the request count, and keeps the request
  idempotent.
- The Telegram Business integration test delivers an opt-out while the next
  request is reserving spend; provider-call count does not increase and no
  suggestion remains.
- Full suite: 107 passed, 0 failed. Typecheck, lint, browser syntax, and
  `git diff --check` passed.
- All messages, consent events, and provider responses in these tests are
  synthetic. No real Telegram update or paid AI request was sent.

## Limits

This closes the gap before a provider call starts. A provider request already
sent before LUNA processes an opt-out cannot be recalled; its result is not
stored after the opt-out. Business-chat AI remains disabled pending the
approved Development webhook registration and isolated synthetic Telegram
Business test.

## Rollback

The mission adds no database migration. Reverting the code restores the
previous dispatch path; canceled reservations remain settled at zero and their
idempotency records remain intact.
