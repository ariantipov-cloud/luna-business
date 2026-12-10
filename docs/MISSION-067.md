# Mission 067 — Verify Telegram Business connection state

Status: connection diagnosis complete; Mission 067 remains open until the
consented synthetic AI path is verified. The owner refresh confirmed the
PostgreSQL mapping, matched its stored Telegram owner to the authenticated Mini
App owner, and successfully queried Telegram `getBusinessConnection`.
The saved and remote connection are enabled and match the session owner, but
Telegram reports `can_read_messages=false` and `can_reply=false`. The remaining
live AI test is gated on granting read access to one selected synthetic chat;
reply access remains disabled. The dashboard now gives that exact
least-privilege next step. No chat message was read and no AI request was made.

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
suite passed 160/160; the Telegram status formatter tests passed 7/7; lint,
typecheck, browser syntax, secret scan, and diff check passed. The first live Development refresh confirmed the webhook and
persisted workspace mapping, but not Telegram's remote connection/rights. Code
review found that the parser required explicit boolean values even though the
official Bot API documents the rights fields as optional; the follow-up test
uses a synthetic read-only response with only `can_read_messages: true`. After
that fix deployed, a live read-only refresh confirmed the mapping and owner
identity, and successfully verified the same enabled connection with Telegram.
The authoritative remaining blocker is Telegram's permission response:
`can_read_messages=false`, `can_reply=false`. The owner dashboard now explains
how to enable only reading for one selected synthetic chat, while leaving reply
and all other permissions off. No Business chat was read, no message was sent,
and no AI-provider request was made.

Official schema reference: [Telegram Bot API — BusinessBotRights and
BusinessConnection](https://core.telegram.org/bots/api#businessbotrights).

## Rollback

Remove the owner diagnostic route, the `getBusinessConnection` controller
method, the latest-connection repository read, the refresh-status UI text, its
tests, and this mission record. No schema or Telegram configuration change is
required.
