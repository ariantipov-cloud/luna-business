# Mission 042 — Telegram Business connection diagnosis

## Outcome

The owner-facing Business-chat status now reports whether an enabled Telegram
Business account connection has been registered to the signed-in workspace.
The dashboard explains that webhook delivery alone does not confirm this
workspace mapping. The status includes no Telegram connection identifier and
does not expose other workspaces' connections.

## Verification

- Automated tests check that the status is false before a connection update,
  becomes true after the matching update, and stays false for another tenant.
- Full suite: 108 passed, 0 failed.
- `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd check:browser`, and
  `git diff --check`: passed.
- No provider request, database migration, Telegram message, or customer data
  change was made. API spend for this mission is $0.

## Limits and next step

Commit `c3b6c71` is deployed successfully to Railway Development. The owner
dashboard and authenticated status endpoint both report that no enabled
Business connection is mapped to this workspace, even though Telegram webhook
delivery and the webhook status check succeed. This means webhook health alone
does not prove that Telegram sent LUNA the `business_connection` event.

Railway logs show the test webhook deliveries returned HTTP 200, with no
OpenAI/xAI DNS or egress observed in the test interval. No extra provider call
is evidenced. Reconnect the LUNA Business bot to the same selected synthetic
chat so Telegram sends a fresh Business connection update. Only after the
workspace mapping reads as registered should the test chat resend its opt-in
and synthetic message. Production is not part of this mission.

## Rollback

Remove the status field, dashboard hint, tests, and this record. No database
schema or stored user data changes.
