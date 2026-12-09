# Mission 051 — Bound AI provider responses

## Outcome

Limit successful AI provider response bodies to 256 KiB. This is far above the
expected size for LUNA's configured output-token limits while preventing a
malformed or unexpectedly large response from being parsed and retained in
memory without bound. Reject oversized responses before JSON parsing and
cancel the remaining response stream. Discard non-success response bodies
without parsing them.

LUNA records a failed, malformed, or oversized response as uncertain usage and
does not retry it or switch to another provider. This keeps the cost guard
conservative when a provider may have processed the request. Ordinary CRM and
booking endpoints remain independent of the AI provider.

## Changed files

- `src/marketing.ts` — add a streaming response-size limit and discard provider
  error bodies.
- `test/marketing.test.ts` — cover oversized response cancellation, uncertain
  usage accounting, and the single-request/no-retry behavior with synthetic
  provider data.
- `docs/DEVELOPMENT.md` and `docs/ARCHITECTURE.md` — record the safeguard and
  remaining production-billing limitation.

## Verification

- Focused oversized-response regression test: passed.
- TypeScript typecheck: passed.
- Full suite: 123 passed, 0 failed.
- Lint, browser syntax checks, repository secret scan, and `git diff --check`:
  passed.
- GitHub CI and Railway Development verification: pending push.
- No paid AI request or Telegram message was made.

## Limits and rollback

The limit bounds bytes accumulated by LUNA after the HTTP client delivers each
stream chunk; a single unusually large chunk may already have been allocated by
the runtime. Provider account balances and invoices remain unreconciled. The
safe rollback is to revert this mission's code and test changes; it has no
database migration or external side effect.
