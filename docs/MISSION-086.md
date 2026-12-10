# Mission 086 — Ground percentage discounts in owner-approved offers

## Problem and scope

The numeric guard from Missions 058 and 085 checks whether a number appears in
the selected business facts. That alone can let an unrelated number, such as
24 in a business name or service description, support an invented 24% off
offer. The prompt already forbids invented discounts, and the product requires
the owner to set any promotion.

Live campaign drafts and campaign ideas now receive an additional local check:
when a percentage is presented with discount or savings language, that exact
percentage must appear in an explicit owner-authored discount statement or,
for campaign drafts, in the selected service's structured discount field.
Discount mentions negated in the same owner-authored sentence do not grant
approval. Unsupported output is withheld through the existing safe error;
LUNA does not retry or switch providers. Mock previews and cost quotes are
unchanged.

## Privacy, consent, and cost

The check uses only the selected workspace facts and the provider result already
held in memory. It adds no provider request, persistence, or new context. A
rejected result follows the existing accounting for a completed paid request;
the owner-facing message warns that credits may have been used.

## Verification and limits

Synthetic regression cases cover both OpenAI and xAI campaign adapters,
owner-configured and explicitly written discounts, unrelated digits in names
and service details, English/Russian negation, Russian discount wording,
campaign-idea output, and the authenticated ideas API withholding rejected
text. No live provider, Telegram, customer data, deployment, or merge is
involved.

Focused marketing and API-error tests passed 24/24; the full suite passed
179/179. Lint, typecheck, browser syntax, secret scan, and whitespace checks
passed locally.

This check is deliberately narrower than a general claim verifier. It detects
ASCII numeric percentage wording accompanied by a bounded English/Russian
discount-term list. It does not reliably identify fixed-amount discounts,
spelled-out or non-ASCII numbers, every language, incorrect service-to-offer
association, or nonnumeric claims. Provider responses remain untrusted and
owners must review all campaign content before sharing.
