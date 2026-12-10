# Mission 071 — Permissioned owner-assistant context selector

## Outcome

Move owner read-only assistant data selection into one server-side policy
module. It accepts the already authenticated owner session and a parsed intent,
loads only the matching domain facts, and returns the existing bounded fact
shape. This is the first shared context boundary; it does not claim that all AI
features already use one cross-domain context service.

## Scope and boundaries

- Supported intents remain active services, bounded ledger aggregates, and
  count-only appointment summaries for an explicit period.
- The workspace is read from the authenticated server session; caller-supplied
  workspace selectors remain unsupported.
- Each query reads only its own domain and preserves the previous provider
  payload, review hash, quote, and response shape.
- Client identity, notes, conversation text, and unrelated domain records are
  not loaded. Adding a source later requires an explicit purpose, consent,
  field allowlist, retention rule, and tests.
- No API schema, database schema, UI, prompt, model, provider, budget, or live
  request changes are included.

## Acceptance criteria

- The owner assistant route passes its authenticated session into the context
  selector.
- The selector queries only the requested domain and scopes every read to that
  session's workspace.
- Calendar context is limited to counts by saved local date; ledger context is
  limited to currency/kind/count/amount aggregates; service context remains
  bounded by the existing formatter.
- Missing periods fail closed for calendar and ledger intents.
- Existing exact-fact review and reservation hashes remain stable for the same
  input data.
- Synthetic tests prove workspace scoping, query minimization, bounded shapes,
  and missing-period rejection.
- No paid provider or Telegram request is made.

## Verification

Focused selector tests passed 3/3; the full local suite passed 171/171. Lint,
typecheck, browser syntax, repository secret scan, and `git diff --check` passed.
GitHub Actions CI run `48540457520` passed for commit
`f4cbacc168398a11837c0bc48eed9e0c2fc0de58`. Railway Development deployment
`6e730d7d-739d-4bf0-a938-def54fbd98e0` succeeded; no migration was needed, the
API and PostgreSQL are online with no pending work, and `/health` and `/owner`
returned HTTP 200. PR #19 remains draft and unmerged. No paid AI or Telegram
request was made; Production and NEXUS were not touched.

## Limits

This selector serves only the read-only owner assistant. Marketing, message
drafts, availability, and ledger-entry preparation still have task-specific
context builders. Source-agnostic client cards, owner notes, recommendation
storage/freshness, autonomous triggers, and notifications remain unimplemented.

## Rollback

Revert the selector module, route call, tests, and this record. No migration,
stored data, provider configuration, or external side effect is added.
