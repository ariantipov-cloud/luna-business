# Mission 072 — Withdraw stale Telegram AI suggestions

## Outcome

Keep the existing consented Telegram Business suggestion flow accurate when
its source message is edited or deleted. A suggestion derived from a changed or
removed message is withdrawn and its extracted facts are redacted. A provider
result already in flight cannot restore those facts afterward.

This is a narrow lifecycle improvement for the existing Telegram feature. It
does not implement the general event-driven recommendation store or proactive
assistant across CRM domains.

## Scope and boundaries

- Bind each suggestion to its source with a workspace-keyed HMAC fingerprint;
  persist neither the original message nor the fingerprint key.
- On Telegram edit/delete events, match by authenticated workspace, Business
  connection, keyed chat hash, and source message ID. Mark the row stale,
  clear its fingerprint and extracted fields, replace its client label with a
  generic label, and mark it unavailable.
- Prevent pending provider completion or failure handling from changing a
  stale suggestion.
- Expose only the current/stale state to the owner UI. Show a short withdrawal
  explanation for stale suggestions.
- Add an additive PostgreSQL migration with a constraint that requires stale
  suggestions to be redacted.
- Use synthetic fixtures only. Do not call Telegram or an AI provider, send
  messages, expand client-chat access, or change consent policy.

## Acceptance criteria

- A valid opted-in message creates a suggestion with a deterministic keyed
  fingerprint; malformed source data fails closed before a provider call.
- An edit or deletion withdraws only matching workspace/chat/message rows.
- Stale suggestions have no client name or extracted service, price, or booking
  facts; the API does not expose the fingerprint.
- A late completion cannot change a stale row back to ready.
- Other workspaces and messages remain isolated, and old suggestion expiry
  behavior continues to apply.
- Migration up/down ordering is covered by repository migration tests.
- No paid AI or Telegram request is made.

## Verification

The focused Telegram Business suite passed 5/5 and the full suite passed
171/171. Lint, typecheck, browser syntax, repository secret scan, and
`git diff --check` passed. GitHub Actions CI #131 passed for commit
`f2144c7b5f1d19d859edd8c1d419fada735ff64b`. Railway Development deployment
`e7bc43cf-70fa-4333-8cc7-3a219b15a642` succeeded; the API and PostgreSQL are
online, no failures or pending work were reported, and `/health` and `/owner`
returned HTTP 200. PR #19 remains open, draft, and unmerged. No paid AI or
Telegram request was made; Production and NEXUS were not touched.

## Limits

This state applies only to the current Telegram Business AI suggestion flow.
General event-triggered recommendations, cross-domain context, refresh of
recommendations from changed CRM facts, and owner notifications remain future
work. A keyed fingerprint is not a transcript and cannot prove the contents of
a source message after Telegram deletes it.

## Rollback

Roll back the code and migration `0017_business_chat_recommendation_freshness`
in order. Redacted suggestion fields remain redacted; rollback does not restore
any message text or extracted facts.
