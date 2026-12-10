# Mission 063: Accept opaque Telegram Business connection IDs

## Outcome

Telegram documents `BusinessConnection.id` as a unique string, without
publishing an ASCII-only alphabet or a 64-character limit. LUNA had imposed
that limit in its webhook parser, message parser, repositories, and initial
PostgreSQL constraints. A Telegram-generated ID outside that local format
could therefore fail to create or use a workspace mapping.

LUNA now preserves the ID as-is and accepts bounded strings of 1–256 Unicode
code points, rejecting control characters and invalid surrogate values. The
same validator is used for connection updates, incoming/deleted Business
messages, and repository writes. Existing workspace IDs retain their original
strict validation. Migration `0015_opaque_business_connection_ids` widens the
database checks for `business_connections` and `processed_updates` to match.

The 256-character cap is a local resource bound, not a limit documented by
Telegram. The migration rollback restores the former format check and fails
atomically when any stored ID cannot satisfy it; it does not silently alter
those rows.

This closes a compatibility risk in LUNA. It does not prove that this was the
cause of the previously unlinked live test chat: no real Telegram connection
ID was inspected, and no live Telegram request was made.

Official reference: [Telegram Bot API — BusinessConnection](https://core.telegram.org/bots/api#businessconnection).

## Privacy and cost

Tests use only explicit synthetic IDs and synthetic owner/workspace records.
No real Business account identifier, chat message, Telegram API request, AI
provider request, or customer data was used. This mission does not change chat
consent, provider selection, message handling, or automatic replies.

## Verification

- Focused identifier, webhook-routing, and PostgreSQL migration checks: 22/22.
- Full local suite: 145/145.
- Lint, typecheck, browser JavaScript syntax, secret scan, and
  `git diff --check` passed.
- PGlite verified that the migration accepts synthetic opaque IDs, rejects
  empty/control/oversized values, and refuses an unsafe rollback while an
  incompatible ID is stored.
- GitHub Actions CI #108 passed for commit `c3d54674e3d2167e919a5e23b609baf0b51ebfa0`.
- Railway Development deployment `7d668b92-bd21-4c63-9723-44153e36193e`
  succeeded and applied migration `0015_opaque_business_connection_ids`;
  `/health` and `/owner` returned HTTP 200.
- No live Telegram or paid AI call was made.

## Rollback

Rollback to migration `0014` is safe only if every stored Business connection
ID fits its old ASCII pattern. The `0015` down migration deliberately fails
and leaves the widened constraints in place otherwise. To revert application
code while retaining opaque IDs, deploy compatible code that preserves the
new validator and schema; do not force the schema rollback.
