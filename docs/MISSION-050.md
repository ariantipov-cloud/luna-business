# Mission 050 — Keep paid requests below standard pricing tiers

## Outcome

Added a fail-closed input-size check to the AI spend guard. Paid requests whose
estimated input exceeds 180,000 tokens are rejected before a usage reservation
or provider call. The estimate uses the UTF-8 request-body byte count plus a
512-token framing reserve; the selected ceiling stays below the documented
xAI long-context threshold of 200,000 prompt tokens and the OpenAI threshold of
272,000 input tokens. The owner receives a clear message and can shorten the
selected data or use local preview.

The 180,000 ceiling is a conservative engineering bound, not a provider
invoice guarantee. Recheck provider pricing and context thresholds before
changing models, endpoints, or this ceiling. Pricing sources and verification
date are recorded in [DEVELOPMENT.md](DEVELOPMENT.md#ai-provider-pricing-baseline).

## Changed files

- `src/ai-usage.ts` — enforce the input bound before reserving spend.
- `src/marketing.ts`, `src/app.ts`, `public/api-errors.js` — map the rejection to
  HTTP 413 and explain it to the owner.
- `test/ai-usage.test.ts`, `test/api-errors.test.ts` — verify boundary,
  multibyte input, no-reservation behavior, and owner-facing copy.
- `docs/DEVELOPMENT.md` — record current pricing sources and the safeguard.

## Verification

- Focused usage and API-error tests: 12 passed.
- Full suite: 122 passed, 0 failed.
- Lint, typecheck, browser syntax checks, secret scan, and `git diff --check`:
  passed.
- GitHub Actions CI run #86 for commit `8efcc1a`: success.
- Railway Development deployment `24b40762-23c1-4d20-838d-c343e144713c`
  for commit `8efcc1a`: success. API and PostgreSQL were online with no
  failures or pending work; `/health` and `/owner` both returned HTTP 200,
  and the owner setup content was present.
- No paid AI request was made. Provider account balances and invoices were not
  checked.

## Limits and rollback

Oversized requests are deliberately rejected, including requests with large
owner-selected context. The safe rollback is to revert this mission's commit;
do not raise the ceiling without rechecking both pricing tiers and updating the
regression tests. No database migration, Production change, or Telegram API
request is part of this mission.
