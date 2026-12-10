# Mission 067 — Verify Telegram Business connection state

Status: an earlier read-only Development refresh verified the saved
connection, owner match, and enabled state. Telegram settings screenshots show
the selected synthetic chat, “Read Messages” enabled, and reply permission
disabled. The latest owner refresh says the Business account is linked to the
workspace, but that refresh could not verify the saved connection or remote
permissions and changed no settings. Telegram's Bot API defines
`can_read_messages` as permission to mark incoming messages as read; it is not
a prerequisite for receiving `business_message` updates. The previous
dashboard instruction to enable this right as an AI-test gate was incorrect
and has been removed. The last retrieved webhook log snapshot showed no
`/telegram/webhook` POST after 2026-12-10 03:04:47Z; it is not evidence about
later events. The remaining live question is whether a new test-chat message
reaches the webhook and is mapped to the workspace. No repeated reconnect is
needed. No new message or AI request was sent during the read-only diagnosis.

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
   `can_reply` permissions without exposing either Telegram ID. Explain that
   `can_read_messages` permits marking messages read, not receiving message
   updates. Telegram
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
- A remote ID mismatch, owner mismatch, or disabled connection is visible as
  a safe status, never as raw IDs or Telegram response data. Rights are
  reported accurately; mark-as-read permission is not treated as a webhook or
  AI prerequisite. Reply permission is discouraged because LUNA does not send
  client replies.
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
The owner screenshot confirms selected-chat scope and the mark-as-read right
are currently enabled, while reply is disabled. Telegram's official Bot API
defines `can_read_messages` as the ability to mark incoming messages as read,
not as the ability to receive `business_message` updates. Therefore the earlier
permission gate was a mistaken diagnosis. The latest owner “Refresh status”
reported that the Business account is linked but could not verify the saved
connection or its remote permissions. This did not change any settings and
does not call for another reconnect. Railway HTTP logs last showed a
`/telegram/webhook` POST at 2026-12-10 03:04:47Z; later retrieved entries had no
Business webhook POST, but that snapshot cannot establish what happened after
it. A new event in the selected synthetic chat is needed to prove delivery.
No chat message was read or sent as part of this read-only diagnostic, and no
AI-provider request was made.

Official schema reference: [Telegram Bot API — BusinessBotRights,
BusinessConnection and Business messages](https://core.telegram.org/bots/api#businessbotrights).

## Rollback

Remove the owner diagnostic route, the `getBusinessConnection` controller
method, the latest-connection repository read, the refresh-status UI text, its
tests, and this mission record. No schema or Telegram configuration change is
required.
