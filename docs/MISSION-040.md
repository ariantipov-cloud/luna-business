# Mission 040 — Telegram AI consent retention disclosure

## Outcome

The per-chat consent notice now names the selected provider's relevant API
storage behavior, explains that LUNA sends `store:false`, warns that this is
not a zero-retention guarantee, and links to the provider documentation.
OpenAI's standard abuse-monitoring retention is stated as up to 30 days;
xAI's documented 30-day Responses default is distinguished from the request's
`store:false` setting. The consent version is now v3 so the stored version
identifies the notice the client saw. PostgreSQL will no longer treat v2
consent as current for new Business-chat provider calls. The migration preserves
old records and refuses rollback after a v3 consent has been stored.

## Verification

- Automated tests check the Russian provider-specific notice, links, `store:false`,
  and the 30-day disclosure.
- A synthetic legacy v2 consent is ignored for new provider dispatch; a fresh
  v3 opt-in continues through the existing consent, cost, and privacy gates.
- Tests use provider stubs only. No real Telegram message or provider request
  was sent; API spend for this mission is $0.
- The migration and v3 notice are local branch changes only. Railway Development
  has not received this code or migration.

## Limits and next step

The Railway Development Business-chat gate is enabled and the API deployment
is online, but the v3 notice must be deployed before asking the test account to
opt in. After an approved Development deployment, use only the owner's isolated
test chat to verify notice delivery, explicit OpenAI or xAI opt-in, one synthetic
message, provider routing, opt-out, deletion, and usage settlement. Do not use
client messages. Provider billing should be reconciled separately before
routine customer use; `store:false` is not a provider-wide zero-retention
guarantee.

## Rollback

Migration `0013_business_chat_consent_v3.down.sql` refuses to remove v3 support
when any v3 consent record exists. Disable Business-chat AI before rollback;
remove v3 consent and suggestion records only under the approved retention and
deletion process.
