# Mission 060: Show the AI budget reservation before campaign calls

## Outcome

The owner review for live campaign drafts and campaign ideas now displays the
maximum LUNA reservation estimate for the selected provider and model. The
estimate uses the same system prompt, request body, configured model rates,
input bound, output-token limit, and (for campaigns) selected style examples
as the eventual provider call. It includes any configured possible xAI policy
fee that the spend guard must reserve.

The preflight calculation does not reserve usage or call a provider. The live
request recomputes a quote bound to the selected request and current spend
policy. If the request or policy changed after review, LUNA rejects the request
before reserving spend or contacting the provider and asks the owner to review
the updated estimate.

## Privacy and cost

The estimate is computed server-side for the authenticated workspace. Selected
campaign examples are limited to that workspace and to owner-rated useful
drafts. The response contains the model name, maximum reservation estimate, and
an opaque quote hash; it does not return provider rates or store the quote.
Preview does not create a usage record, send business data to OpenAI/xAI, or
include customer, chat, booking, or appointment data.

The owner-facing review explains that LUNA reserves up to the estimate from its
shared monthly AI budget, that final usage may be lower, and that provider
invoices may differ.

## Verification

- Synthetic guard tests confirm preflight estimates match reservations and do
  not write usage before a request.
- Synthetic marketing tests cover campaign and ideas estimates, selected
  style-example accounting, and rejection of a stale quote before reservation
  or provider dispatch.
- Provider-review tests verify the estimate is visible and invalid estimates
  fail closed.
- Focused checks: 29/29 passed; full local suite: 138/138 passed.
- Lint, typecheck, browser syntax, repository secret scan, and
  `git diff --check` passed.
- No database migration, paid provider request, or Telegram request was made.

## Limits

The displayed amount is LUNA's conservative reservation estimate using the
configured rates and byte-based input estimate. It is not a provider invoice
or a guarantee of billed cost. Provider billing reconciliation remains a
commercial-readiness task.

## Rollback

Revert the preflight estimate, quote validation, owner-review wording, tests,
and this mission record. No stored records or provider configuration changes
are introduced.
