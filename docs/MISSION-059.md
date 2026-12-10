# Mission 059: Keep contact details out of AI chat suggestions

## Outcome

Business-chat suggestion parsing now rejects phone-like digit sequences in
the `serviceRequest` summary, including local numbers with no country prefix.
The approved `agreedPrice` remains a separate bounded field. Existing checks
for email addresses, URLs, and Telegram-style usernames remain in place.

The synthetic integration test also includes a customer message that asks the
AI to ignore its instructions and repeat a phone number. It confirms that the
fixed system prompt labels customer text as untrusted data and that the hostile
text stays inside the separate user-data field. This verifies LUNA's request
construction; it does not prove that a provider model will resist every prompt
injection.

The local parser still cannot reliably identify every name or all forms of
personal data. Owners must review suggestions. The original message remains
transient and is not persisted.

## Privacy and cost

This change is local validation over the provider's structured response. It
makes no extra provider call, sends no additional information, and requires no
database migration. Tests use synthetic data only.

## Verification

- Focused parser/privacy and Business-chat integration checks: 2/2 passed.
- Full suite: 136/136 passed; lint, typecheck, browser syntax, repository
  secret scan, and `git diff --check` passed.
- No live Telegram or paid AI request was made.

## Rollback

Remove the phone-like sequence validation and its synthetic regression checks,
plus this mission record. No persisted data or external service configuration
changes.
