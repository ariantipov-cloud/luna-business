# Mission 055: Redacted Telegram Business connection diagnostics

## Outcome

The Telegram webhook now reports a single fixed result category for each
Business connection update: `enabled`, `disabled`, `unmapped`, or `stale`.
Railway runtime logs receive that category only. The diagnostic contains no
Telegram account, workspace, connection, chat, or message identifiers; no
message text, API credentials, provider prompts, or provider results are logged.

Ordinary Business messages are not logged. Diagnostic logging is optional at
the app boundary and cannot change Telegram's successful webhook response if a
logger fails. This adds no database field, migration, owner-facing feature, or
additional Telegram/provider request. It helps distinguish a missing Telegram
connection event from an event that arrived but could not be linked.

## Verification

- Focused update, PostgreSQL, and Business-chat checks: 22/22 passed.
- Full local suite: 129/129 passed.
- Lint, typecheck, browser syntax checks, repository secret scan, and
  `git diff --check`: passed.
- A synthetic HTTP test verifies all four diagnostic categories and confirms
  that identifiers and message text are absent. A regular Business message
  produces no diagnostic.
- No live Telegram request, customer message, paid AI request, or real customer
  data was used.

## Limits and rollback

The diagnostics only describe new Business connection updates after this code
is running; they cannot explain historical webhook POSTs. `unmapped` groups the
safe-to-report cases where a connection could not be associated with the
workspace owner. It does not identify which Telegram account emitted an event.
Revert the callback, processing result, tests, and this record to roll back;
there is no schema change.
