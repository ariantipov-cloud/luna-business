# Mission 009 — Owner dashboard manual ledger

## Scope and behavior

The same-origin mobile owner dashboard now uses the Mission 008 ledger API for
manual income and expense entries. The owner can select an inclusive period,
read totals grouped by currency and kind, create and edit entries, and delete
entries after a confirmation prompt. Entry lists use 100-record API pages and
offer a load-more action when another page exists. The API remains the source
of tenant scope through the authenticated owner session.

The page labels these values as manual owner records and says they do not mean
a payment was processed. It never combines currencies: each entry and each
summary row is formatted with that record's own currency. The selected period
must be a real ISO date range of no more than 366 inclusive dates, matching the
API limit.

Amounts are accepted as decimal text with one period or comma separator. The
browser reads the currency's fractional digit count from `Intl.NumberFormat`,
validates the text precision, converts the digit strings with `BigInt`, and
sends the exact integer minor-unit value. It rejects non-positive amounts and
values above the API's 2,147,483,647 minor-unit limit. It does not use
floating-point arithmetic for conversion.

The create/edit form remains populated after client validation or an API
failure and resets only after a successful save. The page asks before deletion.
User-controlled values are inserted through DOM text nodes. Requests use
relative same-origin paths and the existing `HttpOnly`, `SameSite=Strict`
session cookie. The UI stores no tokens or tenant IDs in browser storage or
URLs. No demo identity, new external app asset, database migration, API route,
or runtime dependency was added. The existing official Telegram bootstrap and
initData login flow from Mission 007 remain unchanged.

## Local verification and limits

Focused tests cover exact decimal conversion and currency precision, amount
ranges, bounded date periods, paginated list and grouped summary requests,
create/edit/delete actions, API failure handling, and text-node rendering. The
browser syntax check includes both dashboard modules through
`pnpm check:browser`. The full existing suite continues to exercise the ledger
API, owner-session authorization, and tenant isolation with synthetic data.

Verification on 2026-12-09:

- `pnpm install --frozen-lockfile`: PASS (lockfile up to date).
- `pnpm lint`: PASS.
- `pnpm typecheck`: PASS.
- `pnpm test`: PASS (41 tests).
- `pnpm check:browser`: PASS.
- `git diff --check`: PASS.

No Telegram account, external PostgreSQL service, customer data, payment
provider, paid API, Railway resource, deployment, merge, push, or GitHub
comment was used. Telegram login behavior was not changed and no live Telegram
test was performed.

## Rollback

Revert the dashboard HTML, CSS, JavaScript, static asset registration, tests,
and this documentation change. The mission adds no schema or persistent data
shape, so no database rollback is needed.
