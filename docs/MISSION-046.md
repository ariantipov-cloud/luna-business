# Mission 046 — Clarify Telegram owner identity for Business linking

## Scope

Make the owner setup guidance explain that Telegram Business mapping is keyed by
the Telegram identity already signed in to the LUNA workspace. This helps
diagnose a missing mapping without exposing account identifiers or weakening
the fail-closed behavior.

## Outcome

The owner dashboard now says to connect the selected synthetic Business chat
from the same Telegram account used to open the current LUNA workspace. The
missing-link status repeats that step. The server continues to associate
connections using the authenticated owner's Telegram ID; no fallback account
matching or client-supplied workspace selection was added.

## Verification

- Dashboard regression assertions cover both the setup checklist and the
  missing-mapping status text.
- `pnpm.cmd test test/dashboard.test.ts`, full tests, browser syntax check,
  lint, typecheck, secret scan, and `git diff --check` are run for this change.
- No Telegram settings or messages, provider requests, database migrations,
  Railway variables, or Production resources are changed by this mission.

## Limits

The text can prevent a wrong-account setup but cannot cause Telegram to send a
Business account update. Live mapping remains unverified until the owner
reconnects the selected synthetic chat from the account signed in to LUNA and
checks status.

## Rollback

Revert the dashboard copy, its static regression assertions, and this mission
record. No schema or external service change is required.
