# Mission 067 — Verify Telegram Business connection state

Status: implementation and synthetic checks complete; live Telegram permission
verification is pending a read-only owner refresh after the Development deploy.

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
   `can_reply` permissions without exposing either Telegram ID.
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
  disabled state, read/reply permission values, ID mismatch, and sanitized API
  failure.
- No paid AI request, customer message, Production change, or NEXUS operation.

## Verification

Focused controller, route, and UI formatter checks passed 30/30 using only
synthetic Telegram identities, connection IDs, and Bot API responses. The full
local suite passed 157/157; lint, typecheck, browser syntax, secret scan, and
diff check passed. These checks do not prove the live Development Telegram
rights; that requires the
owner to open the updated dashboard and press “Refresh status” once. The
dashboard was previously verified to report a persisted Business connection
for the authenticated workspace. No client message or AI-provider request was
made as part of this mission.

## Rollback

Remove the owner diagnostic route, the `getBusinessConnection` controller
method, the latest-connection repository read, the refresh-status UI text, its
tests, and this mission record. No schema or Telegram configuration change is
required.
