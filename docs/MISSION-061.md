# Mission 061: Show owner AI reservation estimates before provider calls

## Outcome

Extend the pre-request upper-bound reservation estimate from marketing to the
other owner-triggered live AI flows: the read-only assistant, customer-message
drafts, availability preparation, and ledger-entry preparation. The review
shows the configured model and maximum LUNA reservation, and explains that the
amount is reserved from the shared monthly AI budget before dispatch.

The estimate is calculated from the same request body, prompt, output limit,
model price, and spend policy as the eventual provider call. The live request
must include both its reviewed facts/command hash and the quote hash. A stale
quote is rejected before usage reservation and provider dispatch. Missing or
incomplete approval hashes fail closed.

## Privacy and cost

Preview computes the estimate on the server without reserving usage, writing an
AI usage record, or contacting OpenAI/xAI. Existing workspace scoping and
reviewed-data boundaries remain in place. Mock mode remains local and does not
show a paid estimate. The Telegram Business inbound extraction flow is outside
this owner-triggered mission and continues to rely on its separate consent and
spend gates.

## Verification

- Focused synthetic checks cover all four owner-triggered routes, provider
  selection, the displayed quote fields, and rejection of a stale quote before
  reservation/provider dispatch.
- The assistant review UI validates the quote before enabling the review and
  displays the shared-budget reservation estimate.
- Focused suite: 23/23 passed. Full local suite: 138/138 passed. Lint,
  typecheck, browser syntax, repository secret scan, and `git diff --check`
  passed.
- No paid AI request, live Telegram request, database migration, or customer
  data was used.

## Limits

The displayed value is LUNA's conservative reservation estimate using the
configured rates and byte-based input estimate. It is not a provider invoice
or a guarantee of billed cost. Provider billing reconciliation remains a
commercial-readiness task.

## Rollback

Revert the owner-flow quote helpers, review-hash validation, UI estimates,
tests, and this mission record. No stored records or provider configuration
changes are introduced.
