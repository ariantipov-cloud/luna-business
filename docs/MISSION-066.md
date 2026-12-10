# Mission 066 — Verify OpenAI Business-chat dispatch

Status: synthetic integration coverage, CI, and Development verification
complete; no application behavior changed.

## Scope

Verify the primary OpenAI path through the Telegram Business update handler using
only synthetic fixtures and a local fake provider. The check covers an enabled
workspace connection, a provider-specific client opt-in, the next new message,
the real SQL-backed spend reservation/finalization, and the owner-visible
suggestion. It must prove
that consent alone does not trigger a provider request and that xAI is not
called for OpenAI consent.

## Acceptance criteria

- The synthetic Business connection maps to only its test workspace.
- `#LUNA_AI_YES_OPENAI` creates consent without making a provider request.
- Only a later synthetic message reaches the OpenAI Responses endpoint.
- The request uses the configured OpenAI model, `store: false`, and the
  PostgreSQL-backed shared spend guard; the unselected xAI endpoint is never
  called.
- The returned suggestion is available to the owning workspace and contains no
  raw message or client name in provider context.
- No real Telegram, OpenAI, or xAI request, client data, Production operation,
  or NEXUS operation is part of the test.

## Verification

The focused `test/business-chat-ai.test.ts` suite passed 5/5, and the full local
suite passed 149/149. Lint, typecheck, browser syntax, repository secret scan,
and `git diff --check` passed. The new test uses PGlite, synthetic owner/client
identities, and a fake provider response. It verifies the OpenAI endpoint,
model, `store:false`, one-provider selection, SQL-backed reservation and
settlement, owner-visible suggestion, and that raw message text is not
returned or persisted. With synthetic usage of 35 input and 18 output tokens,
the local ledger recorded an estimated $0.000013 under a synthetic $5.00 cap;
this is test data, not provider usage or a charge. No real API request was
made; external API cost was $0.

GitHub's combined “LUNA Business - luna-business-api” status passed for commit
`273b9c69b60c884aabb198a9c97cd0f83cec829d`. Railway Development deployment
`d5575e74-797d-4f29-a606-680750d42c42` succeeded for the same commit. API and
PostgreSQL are online with no pending Development work; `/health` returned HTTP
200. No live Telegram or paid AI request was made.

## Limits

This confirms local integration wiring, the real repository ledger, and guards,
not Telegram delivery, live provider behavior, or a real workspace mapping.
Business-chat AI remains gated in Development until a connected synthetic chat
is mapped and the explicit live feature flag is enabled.

## Rollback

Remove this test and mission record. No application behavior, database schema,
or runtime configuration changes are required.
