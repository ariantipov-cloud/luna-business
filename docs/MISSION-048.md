# Mission 048 — Clarify estimated AI cost in the owner dashboard

## Scope

Make the owner dashboard distinguish LUNA's token-based cost estimate from
actual provider billing. Keep the existing workspace usage values and budget
controls unchanged.

## Outcome

The marketing status now labels the reported amount as an estimated provider
cost tracked by LUNA, shows reserved usage against the workspace limit, and
states that provider invoices may differ. It no longer describes the estimate
as an amount already charged by OpenAI or xAI.

## Verification

- Focused dashboard tests: 3 passed, 0 failed. Full suite: 120 passed, 0 failed.
- `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd check:browser`,
  `pnpm.cmd check:secrets`, and `git diff --check`: passed.
- No provider call, Telegram request, migration, runtime setting, or customer
  data is used. API spend: $0.

## Limits and next step

LUNA estimates costs from configured model rates and token usage; it does not
reconcile provider invoices. That reconciliation remains a later finance and
operations task before commercial use.

## Rollback

Revert the status wording, regression assertion, and this record. No API or data
behavior changes.
