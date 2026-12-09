# Mission 052 — Keep the service catalog available during AI outages

## Outcome

Add a synthetic HTTP integration regression test for a provider outage. It
confirms that a live campaign request receives LUNA's safe `ai_provider_failed`
response when the selected AI provider returns HTTP 503, while the same
authenticated owner can still read the workspace's service catalog. The test
uses a local mock server, a fake provider response, and synthetic workspace
data; it makes no real provider request.

This verifies one core CRM path. It does not establish that every CRM, calendar,
or booking flow has been exercised during an outage.

## Changed files

- `test/marketing.test.ts` — exercise the AI failure and subsequent owner-scoped
  service read through the HTTP API.
- `docs/DEVELOPMENT.md` and `docs/ARCHITECTURE.md` — record the tested path and
  the remaining limits.

## Verification

- Focused AI outage/service-catalog integration test: passed.
- Full test suite, lint, typecheck, browser syntax, secret scan, and diff check:
  pending.
- No paid AI request, Telegram message, database migration, or production
  change was made.

## Limits and rollback

The test covers service-catalog reads only; other CRM/calendar paths still need
their own evidence before claiming comprehensive outage independence. Revert
the test and documentation changes to roll back; no runtime behavior or
external service is changed.
