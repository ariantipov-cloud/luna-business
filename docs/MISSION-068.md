# Mission 068 — Deterministic owner-attention summary

Status: complete; local checks, GitHub CI, and the automatic Development
deployment were verified. The draft PR remains unmerged; Production was not
changed.

## Scope

Add a small owner-facing “today needs attention” summary from existing records
in the authenticated workspace. Include pending booking requests, confirmed
appointments beginning in the next 24 hours, reviewable AI suggestions, and
clients who opted in to follow-up. The API returns category counts and update
timestamps only; the owner opens the underlying module to review individual
records.

This is a deterministic presentation of current data, not a recommendation
engine or a durable notification system. It does not call an AI provider,
create background jobs, send messages, or replace the planned event/outbox and
recommendation lifecycle work.

## Boundaries

- Derive workspace scope exclusively from the authenticated owner session; do
  not accept a client-selected workspace identifier.
- Read existing repository methods in parallel and fail the whole summary
  closed if any source is unavailable.
- Return no client names, contact details, chat text, service descriptions, or
  workspace identifiers.
- Use only synthetic data in tests. No live Telegram message, AI request,
  Production operation, or NEXUS change is part of this mission.

## Acceptance criteria

- The owner dashboard shows a concise summary and refreshes it on load, focus,
  visibility return, and after relevant owner actions.
- Upcoming appointments are confirmed appointments whose start is within the
  half-open interval `[now, now + 24h)`; invalid timestamps and other statuses
  are excluded.
- Only pending/ready AI suggestions are listed for review; follow-up contacts
  are limited by their existing consent and expiry rules.
- The response contains counts and timestamps only, and is isolated to the
  authenticated workspace.
- Unauthenticated requests are rejected, workspace-selection parameters are
  rejected, and repository failures return a safe error.
- Local test, lint, typecheck, browser syntax, secret scan, and diff checks pass.
- No paid API call or external message is made.

## Verification

The focused owner-attention, dashboard, and Telegram-diagnostic suites passed
14/14. The complete repository suite passed 164/164. Lint, TypeScript
typecheck, browser JavaScript syntax, repository secret scan, and `git diff
--check` passed. All automated fixtures are synthetic. No live Telegram
message, paid AI request, or Production operation was made. External AI spend
for this mission was $0. There is no migration or new service. GitHub CI run
`48525059209` passed for commit `77781bcfa1d88ff6862e1cbddde8c7932991d013`.
Railway Development deployment `04c79cc6-f770-4068-aff3-770fd8e1169a`
succeeded for that commit; the API and PostgreSQL were online with no pending
work, and `/health` and `/owner` returned HTTP 200. PR #19 remains draft and
unmerged.

## Rollback

Remove the owner attention route and pure summary builder, the dashboard panel
and styles, their tests, and this mission record. No migration, infrastructure
change, or runtime secret is required.
