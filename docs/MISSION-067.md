# Mission 067 — Verify Telegram Business connection state

Status: live owner refresh confirmed the saved account mapping, but Telegram
permission lookup returned a generic verification failure. A follow-up fix now
accepts Telegram's documented optional `BusinessBotRights` fields; one read-only
owner refresh after the Development deploy must confirm the live result.

## Scope

Add an owner-authenticated, read-only diagnostic to localize the Telegram
Business link chain without asking the owner to repeat setup or changing
Telegram configuration.

On explicit “Refresh status”, the diagnostic must:

1. Read the latest Business connection record scoped to the authenticated
   workspace from PostgreSQL.
2. Compare the stored Telegram owner ID with the owner ID in the authenticated
   LUNA Mini App session. Skip Bot API lookup on missing records or mismatch.
3. Call Telegram Bot API `getBusinessConnection` with only the saved opaque
   connection ID and verify the returned connection ID and owner ID.
4. Report stored/remote enabled state and the `can_read_messages` and
   `can_reply` permissions without exposing either Telegram ID. Telegram
   documents `BusinessBotRights` fields as optional true-only values; omitted
   rights or fields must be treated as disabled, while malformed values fail
   closed.
5. Keep credentials and Telegram error bodies out of API responses and logs.

The diagnostic is read-only: it must not change the webhook or Business
connection, send a Telegram message, read a client chat, create AI consent, or
call an AI provider. The client opt-in and live AI test remain separate gates.

## Acceptance criteria

- Only an authenticated owner can request the diagnostic.
- A missing mapping or stored-owner mismatch does not call Telegram.
- Telegram is queried with exactly the connection ID stored for this
  workspace, only after stored identity matches the session.
- A remote ID mismatch, owner mismatch, disabled connection, missing read
  permission, or reply permission is visible as a safe status, never as raw
  IDs or Telegram response data.
- The UI performs the lookup only when the owner explicitly refreshes status.
- Synthetic tests cover the positive path, missing mapping, identity mismatch,
  disabled state, read/reply permission values, ID mismatch, sanitized API
  failure, and Telegram responses that omit disabled rights fields.
- No paid AI request, customer message, Production change, or NEXUS operation.

## Verification

The initial controller, route, and UI formatter checks passed 30/30 using only
synthetic Telegram identities, connection IDs, and Bot API responses. After the
optional-rights fix, focused controller tests passed 26/26 and the full local
suite passed 158/158; lint, typecheck, browser syntax, secret scan, and diff
check passed. The first live Development refresh confirmed the webhook and
persisted workspace mapping, but not Telegram's remote connection/rights. Code
review found that the parser required explicit boolean values even though the
official Bot API documents the rights fields as optional; the follow-up test
uses a synthetic read-only response with only `can_read_messages: true`. The
fixed parser is not yet live-verified. No client message or AI-provider request
was made as part of this mission.

Official schema reference: [Telegram Bot API — BusinessBotRights and
BusinessConnection](https://core.telegram.org/bots/api#businessbotrights).

## Rollback

Remove the owner diagnostic route, the `getBusinessConnection` controller
method, the latest-connection repository read, the refresh-status UI text, its
tests, and this mission record. No schema or Telegram configuration change is
required.
