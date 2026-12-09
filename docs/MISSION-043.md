# Mission 043 — Fail closed before Telegram Business mapping

## Scope

Exercise a synthetic Telegram Business message before the matching connection
has been registered to any workspace. Verify that unknown connections cannot
create owner suggestions or call an AI provider.

## Outcome

The Business-chat integration test now delivers a synthetic inbound message
before its connection update. It confirms the connection is still unmapped,
the workspace has no suggestion, and the provider call count remains zero.
The normal mapped-chat consent and extraction flow continues afterward in the
same test.

## Verification

- `pnpm.cmd test test/business-chat-ai.test.ts`: 3 passed, 0 failed.
- Full suite: 108 passed, 0 failed.
- `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd check:browser`, and
  `git diff --check`: passed.
- No live provider call, Telegram message, migration, or customer data was used.
- Railway Development currently reports the API and Postgres deployments as
  successful; `/health` returned HTTP 200. This is status verification only.
- The owner dashboard reports “Business updates are connected to LUNA” but
  explicitly says that LUNA has not received the Telegram Business account
  link, so the chat cannot be matched to this workspace; no AI suggestions are
  available. The read-only Check connection action reconfirmed this status.
- Recent webhook and owner status/suggestion requests returned HTTP 200, but
  HTTP logs do not reveal the update type or provider result. The dashboard's
  cumulative LUNA-tracked usage remained an estimate; provider invoices were
  not reconciled. Exact usage and budget values are omitted from this public
  record.

## Known limits

This regression protects the unmapped-connection case; it does not replace the
live test of consent, selected-provider dispatch, and owner-reviewed output in
the isolated synthetic Telegram chat. Captured DNS logs contained no entries
for either AI provider during the inspected interval, so no provider call is
evidenced. The owner must reconnect only the selected synthetic chat to trigger
a fresh account-link update; after the dashboard confirms mapping, repeat the
provider-specific opt-in and one synthetic message if needed.

## Rollback

Remove the new pre-mapping assertions and this mission record. No runtime code,
database schema, stored data, provider configuration, or Telegram setting was
changed.
