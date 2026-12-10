# Mission 062: Make Telegram status refresh results clear

## Outcome

The owner dashboard keeps the “Refresh status” button disabled for the full
read-only check, labels it “Checking…” while the webhook, workspace link, and
suggestions are loading, and then reports a concise result in an accessible
live region. The result distinguishes Telegram Business update delivery from
the Business account's link to the current workspace, and identifies checks
that could not be verified or suggestions that could not be refreshed.

The result explicitly says that no settings were changed. Refreshing status
does not connect or disconnect Telegram, send a message, create an AI request,
or modify the Business account link.

## Privacy and cost

Only the existing authenticated status and suggestion reads are used. Results
contain fixed explanatory text, not Telegram response bodies, tokens, account
identifiers, or message content. No AI provider request or customer message is
made by this mission.

## Verification

- Synthetic unit tests cover a connected webhook with an unlinked workspace,
  failed status checks without reuse of stale results, and a webhook conflict.
- Focused dashboard/status checks: 6/6 passed; full local suite: 141/141.
- `pnpm lint`, `pnpm typecheck`, `pnpm run check:browser`,
  `pnpm run check:secrets`, and `git diff --check` passed.
- The dashboard serves the new status module locally; its result uses an
  accessible live region, and the refresh button stays disabled until all
  status and suggestion reads complete.
- No database migration, paid AI request, Telegram message, or customer data
  was used.

## Limits

This improves feedback but does not establish or repair Telegram's Business
account mapping. If the result says the account is not linked, the owner still
needs to reconnect only the selected synthetic test chat and refresh status.

## Rollback

Revert the dashboard status region and refresh handler, the static asset
allowlist entry, the result formatter and its tests, the browser syntax-check
entry, and this mission record. No database or Railway changes are introduced.
