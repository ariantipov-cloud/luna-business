# Mission 047 — Safe Telegram status failure diagnostics

## Scope

Help the workspace owner distinguish a rejected Telegram bot credential from a
temporary Telegram/API failure when the read-only webhook status check fails.
Never return Telegram's response body, request URL, bot token, or secret.

## Outcome

The owner-only Telegram webhook check, register, and disconnect endpoints now
return a small allowlisted error code for credential rejection, API
unavailability, network failure, invalid API response, and an unconfirmed
webhook state change. The dashboard explains the next safe step in plain
language. Unknown errors keep the existing generic failure message.

Non-success HTTP statuses are classified before reading the response body, so
an HTML or empty 5xx gateway response still appears as a temporary API
outage. Only a successful HTTP response with Telegram's `ok: false` is parsed
for its numeric API error code. No description or body is stored, logged, or
sent to the browser. The bearer token is never included in an error object or
user-facing message.

## Evidence and verification

- Before this change, the authenticated read-only check at
  `/api/owner/telegram/webhook` returned HTTP 502 at
  `2026-12-09T18:01:24Z`. Railway DNS logs show successful resolution of
  `api.telegram.org` and an outbound HTTPS flow at that time. These records do
  not reveal whether Telegram rejected the token or returned a transient error.
- Synthetic tests cover rejected credentials, an upstream service error, a
  non-JSON 502 gateway error, network failure, and an invalid response. They
  verify that neither a synthetic token nor upstream response body reaches the
  API response.
- Focused tests: 22 passed, 0 failed. Full suite: 120 passed, 0 failed.
- Follow-up regression for non-JSON 502 responses: focused webhook tests 19
  passed, 0 failed; full suite 121 passed, 0 failed.
- `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd check:browser`,
  `pnpm.cmd check:secrets`, and `git diff --check`: passed.
- The automated synthetic tests made no live Telegram or AI request, sent no
  message, changed no configuration or data, and used no customer data. API
  spend: $0.

### Development status refresh

- After commit `4b2d015` deployed, the authenticated owner used the read-only
  Check connection action. It returned HTTP 200 and confirmed Telegram
  Business updates are connected to LUNA.
- The workspace still has no mapped Business account. Development HTTP logs
  show nine `/telegram/webhook` requests returning HTTP 200 in the setup window,
  but do not retain event types. The first request preceded the authenticated
  Mini App session by about four minutes, which could explain why a connection
  update was not associated; this is not confirmed.
- No AI-provider DNS request is evidenced in the setup window. No AI request
  or provider spend was initiated by the status refresh.

## Limits and next step

The initial HTTP 502 did not reproduce on the latest read-only status check:
Telegram responded and the webhook is connected. The cause of the earlier 502
is not established. The Business account link remains
unverified until LUNA receives and associates the selected synthetic chat's
connection update. Reconnect only that synthetic chat under the same Telegram
identity used to open LUNA, then refresh status. The available request logs do
not reveal the update type or prove why the link has not been associated.

## Rollback

Revert the safe error categories, their owner-facing messages, tests, and this
record. No data schema or Telegram configuration is changed.
