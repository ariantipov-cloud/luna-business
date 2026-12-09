# Mission 058: Reject unsupported numeric claims in marketing drafts

## Outcome

Before an AI-generated marketing draft reaches the owner dashboard, LUNA now
checks every digit sequence against the selected business brief. It permits
only numbers already present in the business name, summary, brief, service
facts, selected availability, exact calculated prices/discounts, and the fixed
numbering for the three follow-up ideas. Numbers appearing only in selected
style examples do not become approved facts. A mismatch fails the draft closed
with a specific safe error explaining that unsupported numbers were rejected;
the provider's draft is not returned, and the request is not retried or sent to
a second provider. The owner is told that the paid request may still have used
credits and to check usage before retrying.

This check complements the provider prompt and the owner review reminder. It is
not a semantic fact checker: spelled-out numbers and nonnumeric unsupported
claims still require owner review.

## Privacy and cost

The check runs locally against the already selected brief and returned draft.
It makes no additional provider call, shares no more data, and stores no new
fields. A rejected provider result still reflects a completed provider request
for spend accounting; LUNA does not retry it automatically.

## Verification

- Focused numeric-claim, safe API response, and owner-message checks: 3/3 passed.
- Full local suite: 135/135 passed; lint, typecheck, browser syntax, repository
  secret scan, and `git diff --check` passed.
- Synthetic provider responses were used for regression tests. No paid AI
  request or Telegram request was made.

## Rollback

Remove the numeric-claim validation and its synthetic regression test, plus
this mission record. No database migration or external service change is
introduced.
