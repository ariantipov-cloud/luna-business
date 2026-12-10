# Development plan v0.2
Status: the local tenant-scoped PostgreSQL foundation, authenticated owner
sessions, services, booking requests, appointment confirmation, and manual
income and expense ledger are implemented and tested with PGlite. Railway
Development Postgres and API, authenticated Telegram Mini App owner login, and
bounded owner-facing AI workflows are verified. This does not certify
Production or real-client readiness.
Proposed stack: TypeScript, Telegram Mini App, Bot API, PostgreSQL, Railway, OpenAI and xAI/Grok. Modular monolith initially.

## Approved product direction: proactive AI

The owner-approved product is a continuously available intelligent business
assistant, not a CRM whose AI works only when manually invoked. This direction
guides the roadmap but does not authorize a broad refactor. See
[PRODUCT.md](PRODUCT.md) for the product requirement and
[ARCHITECTURE.md](ARCHITECTURE.md) for code evidence,
gaps, effort, and deferral costs. Existing roadmap priorities and phase order
remain unchanged.

Recommended architecture sequence, using the existing PostgreSQL and modular
monolith before considering another service:

1. Mission 068 completed the deterministic owner-attention summary; Mission
   069 added privacy-safe Telegram Business message outcome diagnostics.
2. Mission 070 added the first PostgreSQL workspace event/outbox and a
   recoverable in-process worker for booking and appointment changes. It stores
   only opaque event references and a count-only attention snapshot. It does
   not yet deliver owner notifications or maintain AI recommendation state.
3. Mission 071 centralizes the read-only owner's assistant context for its
   existing service, ledger, and calendar intents. Extend this boundary only
   for the approved event scenario, with allowlisted workspace facts, explicit
   consent checks, and structured provenance. Never provide an unrestricted
   database dump or raw customer conversations by default.
4. [Mission 072](MISSION-072.md) adds source freshness and withdrawal to the
   existing opted-in Telegram Business suggestions: edits/deletions redact
   stale extracted facts, and late provider results cannot restore them. The
   generalized recommendation store for CRM/calendar events, cross-domain
   refresh, and the “today needs attention” surface remains planned.
5. [Mission 073](MISSION-073.md) starts the source-independent client model
   with manual, tenant-scoped cards. Notes, interaction history, reminders,
   bookings on the shared card, and any AI use of client context remain later
   work under their own privacy and consent gates.
6. [Mission 074](MISSION-074.md) adds dated owner-only notes to a client card.
   Notes remain outside AI context; edit/delete/retention controls and voice
   input are separate follow-up work.
7. Keep AI dispatch event-triggered, provider-selectable, consent-checked,
   idempotent, bounded by exact pre-call cost reservations, and independent
   from ordinary CRM operations. Owner review remains required for actions.

For an initial field version, the recommended two scenarios are the daily
attention summary and a new, explicitly opted-in client message becoming an
owner-reviewed recommendation/draft. Freed-slot matching, financial analysis,
and other proactive flows can follow after the shared client model and durable
event path are in place. This is a recommended first scope, not a change to the
currently active mission.
0. Validate Telegram business connection, selected chat updates and management entry, consent and data terms, public booking deep link, notification limits. Synthetic data only.
1. Foundation: local HTTP/initData/webhook checks, versioned tenant-scoped PostgreSQL persistence, authenticated owner sessions, and an owner-managed service catalog with public read-only listings are implemented. Missions 004–006 add consent-based booking requests, owner review and confirmation, token-based revocation before or after confirmation, and an anonymous retained calendar interval after confirmed revocation. Mission 008 adds a manual tenant-scoped ledger; entries are not payment processing. Live Telegram and external PostgreSQL verification remain open.
2. CRM and calendar: verified facts vs inferred suggestions; idempotent events; booking concurrency, timezone, working hours, rest days. Mission 073 starts the source-agnostic client model with manual cards containing source/name/contact details and an optional profile or chat link. Mission 074 adds dated owner-only notes to those cards; they are append-only and excluded from AI context. Editing/deletion/retention, interaction history, bookings/reminders on a shared card, voice input, and a permissioned client-context selector remain future work. Owner-selected client context and manually provided conversation excerpts may support reviewed AI recommendations/draft replies only after their privacy, consent, and spend controls are implemented. Core CRM must work without Telegram Business. Instagram and VK integrations are deferred and are not part of the current AI scope.
3. Public booking and finance: the client-facing request and withdrawal pages are implemented in [Mission 025](MISSION-025.md). [Mission 026](MISSION-026.md) adds optional post-visit follow-up consent, an owner-only contact list, and deletion 12 months after the opted-in completed visit. [Mission 027](MISSION-027.md) opens the existing owner-reviewed AI draft flow from those contacts without sending client identity to the provider. A submitted request remains pending and does not reserve availability; the owner separately confirms it. Atomic reservation at request time, rescheduling, campaign attribution, and payment tracking remain open. No revenue is recorded before confirmed payment.
4. Mobile UI and branding; test on real devices with pilot owner. In a later
   presentation-architecture step, add a workspace-scoped declarative
   presentation configuration and shared renderer for layouts, navigation,
   visible modules, imagery, typography, and terminology. Do not build a visual
   constructor or per-specialist app copies in the current AI work.
5. Assistant, retention and marketing: structured outputs, tool permissions, confirmation, token budgets, shareable templates; no autoposting.
   The AI foundation through Mission 036 is deployed to Railway Development; the deployment log confirms migration `0012_business_chat_update_order` was applied. [Mission 012](MISSION-012.md) adds OpenAI and xAI marketing drafts; Missions 013–018 add reusable profiles, owner feedback, selected style examples, discounts, safe availability context, local campaign cards, and campaign ideas. Missions 019–023 add the read-only owner assistant, on-device dictation, and separately confirmed calendar and ledger preparation. Missions 024 and 027 add owner-reviewed generic and opted-in follow-up message drafts with no automatic sending. [Mission 028](MISSION-028.md) implements provider-specific, per-chat consent and manually reviewed booking suggestions; the gate was initially kept off. [Mission 029](MISSION-029.md) adds global/workspace spend reservation and usage accounting. [Mission 030](MISSION-030.md) adds the accessible exact-data review dialog. [Mission 031](MISSION-031.md) verifies eight owner-facing live Development requests across OpenAI and xAI/Grok using only synthetic business data; no client data or customer communication was used. The LUNA ledger recorded provider-reported usage and estimated cost with zero reserved usage; provider invoices were not reconciled. [Mission 032](MISSION-032.md) adds read-only, tenant-scoped appointment count summaries to the owner assistant. [Mission 033](MISSION-033.md) safely reports whether webhook security is configured. [Mission 034](MISSION-034.md) adds owner-only Telegram webhook inspection and guarded manual registration; it refuses to replace a different destination and preserves pending updates. [Mission 035](MISSION-035.md) adds a guarded owner-controlled disconnect. [Mission 036](MISSION-036.md) prevents older or out-of-order Telegram updates from granting consent retroactively or restoring consent after opt-out.
   [Mission 037](MISSION-037.md) makes OpenAI the default for owner-facing AI only after its API key, live flag, and spend guards are ready. Preview remains the default otherwise; a manually selected Grok or preview choice is preserved. Provider selection itself never triggers a request.
   [Mission 038](MISSION-038.md) rechecks Telegram Business-chat consent after spend reservation and immediately before the provider request. If consent was revoked or cannot be checked, LUNA cancels the reservation and sends no message text to the provider.
   [Mission 039](MISSION-039.md) adds a short, mobile-friendly Telegram Business setup checklist to the owner dashboard, including selected-chat scope and least-privilege permission guidance.
   [Mission 040](MISSION-040.md) updates the Telegram AI consent notice with provider-specific retention disclosures and invalidates older consent versions for new provider requests. Railway Development automatically deployed commit `ef146e4`; migration `0013_business_chat_consent_v3` was applied and the API health check passed. A synthetic Business-chat opt-in and message were attempted, but the workspace has no active Telegram Business connection mapping, so no AI suggestion or provider request resulted. After reconnecting the same selected test chat, verify the mapping before resending its opt-in and synthetic message; see [Mission 042](MISSION-042.md).
   [Mission 041](MISSION-041.md) adds a regression test proving that OpenAI and xAI reservations across separate workspaces share the same global monthly cap before provider dispatch.
   [Mission 042](MISSION-042.md) exposes whether a Telegram Business connection update has linked an enabled chat connection to the authenticated workspace, so the owner can distinguish webhook delivery from a registered Business account.
    [Mission 043](MISSION-043.md) adds a regression test proving that a Business message received before its connection is mapped to a workspace creates no AI suggestion and makes zero provider calls.
    [Mission 044](MISSION-044.md) adds a no-dependency repository secret scan to local checks and GitHub CI for common provider keys, Telegram tokens, and other credential formats. It reports filenames and categories only; pattern scanning does not replace provider-side key controls or inspect Git history.
    [Mission 045](MISSION-045.md) distinguishes the Telegram webhook delivery state from the selected Business account's workspace link, and clarifies that Refresh status only checks for the link after the owner reconnects the selected synthetic test chat.
    [Mission 046](MISSION-046.md) explains that the Telegram Business account and LUNA workspace must use the same Telegram owner identity; otherwise the server cannot associate the connection with the workspace.
    [Mission 047](MISSION-047.md) classifies Telegram status-check failures from HTTP status before parsing an error body, with safe owner-facing codes and no Bot API response-body or credential leakage. A read-only owner refresh after commit `4b2d015` returned HTTP 200 and confirmed Telegram Business updates are connected to LUNA; the Business account link is still missing. Nine webhook POSTs returned HTTP 200 during setup, but logs omit update types. The first POST preceded the authenticated owner session by about four minutes, a possible but unconfirmed explanation for the missing link. No AI-provider DNS request is evidenced in that setup window; reconnect the selected synthetic chat under the same Telegram identity as the LUNA owner, then refresh status.
    [Mission 048](MISSION-048.md) labels LUNA's token-based AI spend as an estimate and warns owners that provider invoices may differ; it does not change budget enforcement or make provider calls.
    [Mission 049](MISSION-049.md) puts authenticated LUNA setup before Telegram Business connection in the owner checklist, preventing the normal setup flow from delivering a link before the workspace has bound the Telegram owner identity.
    [Mission 050](MISSION-050.md) rejects oversized paid AI requests before usage reservation, keeping standard-rate estimates from crossing the documented long-context pricing tiers.
    [Mission 051](MISSION-051.md) bounds successful AI provider response bodies at 256 KiB, discards HTTP error bodies, and records malformed or oversized responses as uncertain usage without retrying or switching providers.
    [Mission 052](MISSION-052.md) adds an HTTP integration regression proving that a failed AI campaign request does not prevent an authenticated owner from reading their own service catalog.
    [Mission 053](MISSION-053.md) orders Telegram Business connection-state updates per connection, preserves disabled mappings when disconnects arrive before earlier connects, and accepts a lower update ID after Telegram's documented one-week sequence reset interval. The local suite passed 128/128; CI run #94 and Development deployment `f34cfb04-b330-41dc-9633-66ab1e9eeae8` succeeded, applying migration `0014_business_connection_update_order`; `/health` returned HTTP 200.
    [Mission 054](MISSION-054.md) extends the synthetic AI-outage integration test: after a mock provider failure, an owner can still read services, a client can submit a booking request, and the owner can review it without another provider call. The full local suite passed 128/128; CI run #96 and Development deployment `da9ab060-f3e3-4b6e-8522-9d67fa22f687` succeeded and `/health` returned HTTP 200. No paid API or Telegram request was made.
    [Mission 055](MISSION-055.md) adds one privacy-safe runtime result category for Telegram Business connection updates (`enabled`, `disabled`, `unmapped`, or `stale`); it never logs message content or Telegram identifiers. Synthetic focused checks passed 22/22 and the full local suite passed 129/129. Lint, typecheck, browser syntax, secret scan, and diff check passed. No live Telegram or paid AI request was made.
    [Mission 056](MISSION-056.md) adds owner-triggered sharing of current or saved marketing drafts through the device share sheet, plus local PNG sharing when the browser supports it. Focused checks passed 8/8 and the full local suite passed 134/134; lint, typecheck, browser syntax, secret scan, and diff check passed. No automatic posting, server upload, provider call, customer data, or live share was involved.
    [Mission 057](MISSION-057.md) reminds owners to verify AI marketing claims before sharing and adds regression checks for the shared OpenAI/xAI prompt's no-invention, exact-discount, and no-autoposting rules. Focused marketing/dashboard checks passed 19/19; full local suite 134/134; lint, typecheck, browser syntax, secret scan, and diff check passed. Prompt checks do not guarantee factual accuracy; the owner still reviews the draft.
    [Mission 058](MISSION-058.md) rejects marketing drafts containing digit sequences absent from the current business brief, including numbers from tone examples, while allowing the fixed follow-up idea heading and item numbering. A rejected draft is withheld from the API and receives a specific owner-facing message; LUNA does not retry the paid request. This protects exact supplied prices, discounts, and availability but does not detect spelled-out numbers or other semantic claims; owner review remains necessary. Focused regression checks passed 3/3; full suite 135/135; lint, typecheck, browser syntax, secret scan, and diff check passed. No paid provider request was made.
    [Mission 059](MISSION-059.md) rejects phone-like digit sequences in saved Business-chat service summaries and tests that hostile customer text stays in the provider's data field beneath a fixed untrusted-data instruction. This request-construction test does not prove provider resistance to all prompt injection or detect every name or form of personal data. Focused checks passed 2/2; full suite 136/136; lint, typecheck, browser syntax, secret scan, and diff check passed. No live Telegram or paid AI request was made.
    [Mission 060](MISSION-060.md) shows the maximum LUNA reservation estimate in the live campaign and campaign-ideas review, calculated from the same request and budget policy used before provider dispatch. A changed request or rate policy fails closed before reserving spend. Preflight is provider-free and does not write usage. Focused tests passed 29/29; the full suite passed 138/138; lint, typecheck, browser syntax, secret scan, and diff check passed. No paid AI request was made.
    [Mission 061](MISSION-061.md) extends the same pre-request estimate and fail-closed quote approval to the read-only assistant, customer-message drafts, availability preparation, and ledger-entry preparation. The preview remains provider-free and workspace-scoped; Telegram Business inbound extraction is unchanged. Focused suite 23/23 and full local suite 138/138 passed, along with lint, typecheck, browser syntax, secret scan, and diff check. No paid request was made.
6. Pilot, measure usefulness and costs, fix defects.
7. Admin onboarding, subscription and commercial validation. After the account
   and subscription model is defined, implement the separate platform-owner
   Super Admin area for specialist/workspace management, interface settings,
   access and subscription status, with narrowly scoped cross-workspace
   authorization and an audit trail. Keep entitlement management independent
   from payment integrations: support manual free grants of arbitrary duration,
   extensions, suspension and restoration without deleting workspace data,
   automatic expiry, and a reviewable change history. Later payment adapters
   may extend access only after confirmed payment and must call the same
   entitlement service as manual actions. This is not part of the current AI or
   MVP mission.
8. Before broad commercial onboarding, complete the evidence-based readiness
   audit in [ARCHITECTURE.md](ARCHITECTURE.md), close the release-critical
   identity, tenant-isolation, AI-budget, backup/restore, and operations gaps,
   and verify them with synthetic, real-device, and load checks appropriate
   to each flow. This gate does not expand the current AI mission.
Each mission requires test evidence, changed files, known limitations, rollback notes. No secrets or personal data in this public repo. No NEXUS changes.

For database configuration, migration apply/rollback commands, stored fields,
and the distinction between PGlite tests and an external PostgreSQL check, see
[Mission 001](MISSION-001.md). For owner sessions, see
[Mission 002](MISSION-002.md). For the service catalog and public workspace
page endpoint, see [Mission 003](MISSION-003.md). For client-submitted
booking requests, consent, revocation, and retention, see
[Mission 004](MISSION-004.md).
For owner-managed availability and appointment confirmation, see
[Mission 005](MISSION-005.md).
For the consent version migration, concurrent revocation/confirmation behavior,
local verification, and rollback notes, see
[Mission 006](MISSION-006.md).
For the manual income and expense ledger, see [Mission 008](MISSION-008.md).
For the responsive owner dashboard ledger interface, see [Mission 009](MISSION-009.md).
For the first AI marketing campaign draft flow, provider configuration and live-call gates, see [Mission 012](MISSION-012.md).
For reusable marketing profiles, saved campaign history, owner feedback, and workspace isolation, see [Mission 013](MISSION-013.md).
For one-request owner selection of useful drafts as provider style examples, see [Mission 014](MISSION-014.md).
For the accessible exact-data review dialog before live marketing requests, see [Mission 030](MISSION-030.md).
For bounded live Development verification across owner-facing AI workflows and the business-chat consent boundary, see [Mission 031](MISSION-031.md).
For a read-only owner assistant summary of appointment counts by saved local date and status, see [Mission 032](MISSION-032.md).
For safe owner-facing diagnostics when the Telegram webhook secret is missing, see [Mission 033](MISSION-033.md).
For owner-only webhook inspection, conflict protection, and explicit manual registration, see [Mission 034](MISSION-034.md).
For a conflict-safe Telegram webhook disconnect that preserves pending updates, see [Mission 035](MISSION-035.md).
For fail-closed processing of Telegram updates delivered out of order, see [Mission 036](MISSION-036.md).
For ordered Telegram Business connection enable/disable state and weekly update-ID resets, see [Mission 053](MISSION-053.md).
For redacted Telegram Business connection result diagnostics, see [Mission 055](MISSION-055.md).
For a final consent check before provider dispatch and cancellation of pre-send reservations, see [Mission 038](MISSION-038.md).
For a hard limit on provider response size and safe uncertain-usage handling, see [Mission 051](MISSION-051.md).
For promotion discounts and exact catalog-based price calculation, see [Mission 015](MISSION-015.md).
For optional campaign calendar periods and privacy-preserving availability facts, see [Mission 016](MISSION-016.md).
For client-side branded campaign image cards, see [Mission 017](MISSION-017.md).
For owner-reviewed AI campaign strategy ideas, see [Mission 018](MISSION-018.md).
For the read-only owner assistant tools and its live-provider review gate, see [Mission 019](MISSION-019.md).
For on-device voice input to the read-only owner assistant, see [Mission 020](MISSION-020.md).
For an assistant-prepared availability window with provider review and separate calendar confirmation, see [Mission 021](MISSION-021.md).
For assistant-prepared manual ledger entries and the two-step owner confirmation, see [Mission 022](MISSION-022.md).
For on-device dictation of assistant questions, availability commands, and ledger commands, see [Mission 023](MISSION-023.md).
For owner-reviewed general customer-message drafts with manual copy and no send action, see [Mission 024](MISSION-024.md).
For the mobile-first public booking form, explicit booking consent, and client request withdrawal page, see [Mission 025](MISSION-025.md). For optional follow-up consent, opt-out, owner-only contacts and the 12-month deletion rule, see [Mission 026](MISSION-026.md).

### AI provider pricing baseline

Verified against the providers' public API pricing pages on 2026-12-10:
OpenAI `gpt-6-luna` standard direct API rates are $0.10 per million input
tokens and $0.50 per million output tokens. xAI `grok-4.7` on the global API
endpoint is $2.00 per million input tokens and $6.00 per million output
tokens; xAI also documents a $0.05 fee for Responses requests stopped before
generation for a usage-guideline violation. These match the corresponding
rate variables in `.env.example`. LUNA uses the standard OpenAI endpoint and
xAI's global endpoint; it does not request priority processing. [OpenAI model
pricing](https://developers.openai.com/api/docs/models/gpt-6-luna), [OpenAI
API pricing](https://developers.openai.com/api/docs/pricing), and [xAI API
pricing](https://docs.x.ai/developers/pricing).

OpenAI applies higher rates above 272,000 input tokens; xAI applies its long-
context tier at 200,000 prompt tokens. Mission 050 adds a fail-closed upper
bound of 180,000 estimated input tokens (UTF-8 request-body bytes plus framing
reserve), rejecting larger paid requests before reserving spend. This leaves a
margin below both documented tiers; it does not replace rechecking prices and
context thresholds before changing models, endpoints, or request-size limits.
These calculations remain estimates, not provider invoice reconciliation.
Current provider account balances were not checked, and no paid request was
made for this verification.

### Provider data retention

LUNA's Responses API requests set `store: false`. This prevents the response
from being persisted as API application state for later retrieval, but it does
not establish zero retention across all provider processing. OpenAI documents
that standard abuse-monitoring logs may include prompts and responses and are
normally retained for up to 30 days; Zero Data Retention and Modified Abuse
Monitoring require provider approval and account configuration. xAI documents
30-day storage for Responses by default and describes `store` as the control
for later retrieval; its Enterprise offering lists Zero Data Retention as a
separate admin control. Do not describe `store: false` as a provider-wide
zero-retention guarantee. Do not send client records, chat content, or other
customer personal data to either provider until the consent design and the
applicable provider retention settings have been explicitly reviewed.

Sources: [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data),
[xAI Responses API](https://docs.x.ai/developers/rest-api-reference/inference/responses),
and [xAI API controls](https://x.ai/api).

The current booking consent notice is `booking-request-v3`. A submitted
request stores the selected service, preferred date/time and offset, client
name, one contact method/value, consent version/time, opaque request/workspace
references, timestamps, and only a SHA-256 hash of the private code shown once
at submission. Full withdrawal clears the hash. Stopping optional follow-up
does not consume the ability to withdraw the booking. A cancelled appointment,
a completed visit without follow-up consent, or an expired follow-up period
clears the client's name and contact details while retaining the code hash so
the client can still withdraw the remaining booking metadata. Full withdrawal
also clears the selected service and preferred time on pending requests; an
appointment already confirmed can remain as non-identifying calendar metadata.
See [Mission 004](MISSION-004.md), [Mission 005](MISSION-005.md), and
[Mission 026](MISSION-026.md) for the detailed retention behavior.

## Mission 062 — Telegram status refresh feedback

[Mission 062](MISSION-062.md) makes the owner-facing Telegram status check show
when all read-only status and suggestions requests finish. The accessible
result distinguishes webhook delivery from the workspace's Business account
link and reports failed checks without reusing stale state. It does not alter
Telegram settings or send AI/customer requests.

## Mission 063 — Opaque Telegram Business connection IDs

[Mission 063](MISSION-063.md) aligns application and PostgreSQL validation
with Telegram's documented string ID: LUNA accepts the exact value up to its
local 256-code-point safety limit and rejects controls, while keeping workspace
IDs strictly validated. Migration `0015_opaque_business_connection_ids`
widened the two connection-ID checks. Focused checks passed 22/22 and the full
local suite passed 145/145; lint, typecheck, browser syntax, secret scan, and
diff check passed. Tests use synthetic IDs only. No live Telegram request or
paid AI request was made. The format mismatch is a plausible mapping failure
mode, not a confirmed explanation for the owner's unlinked live chat.
GitHub Actions CI #108 passed. Railway Development deployment
`7d668b92-bd21-4c63-9723-44153e36193e` succeeded, applied migration `0015`,
and served `/health` and `/owner` with HTTP 200.

## Mission 064 — AI data-flow and Telegram mapping review

[Mission 064](MISSION-064.md) records a read-only privacy-boundary audit of
owner-triggered AI workflows and Telegram Business inbound processing. The
review found that owner workflows use workspace-scoped business facts and do
not fetch client names or contacts for provider context; owner-authored text
can still contain personal information and must be reviewed in the exact-data
preview. The separate Business-chat path requires provider-specific per-chat
consent and rechecks it before dispatch. The Development owner status still
shows the Business account unmapped; webhook HTTP 200 responses did not prove
that a connection update was processed. No code, schema, or runtime behavior
changed, and no provider request or customer message was sent.

## Mission 065 — Owner-visible AI usage summary

[Mission 065](MISSION-065.md) moves the current workspace's tracked monthly AI
cost and reserved amount into a shared owner-dashboard section, refreshes it
after owner-triggered AI requests, and exposes it through a read-only endpoint
bound to the signed-in workspace. The display fails closed when accounting is
missing or unavailable; it is not provider invoice reconciliation. Focused
checks passed 20/20, dashboard checks 3/3, and the full local suite 148/148;
lint, typecheck, browser syntax, secret scan, and diff-check passed. GitHub CI
passed for the code commit and latest documentation head. Development deploys
for both succeeded; current read-only checks returned /health, /owner, and the
summary asset with HTTP 200, and the unauthenticated summary endpoint with
HTTP 401.

## Mission 066 — OpenAI Business-chat dispatch

[Mission 066](MISSION-066.md) adds a synthetic HTTP integration check for the
primary OpenAI Business-chat path. It proves provider-specific consent,
no-call-on-consent, OpenAI-only dispatch, shared spend reservation, and an
owner-visible suggestion. Focused tests passed 5/5 and the full suite 149/149;
lint, typecheck, browser syntax, secret scan, and diff-check passed. The test
uses the real SQL-backed usage ledger with synthetic provider usage: the local
workspace summary records $0.000013 and no remaining reservation under a
synthetic $5 cap. This is not an external API charge. CI and Development
deployment `d5575e74-797d-4f29-a606-680750d42c42` succeeded for the SQL-backed
ledger follow-up; the latest Development deployment for documentation commit
`4405ac7` also succeeded. `/health` returned HTTP 200 and API/Postgres are
online. This synthetic ledger test is not a live Telegram or provider test;
the current owner workspace now reports a persisted Telegram Business mapping.
Live AI dispatch in that workspace still requires a client opt-in and a
separately reviewed end-to-end test.

## Mission 067 — Telegram Business connection verification

[Mission 067](MISSION-067.md) adds a read-only owner diagnostic for the exact
Business connection saved in PostgreSQL. On explicit “Refresh status”, LUNA
compares the stored owner with the authenticated Mini App owner, then calls
Telegram `getBusinessConnection` only when that comparison succeeds. The
result checks the returned connection ID, Telegram owner, `is_enabled`,
`can_read_messages`, and `can_reply`, while the UI and API never expose IDs.
No record or owner mismatch skips the Telegram lookup. The initial checks
passed 30/30; after the optional-rights fix, focused controller tests passed
26/26, the Telegram status formatter tests passed 7/7, and the full suite
passed 160/160. The first live owner refresh confirmed
the saved mapping but returned a generic failure for the remote lookup.
Telegram documents BusinessBotRights as optional true-only fields, so the
follow-up now treats omitted rights as disabled and still rejects malformed
values. A read-only Development refresh after the fix confirmed the stored
owner matches the authenticated Mini App owner, and Telegram returned the same
enabled connection for that owner. The owner screenshot now shows the selected
synthetic chat, mark-as-read enabled, and reply disabled. The Bot API defines
`can_read_messages` as permission to mark incoming messages as read, not as a
prerequisite for receiving `business_message` updates; the previous dashboard
gate was incorrect. The latest owner status refresh reports the workspace link
exists but could not verify the saved connection or remote permissions; no
settings were changed, and another reconnect is unnecessary. Read-only Railway
HTTP logs for 2026-12-09 show ten `/telegram/webhook` POST requests with HTTP
200, including eight between 15:46 and 15:49 UTC. Proxy logs omit update types
and bodies, so they do not prove that a `business_message` was processed. The
owner dashboard requested the suggestions list afterward, but its response
content is not in access logs. A DNS sample for the same window does not
establish whether a paid AI request occurred; actual spend remains unverified.
Mission 069 adds safe outcome categories for a fresh test. No setting change or
reconnect is needed.

## Mission 068 — Deterministic owner-attention summary

[Mission 068](MISSION-068.md) adds a workspace-scoped, provider-free summary to
the owner dashboard: pending booking requests, confirmed appointments in the
next 24 hours, reviewable AI suggestions, and opted-in follow-up contacts. It
returns category counts and timestamps only, deriving workspace scope from the
authenticated owner session. It refreshes when the dashboard loads, regains
focus, or returns to the foreground, and after the relevant owner actions. The
focused tests passed 14/14 and the full suite 164/164; lint, typecheck, browser
syntax, secret scan, and diff-check passed. The counts do not constitute a
general proactive recommendation lifecycle. GitHub CI run `48525059209` and
Railway Development deployment `04c79cc6-f770-4068-aff3-770fd8e1169a` both
succeeded for commit `77781bcfa1d88ff6862e1cbddde8c7932991d013`. API and
PostgreSQL were online with no pending work; `/health` and `/owner` returned
HTTP 200. No paid AI request or Production change was made.

## Mission 069 — Privacy-safe Telegram Business message diagnostics

[Mission 069](MISSION-069.md) adds one transient structured result for a new
Telegram Business client message: `received`, `unmapped_or_disabled`,
`duplicate`, `consent_required`, `provider_unavailable`, `suggestion_ready`, or
`suggestion_unavailable`. The diagnostic contains only the fixed result
category; it excludes message text, client label, Telegram/workspace/chat/update
IDs, provider, and model. It is emitted after processing and cannot change the
webhook acknowledgement. The purpose is to distinguish future HTTP delivery
from message mapping, consent/provider gates, and AI handling without retaining
message data. The historical December 9 POSTs cannot be
reclassified by this change. The focused suites passed 18/18 and the full
local suite passed 165/165; lint, TypeScript typecheck, browser syntax, and
secret scan passed. No live Telegram message or paid provider request was made
for local verification. GitHub CI run `48531039804` passed for commit
`58a3c5a53e99d2facc9e9bd38db4ecbf7ce8ace5`. Railway Development deployment
`ecd94155-227d-4981-ba5f-ff4695a52c9a` succeeded; API and PostgreSQL are online,
no work is pending, and `/health` and `/owner` returned HTTP 200. PR #19 remains
draft and unmerged. Historical December 9 provider spend remains unverified.

## Mission 070 — Durable workspace events and attention refresh

[Mission 070](MISSION-070.md) adds migration `0016_workspace_event_outbox`.
Public booking creation and appointment confirmation, cancellation, and
completion enqueue one workspace-scoped event in the same transaction as the
domain change. A worker in the existing server claims jobs using
`FOR UPDATE SKIP LOCKED`, recovers expired leases after restart, and retries
with bounded backoff up to five attempts. It rebuilds an internal count-only
attention snapshot; the owner API continues to calculate its visible summary
from current records. No new service, AI/Telegram call, customer message, or
notification delivery was added. The full local suite passed 168/168; lint,
typecheck, browser syntax, secret scan, and `git diff --check` passed. GitHub
Actions CI run `48538423972` passed for commit
`2925685598d863a3d13bfba302935b88149c1089`. Railway Development deployment
`26ab0dd8-d7f4-40c3-9214-f29c60dc6f1c` succeeded and applied migration
`0016_workspace_event_outbox`. The API and PostgreSQL are online with no
failures or pending work; `/health` and `/owner` returned HTTP 200. PR #19
remains draft and unmerged. No paid AI or Telegram request was made; Production
and NEXUS were not touched.

## Mission 071 — Permissioned owner-assistant context selector

[Mission 071](MISSION-071.md) centralizes read-only owner-assistant context
selection behind the authenticated owner session. It keeps service facts,
calendar counts, and ledger aggregates bounded and tenant-scoped, and queries
only the domain selected by the parsed intent. Client details, notes, and
conversation text are not loaded. Other AI flows retain their existing
task-specific context builders; the shared cross-domain selector is a future
extension. Focused selector tests passed 3/3 and the full suite passed
171/171; lint, typecheck, browser syntax, secret scan, and `git diff --check`
passed. GitHub Actions CI run `48540457520` passed for commit
`f4cbacc168398a11837c0bc48eed9e0c2fc0de58`. Railway Development deployment
`6e730d7d-739d-4bf0-a938-def54fbd98e0` succeeded; no migration was needed, the
API and PostgreSQL are online with no pending work, and `/health` and `/owner`
returned HTTP 200. PR #19 remains draft and unmerged. No paid AI or Telegram
request was made; Production and NEXUS were not touched.

## Product requirement audit — voice input and owner notifications (2026-12-10)

Requirements are recorded in [PRODUCT.md](PRODUCT.md); this audit does not
change the active AI mission or implement these modules.

- **Voice input — partially implemented.** `public/assistant-dashboard.js`
  reuses one capture routine for the read-only assistant question, availability
  command, and ledger-entry command. It requires a secure context plus the
  browser's on-device `SpeechRecognition` capabilities (`available()` and
  `processLocally`), inserts a transcript into the field, and asks the owner to
  review it. There are no voice controls for client creation, notes, bookings,
  reminders, manual finance entry, or customer-message drafts. No real-device
  compatibility test inside Telegram Mini App on iOS or Android is recorded.
  Browser support is partial and varies; keep typing as the fallback and verify
  actual Telegram clients before claiming mobile compatibility.
- **Owner Telegram notifications — not implemented.** Current Telegram Bot API
  calls in `src/telegram/webhook-control.ts` include webhook inspection,
  registration, disconnection, and read-only Business connection lookup. There
  is no notification sender, notification-specific delivery queue,
  event deduplication, delivery state, or owner category preferences. The
  generic booking/calendar outbox added in Mission 070 is not a delivery queue.
  Follow-up contacts are shown for owner review;
  LUNA does not send reminders automatically. The only periodic server timer
  found is privacy cleanup in `src/server.ts`.
- **Required before owner notifications ship:** explicit owner bot-message
  permission/onboarding; tenant-scoped notification preferences and event
  identifiers; durable queued delivery, bounded retries, duplicate protection,
  and delivery/failure status. Keep this separate from client messaging: no
  automatic client replies or outreach are authorized by the owner-notification
  requirement.

Compatibility evidence checked 2026-12-10: Telegram documents Mini App WebView
inspection for both iOS and Android, but that does not certify Web Speech API
support. Current browser-compatibility references classify speech recognition
as limited/partial and show no dependable Safari-on-iOS support. The code's
stricter on-device API requirements make real-device tests essential. See
[Telegram Mini Apps](https://core.telegram.org/bots/webapps),
[MDN Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API),
and [Can I Use: Speech Recognition](https://caniuse.com/speech-recognition).

## Mission 072 — Telegram suggestion freshness

   [Mission 072](MISSION-072.md) binds existing opted-in Telegram Business AI
suggestions to source messages using a workspace-keyed HMAC fingerprint. An
edit or deletion marks only the matching suggestion stale, clears the
fingerprint and extracted client facts, and replaces the client label with a
generic one. The owner UI explains that the suggestion was withdrawn. Pending
completion is restricted to current source rows, so a late provider result
cannot restore cleared facts. Migration `0017_business_chat_recommendation_freshness`
adds the state and database redaction constraint. This does not add the general
cross-domain recommendation feed or proactive CRM event processing.

Focused Telegram Business tests passed 5/5 and the full suite passed 171/171.
Lint, TypeScript typecheck, browser syntax, secret scan, and `git diff --check`
passed. GitHub Actions CI #131 passed for commit
`f2144c7b5f1d19d859edd8c1d419fada735ff64b`. Railway Development deployment
`e7bc43cf-70fa-4333-8cc7-3a219b15a642` succeeded; API and PostgreSQL are
online with no pending work or failures, and `/health` and `/owner` returned
HTTP 200. PR #19 remains open, draft, and unmerged. No paid AI or Telegram
request was made; Production and NEXUS were not touched.

## Mission 073 — Source-independent manual client directory

[Mission 073](MISSION-073.md) adds an authenticated owner form and API for
manual client cards with a source label, name, optional contact and HTTPS
profile/conversation link. Storage is workspace-scoped with bounded
pagination; source labels do not connect Telegram, Instagram, VK, or any other
channel. Client cards are not sent to AI and are not yet joined to bookings,
interaction history, or reminders. Focused tests passed 4/4 and the full suite
175/175; lint, typecheck, browser syntax, secret scan, and diff check passed.
CI #133 passed for code commit `97d8fe7`; Development deployment
`4332f0c7-434f-4130-9da6-7beed0ac07c5` succeeded, with `/health` and `/owner`
returning HTTP 200.

## Mission 074 — Owner-only client notes

[Mission 074](MISSION-074.md) adds authenticated, workspace-and-client-scoped
dated notes, with bounded create/list API routes and a private notes panel in
each client card. Notes remain out of AI context and logs. The first increment
is append-only: edit/delete/export/retention, voice input, and AI use remain
unimplemented. Focused client/dashboard tests passed 9/9; the full local suite
passed 176/176; lint, typecheck, browser syntax, secret scan, and diff check
passed. GitHub Actions CI run `48563086766` passed for commit `b3691c4`.
Development deployment `4fe73dcb-d65d-46b3-910f-59d69f5af6dc` succeeded;
API and PostgreSQL are online with no pending work. Read-only `/health` and
`/owner` returned HTTP 200, the deployed dashboard script includes client-note
controls, and the unauthenticated notes API returned 401. No note was created
in Development. No AI or Telegram API request was made; API cost was $0.
