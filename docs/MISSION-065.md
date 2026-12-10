# Mission 065 — Owner-visible AI usage summary

Status: implementation, local verification, CI, and Development verification
complete; PR #19 remains open as a draft.

## Scope

Make LUNA-tracked AI usage visible in one place in the authenticated owner
dashboard, independent of the marketing panel. Cover all owner-triggered AI
requests already identified by the shared AI idempotency policy. Report the
current workspace's monthly tracked cost and reserved amount using the existing
usage ledger. Do not expose another workspace's usage or provider credentials.

This mission does not add provider calls, modify budget policy, change consent,
or reconcile provider invoices. Telegram Business inbound requests remain
separate and continue to require their existing mapping, consent, and cost
guards.

## Acceptance criteria

- A read-only, owner-authenticated endpoint derives the workspace from the
  signed-in session and rejects caller-supplied tenant selectors.
- The owner dashboard presents the current workspace's tracked monthly cost,
  reservations, and configured workspace limit in a shared AI usage section.
- The summary can be refreshed manually and after owner-triggered AI requests.
- Missing, malformed, or unavailable accounting never displays a guessed
  dollar amount; paid-request behavior remains fail-closed.
- Automated tests use synthetic workspaces and verify authorization,
  workspace isolation, safe formatting, and unavailable-accounting behavior.
- No live provider request, Telegram request, client message, database change,
  Production operation, or NEXUS operation is part of this mission.

## Verification record

Focused formatter and owner-API checks passed 20/20; dashboard asset/security
checks passed 3/3; the full local suite passed 148/148. Lint, typecheck,
browser JavaScript syntax, repository secret scan, and git diff check all
passed. The new browser module is served through the existing strict asset
allowlist and security headers. No API provider, Telegram, or database request
was made for this mission, so its external API cost was $0.00.

GitHub's combined status context “LUNA Business - luna-business-api” passed
for code commit f2a4fe7e9acd0346faff4add7100c6b1b8d6570d and docs head
2873ef50143792f74026966c137c89c1341247c7. Railway Development deployment
c33bfe9d-b944-4a8c-a2c5-8f8c8ea12d42 succeeded for the code commit; the
current deployment 6e1d8012-151e-48a6-9453-12546a3b9b8a succeeded for the docs
head. The API and PostgreSQL are online with no staged Development changes.
Read-only requests against the current deployment returned /health 200,
/owner 200, /ai-usage-summary.js 200, and unauthenticated
/api/owner/ai-usage/status 401. The new endpoint therefore serves only through
the owner-authenticated path. A displayed LUNA ledger estimate is not a
provider invoice.
