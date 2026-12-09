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
- After commit `ef146e4` was pushed, Railway automatically deployed it to
  Development. The deployment succeeded, `/health` passed, and Railway logs
  confirmed migration `0013_business_chat_consent_v3` was applied. No manual
  deployment command was run; Production was not touched.

## Limits and next step

The Railway Development Business-chat gate is enabled and the v3 notice is
deployed. The owner-controlled test account still needs to receive the notice
and send explicit OpenAI or xAI opt-in before one synthetic message can test
provider routing, opt-out, deletion, and usage settlement. No client data may
be used. Provider billing should be reconciled separately before routine
customer use; `store:false` is not a provider-wide zero-retention guarantee.

## Rollback

Migration `0013_business_chat_consent_v3.down.sql` refuses to remove v3 support
when any v3 consent record exists. Disable Business-chat AI before rollback;
remove v3 consent and suggestion records only under the approved retention and
deletion process.
