# Mission 087 — Check spoken percentage discounts

## Problem and scope

Mission 086 checks percentage discounts written with digits. A provider could
still turn an unrelated catalog number into a discount using words, such as
“twenty-four percent off” when the number 24 appears only in a studio name.

The same campaign and campaign-idea guard now recognizes bounded cardinal
percentage forms in English and Russian, including values from zero through
nineteen and tens with a one-digit unit up to ninety-nine. It applies the same
discount-language check to owner facts and provider output. An unapproved
claim is withheld through the existing error; there is no retry or fallback.
No API contract, stored data, cost quote, or mock-preview behavior changes.
An owner-authored sentence that explicitly negates a percentage discount does
not authorize that discount, whether the source percentage is written with
digits or words.

## Privacy, consent, and cost

The check runs locally on the selected business facts and response already in
memory. It adds no provider request or stored context. If a live result is
rejected, the existing owner warning explains that credits may already have
been used.

## Verification and limits

Synthetic tests cover numeric and spoken English/Russian percentage discounts,
owner-approved and explicitly negated source statements, campaign and idea
outputs, and both live-provider campaign adapter paths. Focused tests passed
24/24 and the full suite passed 179/179. Lint, typecheck, browser syntax,
secret scan, and diff check also passed. Tests use synthetic responses; no live
provider, Telegram, customer data, deployment, or merge is involved.

This is still a narrow filter, not a semantic fact checker. It supports only
the listed cardinal forms and discount terms; it does not cover every
inflection, language, fixed-amount offer, non-ASCII digit, unrelated
performance claim, or wrong service association. Sentence-level negation is
conservative and can withhold a valid approval if unrelated negation appears
in the same sentence. Human review remains required.
