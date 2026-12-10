# Mission 064 — AI provider data-flow and Telegram mapping review

Status: read-only audit recorded. No application code or database schema changed.

## Scope

Review the data sent from owner-triggered AI workflows and the separate
Telegram Business inbound-chat workflow. This mission does not expand product
scope, change consent, contact clients, or make provider requests.

## Findings

- Owner AI routes derive the workspace from the authenticated owner session.
  The read-only assistant uses the workspace service catalog, appointment
  counts grouped by saved local date/status, and ledger aggregates separated
  by currency and entry kind. It does not fetch client names, contact details,
  or individual appointment identifiers for its provider context.
- General owner message drafts include the selected purpose, tone, language,
  and relevant service title/description. Availability and ledger preparation
  use owner-entered commands and workspace facts; client-like contact patterns
  are rejected before provider dispatch. Marketing uses the workspace profile
  and services plus only owner-selected, same-workspace campaign examples and
  optional availability facts.
- These boundaries reduce exposure of stored client records, but arbitrary
  owner-entered text can still contain personal information. The owner must
  review the exact provider-bound preview and remove information that is not
  needed. The preview does not prove that every possible personal identifier
  has been detected.
- Telegram Business is a distinct inbound path. New message text is eligible
  for one selected provider only after explicit, provider-specific consent in
  that chat, with consent checked again immediately before dispatch. Original
  message text is not persisted, suggestions are reviewed by the owner, and
  LUNA does not send replies or change bookings automatically.

## Current Development verification

The read-only owner status still reports that the Telegram Business account is
not linked to the LUNA workspace. During the inspected Development log window,
webhook POSTs returned HTTP 200, but the runtime logs contained no redacted
`telegram_business_connection` result. Access logs omit update type and body,
so HTTP 200 alone does not establish that Telegram delivered or LUNA processed
a valid connection update. No chat names, message contents, connection IDs,
provider secrets, or exact usage amounts are recorded here.

To complete the server-side mapping check, the owner must reconnect LUNA
Business to the same selected synthetic Telegram chat from the Telegram
account used to open the LUNA workspace, then refresh the owner status. Keep
chat access limited to that selected chat and message-reading permission.
Until the owner status confirms the mapping, no Business-chat AI result should
be expected. This owner action does not block independent product work.

## Evidence and limitations

The audit inspected `src/assistant.ts`, `src/app.ts`, `src/marketing.ts`,
`src/business-chat.ts`, and `src/updates.ts`, along with the owner dashboard and
redacted Development runtime/access logs. This was static inspection plus
read-only status/log review, not an end-to-end Telegram test. No AI provider
request, Telegram message, customer-data processing, or database change
occurred; no manual deployment, merge, or Production action was performed.
Repository checks were run after the documentation update: the full local suite
passed 145/145, and lint, typecheck,
browser syntax, secret scan, and `git diff --check` passed. These checks verify
the current code and patch hygiene; they do not verify live Telegram mapping.
CI and the Development rollout for the documentation commit are checked via
the existing PR workflow; neither establishes live Telegram mapping or
Production readiness.

## Next action

Continue the approved AI roadmap with synthetic data and provider-free checks.
Repeat the Business-chat end-to-end verification only after the owner status
confirms the workspace mapping; any paid test remains subject to the shared
monthly AI budget and its reservation guard.
