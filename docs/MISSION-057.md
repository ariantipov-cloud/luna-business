# Mission 057: Visible review of AI marketing claims

## Outcome

The owner dashboard now warns that AI campaign text can contain mistakes and
asks the owner to verify prices, discounts, availability, and other claims
before sharing. The reminder is shown for both a new draft and saved campaign
history.

Regression checks verify that the shared marketing prompt for OpenAI and
xAI/Grok treats profile and example content as untrusted, forbids invented
prices/offers/availability, requires exact supplied discount math, and does not
claim to have published or sent a campaign.

## Limits and privacy

This is a review reminder and a prompt-regression check, not a guarantee that an
AI response is factually correct. Sharing and publication remain owner actions.
No customer, chat, or appointment information is included. No schema change,
provider call, or external share is involved.

## Verification

- Focused marketing and dashboard checks: 19/19 passed.
- Full local suite: 134/134 passed.
- Lint, typecheck, browser syntax, repository secret scan, and `git diff --check`
  passed.
- All provider responses in tests were synthetic; no paid API or Telegram
  request was made.

## Rollback

Remove the review reminder, its dashboard and prompt assertions, and this
mission record. No stored data or API contract changes.
