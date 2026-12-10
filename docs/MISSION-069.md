# Mission 069 — Privacy-safe Telegram Business message diagnostics

Status: complete; local checks, CI, and automatic Development rollout passed.

## Scope

Make the existing Telegram Business webhook observable enough to distinguish
HTTP delivery from message processing during the synthetic end-to-end check.
The runtime may emit one fixed result category for a new client
`business_message`: `received`, `unmapped_or_disabled`, `duplicate`,
`consent_required`, `provider_unavailable`, `suggestion_ready`, or
`suggestion_unavailable`.

Diagnostics contain no message text, client label, Telegram/user/workspace/chat
identifier, update ID, provider name, or model. They are transient application
logs only; this mission adds no database field, endpoint, message retention,
external message, provider request, configuration change, or infrastructure.
Diagnostic callback failures must not change Telegram's webhook acknowledgement.

## Acceptance criteria

- A mapped, valid incoming client message reports `received` when no suggestion
  is produced.
- Unmapped/disabled and duplicate updates have separate fixed categories.
- Missing chat consent and an unavailable/disabled provider are distinguishable
  without exposing the consent record or provider identity.
- The existing owner-reviewed AI flow reports only whether a suggestion became
  ready or unavailable.
- Tests prove the diagnostic payload excludes synthetic text, labels, and IDs.
- Invalid webhook secrets remain unlogged by this callback; no actual client
  message is processed during validation.
- No live AI or Telegram request is made by local checks.

## Verification

Focused diagnostic tests passed 18/18 and the complete repository suite passed
165/165. Lint, TypeScript typecheck, browser syntax checks, repository secret
scan, and tracked diff check passed. The tests use synthetic fixtures and a
mock provider; no live Telegram message or paid provider request was made.
GitHub CI run `48531039804` passed for code commit
`58a3c5a53e99d2facc9e9bd38db4ecbf7ce8ace5`. Automatic Railway Development
deployment `ecd94155-227d-4981-ba5f-ff4695a52c9a` succeeded; API and PostgreSQL
are online with no pending work, and `/health` and `/owner` returned HTTP 200.
PR #19 remains draft and unmerged. No production change was made. The separate
historical December 9 test cost remains unknown; available proxy/DNS logs do
not prove whether a paid provider request occurred.

## Rollback

Remove the message-diagnostic result from `src/updates.ts`, its callback from
`src/app.ts`, the fixed structured logger in `src/server.ts`, related tests,
and this mission record. No migration or runtime setting is required.
