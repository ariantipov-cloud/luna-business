# LUNA commercial architecture review

**Application snapshot:** branch `codex/owner-ai-assistant`, audit refreshed
2026-12-10 through Mission 074. This is an evidence-based audit, not a production
certification.
Mission 063 removes an undocumented ASCII/64-character assumption from
Telegram Business connection IDs. Application validation now treats them as
opaque strings up to a local 256-code-point bound; migration `0015` widens the
database constraints, and rollback fails if stored IDs do not fit the previous
format. This fixes a code-level compatibility risk but does not establish the
cause of the previously unlinked live test chat: no real ID or Telegram update
was inspected. CI #108 passed; Railway Development deployment
`7d668b92-bd21-4c63-9723-44153e36193e` applied migration `0015`, and its
`/health` and `/owner` pages returned HTTP 200. The service is healthy with no
pending Development work; Production was not touched.
Mission 064 audits provider-bound data in the owner AI workflows and the
separate Telegram Business message path. Owner routes scope business facts to
the authenticated workspace and avoid fetching client names/contact details
for provider context; arbitrary owner-authored text can still include personal
information, so exact-payload review remains necessary. Business-chat dispatch
requires provider-specific per-chat consent and a final consent check. Mission
064 observed no workspace mapping at that time; sampled HTTP 200 responses did
not then prove an update had been processed. The current authenticated owner
dashboard now reports a saved Business mapping. Webhook request logs still
omit update type/body, so Mission 067 adds a direct read-only check against the
stored connection and Telegram's current Business connection record. See
[Mission 064](MISSION-064.md) and [Mission 067](MISSION-067.md).
Mission 065 adds a single owner-facing summary of the current workspace's
monthly LUNA-tracked AI cost and reserved amount, refreshed after owner AI
requests. The endpoint derives workspace scope from the authenticated owner
session and rejects caller-provided tenant selectors. The summary does not
reconcile provider invoices and is not a cross-workspace Super Admin report;
those remain separate commercial-readiness requirements. The local suite and
static checks pass; CI and Development verification pass. See
[Mission 065](MISSION-065.md).
Mission 067 adds an owner-only, read-only Telegram Business diagnostic on
explicit status refresh. It queries PostgreSQL for the workspace's latest
saved connection, compares its Telegram owner to the authenticated Mini App
owner, and calls Bot API `getBusinessConnection` only after that match. LUNA
checks returned connection ID, owner, enabled state, read-message permission,
and reply permission without returning Telegram IDs or changing settings.
The first live owner refresh confirmed the saved mapping but could not verify
remote permissions. Follow-up code honors Telegram's optional true-only
BusinessBotRights fields: omitted rights are disabled, malformed values still
fail closed. A live read-only Development refresh confirmed the saved
connection and owner match, and that the remote connection is enabled.
Telegram's official Bot API defines `can_read_messages` as permission to mark
incoming messages as read, not as permission to receive `business_message`
updates. The owner screenshot shows only one selected test chat, mark-as-read
enabled, and reply disabled; the earlier dashboard advice that mark-as-read
was required for AI suggestions was mistaken. The owner now reports that the
latest refresh confirmed the active workspace link and owner match. Recent
Development logs show one transient 502 followed two seconds later by a
successful connection diagnostic. The latest 101 HTTP records contain no
`/telegram/webhook` POST and the latest 101 runtime records contain no
`telegram_business_message` category, so receipt of a new test-chat message
remains unproven. Railway's name-only listing shows `OPENAI_API_KEY` and the
live AI/spend-policy variable names without revealing values. The effective
flag and guard states remain unverified and need a safe owner-status check
before any paid test. No reconnect or `can_read_messages` change is needed.
Mission 069 adds fixed, privacy-safe message outcome
categories for a fresh check. No live AI test is authorized yet. See
[Mission 067](MISSION-067.md) and
[Mission 069](MISSION-069.md).

Mission 068 adds a deterministic attention summary from current workspace
records to the owner dashboard. It uses no AI call or external worker and
returns counts only. This is a first visible daily-priority surface, but it
does not generate recommendations from domain events. Mission 070 adds the
first transactional workspace event/outbox for booking and appointment
changes. An in-process recoverable worker refreshes an internal count-only
attention snapshot. Mission 071 centralizes the read-only owner's assistant
context selection for services, calendar aggregates, and ledger summaries.
The visible API still computes its summary from current records; there is no
general recommendation lifecycle or owner-notification delivery. See
[Missions 068](MISSION-068.md), [070](MISSION-070.md), and
[071](MISSION-071.md).

Mission 069 adds a transient runtime result category for incoming Telegram
Business messages: received, unmapped/disabled, duplicate, consent required,
provider unavailable, suggestion ready, or suggestion unavailable. It logs no
content, identity, workspace/chat ID, update ID, provider, or model. This helps
classify future webhook tests without retaining message data; it does not
classify historical requests or prove the live AI call's cost. See
[Mission 069](MISSION-069.md).

## Channel-independent client CRM

Client records are workspace-scoped product data, not an extension of the
Telegram Business connection. Keep manual client creation, notes, interaction
history, bookings, and reminders available across all sources. Store a source
label, basic owner-entered identity/contact data, and an optional profile or
conversation URL on one client card. Future channel adapters can attach to the
shared model; do not build Instagram or VK connectors in the current phase.

AI may use only client context the owner selects for a specific recommendation
or draft, subject to the existing consent, provider, spend-reservation, and
manual-review gates. Manually supplied conversation excerpts remain
untrusted input; the owner reviews the generated draft and sends any message
outside LUNA. Mission 073 implements the first source-independent directory
slice: authenticated, workspace-scoped manual records with source, name,
optional contact, and an HTTPS profile/conversation link. Mission 074 adds
dated owner-only notes attached through a composite client/workspace key.
Bookings, interaction history, reminders, source adapters, editing/deletion,
retention controls, voice input, and AI use of these records remain
unimplemented.

## Approved direction: LUNA as a proactive business assistant

The product owner has approved the direction in [PRODUCT.md](PRODUCT.md): LUNA
must use business modules as a shared, permissioned context and proactively
surface useful next steps, not depend on the owner opening a dedicated AI
screen. The current architecture only partially supports this. The owner
dashboard is a set of management sections; owner-facing campaign, assistant,
availability, ledger, and general-message AI requests are manually started.
Telegram Business messages are the only existing inbound event that can
trigger AI work, and that path still requires an enabled connection, per-chat
provider consent, spend approval, and an owner review of the result.

Current code evidence: `src/updates.ts` processes Telegram events
synchronously and deduplicates their Telegram update IDs; `processed_updates`
is an inbound webhook watermark, not a general domain-event queue. Migration
`0016_workspace_event_outbox` now stores fixed booking/calendar event types and
opaque aggregate references; enqueueing shares the booking/appointment
transaction. `src/workspace-event-worker.ts` claims leased jobs with
`SKIP LOCKED`, retries failures up to five attempts, and rebuilds count-only
attention snapshots inside the existing service. It does not yet process AI
message events, schedules, general recommendations, or owner notifications.
`src/owner-context.ts` now selects bounded, intent-specific facts for the
read-only owner assistant. Marketing, message drafts, availability, ledger
preparation, and Business-chat AI still have task-specific context builders;
there is not yet one cross-module allowlisted selector. `public/owner-dashboard.html` does not
provide AI-generated personalized attention. Mission 068 adds only a
deterministic count summary of current owner work. The current AI spend ledger,
consent checks, provider adapters, per-chat suggestion storage, and tenant
scoping are reusable foundations, not evidence that proactive cross-module
intelligence is already implemented.

### Architecture checkpoint — 2026-12-10

- **Aligned today:** the shared PostgreSQL-backed modular monolith already has
  workspace-scoped CRM/booking data, bounded AI adapters, consent gates,
  pre-call spend reservations, Telegram update deduplication, owner-reviewed
  message suggestions, and the Mission 068 attention summary. AI outages do
  not disable ordinary booking or CRM paths.
- **Still required for the approved proactive product:** the transactional,
  workspace-scoped event/outbox with recoverable job state is now present for
  booking and appointment changes. A reusable allowlisted business-context
  selector and persisted recommendation freshness, expiry, and deduplication
  across triggers are still required. Owner notifications need their own
  durable delivery and category preference path. The Telegram update watermark
  remains separate from these components.
- **Simplest safe architecture:** keep PostgreSQL and the existing service;
  the first small outbox and recoverable worker now use this design, without a
  paid queue or second service. Store event references rather than raw chat content, and
  reserve paid AI only for an opted-in, event-specific analysis. The evidence
  matrix below estimates this core at M (4–10 engineer days); reliable owner
  notification delivery is a separate M–L (2–6 week) release gate.
- **Safe to defer:** Instagram/VK adapters, complex financial analysis,
  generalized recommendations beyond the first bounded scenarios, deep
  workspace interface customization, and Super Admin implementation. Keep
  their boundaries documented while the first field scenarios are built.

Mission 071 implements the first scoped context selector after this
checkpoint; Mission 073 adds a source-independent client identity foundation.
Extend either only for an approved field scenario and explicit permission
policy. No additional architecture service or paid infrastructure is needed
for the current direction.

The lowest-complexity path is PostgreSQL-backed event and recommendation state
plus a recoverable worker inside the existing modular monolith. Do not add
Redis, a separate worker service, continuous polling of AI providers, or broad
cross-domain context loading for the first field scenarios. Persist only event
references and minimum required data; assemble current facts at processing
time under workspace authorization. Each recommendation needs a stable
deduplication key, source fingerprint, lifecycle state, expiry, and a rule for
refreshing or withdrawing it when its sources change. AI results should be
reused while their inputs remain current.

For the first field version, the recommended narrow pair is: (1) a daily
attention summary built primarily from deterministic facts and current
recommendations, and (2) an explicitly opted-in new-message event that creates
an owner-reviewed recommendation/draft. Do not match newly free windows to
clients until a client interest model and safe matching rules exist. Do not send
owner alerts until delivery is durable and the owner has explicitly opted in.
Earlier Telegram mapping observations in the historical AI-provider audit row
below are superseded by the live Mission 067 result above.

| Proactive capability | Current evidence and gap | Effort | Cost of deferral | Timing |
| --- | --- | --- | --- | --- |
| Durable workspace events and background work | **Partially implemented.** Migration `0016_workspace_event_outbox` records booking creation and appointment confirmation/cancellation/completion in the same transaction as each domain write. `src/workspace-event-worker.ts` uses `SKIP LOCKED`, 60-second leases, five-attempt bounded backoff, and startup recovery. It refreshes a count-only snapshot; the owner API still reads live facts. Telegram message events, follow-up expiry schedules, notification delivery, broader event coverage, and production/load recovery checks remain open. Evidence: `src/workspace-event-worker.ts`, `src/repository.ts`, `src/postgres-repository.ts`, `migrations/0016_workspace_event_outbox.up.sql`, `test/workspace-event-outbox.test.ts`. | S–M to extend event coverage and consume events in approved workflows; 4–10 engineer days for the full proactive event/recommendation pipeline | High once multiple proactive workflows exist: unqueued changes can be missed, while stale retries or duplicate effects can erode trust. | Before multiple scheduled or proactive workflows; no extra service is required. |
| Shared permissioned business context | **Partially implemented.** Mission 071 adds a shared, read-only selector for the owner assistant's bounded services, ledger, and calendar intents. Mission 073 adds manual client cards and Mission 074 adds owner-only notes, but neither is exposed to AI. Other AI workflows still use task-specific context builders. Evidence: `src/owner-context.ts`, `src/assistant.ts`, `src/clients.ts`, `src/client-notes.ts`, migrations `0018_client_records` and `0019_client_notes`, `test/owner-context.test.ts`, `test/clients.test.ts`. | M (4–10 days) to add policy-bound client facts for one approved scenario; additional effort per record type | Medium to high: uncoordinated selectors can diverge in privacy rules or use stale/incomplete context. | Before the first client-context recommendation; select only required facts and require the applicable consent and spend checks. |
| Recommendation lifecycle and intelligent home summary | **Partially implemented.** Mission 068 adds a deterministic, count-only owner summary; consented Telegram Business messages can create owner-reviewed suggestions when mapping, consent, provider, and spend gates pass. There is still no general recommendation feed, source fingerprint, stale/withdrawn state, or lifecycle deduplication across domains. Evidence: `src/owner-attention.ts`, `src/business-chat.ts`, `src/repository.ts`, `public/owner-dashboard.html`, `public/owner-dashboard.js`. | M (4–10 days) for one event-backed lifecycle and two bounded field scenarios | Medium: the product continues to feel like separate CRM screens, while repeated or outdated advice can undermine trust. | Before the field pilot that claims proactive help. |
| Reliable owner notifications | **Not implemented.** No notification sender, notification-specific queue, preferences, idempotent delivery state, or retry policy is present. The generic Mission 070 booking/calendar outbox is not a notification sender. Evidence: `src/telegram/webhook-control.ts`, `src/server.ts`, migrations `0001`–`0019`. | M–L (2–6 weeks) including owner opt-in, categories, delivery state, retries, and tests | High if important reminders are silently lost or duplicated; low before notification features are offered. | After the first two feed scenarios are stable and owner bot-message permission is implemented. |

### Decisions from this architecture checkpoint

- **Now:** preserve the modular monolith and PostgreSQL; do not add a paid queue
  or another service. Missions 068–070 establish a deterministic owner summary,
  privacy-safe message diagnostics, and the first durable booking/calendar
  event path.
  The historical test window confirms HTTP delivery but not update type or AI
  outcome. Before adding further proactive workflows, extend event coverage
  and add recommendation freshness/deduplication in the existing database;
  select allowlisted context and process it with the existing recoverable
  worker.
- **Before the field pilot:** the owner should confirm the recommended first
  scenario pair. The recommended first pair remains the daily attention summary
  and consented new-message recommendation/draft. Mission 069's diagnostic is
  now deployed to Development; one fresh synthetic message is needed to read
  the event outcome. The diagnostic will show if chat consent is missing or
  AI is disabled, without making a paid call in either case. This is a
  product-scope check, not a
  reason to add a paid queue or broaden the implementation now.
- **Later:** choose notification categories and delivery wording, add Instagram
  or VK adapters, and decide whether a separate worker or queue is justified
  by measured load. Final branding, complex financial analysis, and broader
  predictive features remain later product decisions.

## Voice input and owner notifications

The owner dashboard has one reusable, on-device dictation routine for three
assistant inputs (question, availability command, and ledger-entry command).
Other core forms have no voice controls. The code requires secure context and
specific Web Speech on-device APIs; the Telegram Mini App has not been verified
on physical iOS or Android devices. Browser documentation does not establish
support in Telegram's embedded WebViews, so graceful typing fallback and
real-device validation are required before claiming compatibility.

Owner notifications through Telegram while the Mini App is closed are not
implemented. The bot client currently calls only `getWebhookInfo`, `setWebhook`,
and `deleteWebhook`; there is no `sendMessage` path or notification-specific
queue, preference store, event deduplication, or delivery tracking. The generic
booking/calendar outbox added in Mission 070 does not send alerts.
Follow-up contacts are surfaced for owner review only. The product requirement
is to add owner-only notifications for selected categories using durable,
workspace-scoped, idempotent delivery, bounded retries, and minimal payloads.
This must remain separate from any client messaging feature.
Mission 053 adds per-connection Telegram Business update watermarks and disabled
connection tombstones. Synthetic checks cover stale enable-after-disable
ordering and the documented weekly update-ID reset. The full local suite passed
128/128 with lint, typecheck, browser syntax, secret scan, and diff checks;
GitHub Actions CI run #94 succeeded and Railway Development deployment
`f34cfb04-b330-41dc-9633-66ab1e9eeae8` applied migration
`0014_business_connection_update_order`. The API and PostgreSQL are online with
no pending Railway work; `/health` returned HTTP 200. No live Telegram check or
paid AI request was made.
Mission 054 extends the synthetic provider-outage regression: after a mocked
HTTP 503, an owner can still read services, a public booking request can be
submitted, and the owner can review it without another provider call. The full
local suite passed 128/128; CI run #96 passed and Development deployment
`da9ab060-f3e3-4b6e-8522-9d67fa22f687` succeeded with `/health` returning HTTP
200. No paid provider or Telegram request was made.
Mission 055 adds a single redacted result category to Railway logs for new
Telegram Business connection updates. It emits no Telegram identifiers or
message content and does not log ordinary Business messages. Local tests,
typecheck, lint, browser syntax, secret scan, and diff checks passed; no live
Telegram or paid AI request was made.
Mission 056 adds owner-triggered local campaign sharing, and Mission 057 adds a
visible owner-review reminder for AI marketing claims. Mission 058 rejects a
marketing draft when any digit sequence is absent from the approved brief,
withholds the rejected text from the API response, and gives a safe error that
warns a provider request may still have used credits. This deterministic check
does not detect spelled-out numbers or semantic claims and is not a fact checker.
The Mission 058 local suite passed 135/135; lint, typecheck, browser syntax,
secret scan, and diff checks passed. CI run #101 succeeded. Development
deployment `7e57ed36-1f53-417d-ae29-173ad77c591b` succeeded with API and
PostgreSQL online and no pending work; `/health`, `/owner`, and `/api-errors.js`
returned HTTP 200. The served error map contains the numeric-claim message. No
paid AI request or Telegram request was made.
Mission 059 expands the local Business-chat output filter to reject phone-like
digit sequences without requiring a country prefix. Synthetic tests verify
that injected customer instructions stay in the user-data portion of the
request while the system instruction remains fixed. The checks do not prove
that a provider resists every injection attempt or detect every name or form of
personal data; human review remains required. Focused checks passed 2/2; full
suite 136/136 and lint, typecheck, browser syntax, secret scan, and diff-check
passed. No database change, live Telegram request, or paid AI request was made.
Mission 060 adds a server-calculated upper-bound reservation estimate to the
live marketing review for campaigns and campaign ideas. The estimate uses the
same request body, configured model rates, input bound, output limit, and
selected useful style examples as the provider request. A quote is bound to
the current request and spend policy; a stale quote is rejected before spend
reservation or provider dispatch. Preflight makes no provider request and
writes no usage. Focused checks passed 29/29; the full suite passed 138/138;
lint, typecheck, browser syntax, secret scan, and diff-check passed. No paid
request was made. The estimate is not provider invoice reconciliation.
Mission 061 extends the same server-calculated reservation estimate and quote
binding to the owner assistant, generic message drafts, availability
preparation, and ledger-entry preparation. Owner review fails closed if its
facts/command or estimate is missing or stale, before reserving usage or
contacting a provider. Preview creates no usage record and sends no request.
Telegram Business extraction remains outside this change. Focused local tests
passed 23/23; full-suite and release workflow checks are recorded in
[Mission 061](MISSION-061.md). No paid AI or Telegram request was made.
The Mission 050 AI input-cost guard and request-idempotency handling are
deployed to Railway `development`. Mission 051 adds a provider-response size
guard. Its local checks passed, GitHub Actions CI run #90 succeeded, and
Railway Development deployment `d5c85d2a-e309-4231-b597-f689a274377c` for
commit `22a634f` succeeded. The API and PostgreSQL were online with no active
failures or pending work; `/health` returned HTTP 200. Mission 052 adds an
HTTP regression proving that an AI provider failure does not prevent the
authenticated owner from reading the tenant's service catalog. The focused
test and full suite passed (124/124); CI run #92 and Railway Development
deployment `f1cfa4a8-3260-4065-bff1-b4f0364820dd` for code commit `973151f`
succeeded. API and PostgreSQL were online without active failures or pending
work; `/health` returned HTTP 200.
GitHub CI run 88 passed; Railway deployment
`83d9fd61-de22-4a5e-bbea-e3f946c03e58` is online, both API and Postgres are
healthy, and `/health` and `/owner` returned HTTP 200. Eight bounded owner-only
Development requests across the campaign, ideas, read-only assistant, generic message,
availability, and ledger flows returned results using synthetic data; this
does not reconcile provider invoices. The environment now has one PostgreSQL
service in `iad`, a private `DATABASE_URL` reference on the API, and a mounted
persistent volume.
The initial pre-deploy migration command applied migrations `0001`–`0011` to
the newly created empty database. The Mission 036 Development deployment log
confirms migration `0012_business_chat_update_order` was applied. The API and
database are online with one replica each. The post-deployment health response
was HTTP 200 with `{"status":"ok"}`; `/health` is a liveness check, not a
database-readiness probe.
Since the initial 2026-12-09 snapshot, Mission 047 and its follow-up classify
non-success Telegram responses from HTTP status before reading their bodies;
Mission 048 labels LUNA's provider-cost estimate without implying that it is
an invoice. Mission 049 changes the setup checklist to open the authenticated
LUNA workspace before connecting Telegram Business. The authenticated owner
refresh at `2026-12-09T20:00:58Z` returned HTTP 200 and confirmed webhook
delivery, but at that time the selected Business account was not mapped to the
workspace. A previous status request returned HTTP 502 at `18:01Z`; later
requests returned HTTP 200. Development HTTP logs show nine webhook POSTs
during the setup window, but do not retain their update types. The first POST
preceded the authenticated Mini App session by about four minutes; this was a
possible explanation, not a confirmed cause. This is historical evidence and
its reconnect advice has been superseded by Mission 067: the later read-only
refresh confirmed the persisted mapping and owner identity, and the owner
screenshot confirmed one selected test chat, read permission enabled, and
reply permission disabled. The current unresolved proof is delivery of a new
synthetic message event; read permission is not a delivery prerequisite. No
AI-provider request was made by the read-only status check.
`TELEGRAM_BOT_TOKEN` is present in protected Railway Development variables.
Owner login through the Telegram Mini App has been verified.
The owner-facing AI live switch is enabled in Railway Development. On
2026-12-09 the separate Business-chat AI gate was enabled and its API
deployment succeeded. Pushing commit `ef146e4` automatically deployed the v3
consent notice to Development; Railway reports migration
`0013_business_chat_consent_v3` applied and the `/health` check passed. The
current owner dashboard confirms Telegram Business update delivery, but still
reports the account-to-workspace link missing and no owner-reviewed AI
suggestions. No Business-chat provider dispatch is evidenced; that end-to-end
check remains open. The dashboard shows nonzero LUNA-estimated provider usage
with no current reservation; amounts are omitted here, and provider invoices
have not been reconciled.
Owner-approved global and workspace monthly caps apply across OpenAI and xAI
together. The corresponding `AI_GLOBAL_MONTHLY_BUDGET_USD` and
`AI_WORKSPACE_MONTHLY_BUDGET_USD` settings are present in Railway Development
and were set to the owner's approved limit. The connected Railway view hides
variable values; no paid request was made to verify account billing balances.
Exact amounts are kept out of this public repository. Both earlier
owner-selected provider calls used only synthetic business data; no client
data was sent. The LUNA usage ledger recorded provider-reported usage and
estimated cost, and the final reserved amount returned to zero.
Automated repository tests use synthetic data and do not prove Production
behavior. The open draft branch includes the tenant-scoped appointment-count
summary and the owner-controlled Telegram webhook lifecycle. The current
Development API deployment is online. The connected Business-chat route is
enabled only for Telegram updates that satisfy its per-chat consent, provider,
cost, and message-order checks. Mission 050 rejects paid requests over 180,000
estimated input tokens before reserving spend, leaving a margin below the
documented long-context pricing tiers used by the configured standard-rate
estimate. The deployed v3 notice states provider-specific
retention; v2 consent records no longer authorize new provider requests. A
server-verified synthetic Business-chat message test remains outstanding.

The product decisions for workspace-specific applications and Super Admin are
defined once in [PRODUCT.md](PRODUCT.md). This document adds the broader
commercial requirements, code evidence, present gaps, estimates, and release
gates without duplicating those product decisions. A visual builder, staff
CRM, payment service, custom mobile apps, and additional paid infrastructure
are intentionally deferred.

## Status and estimate scale

- **Implemented:** the stated scope exists in code and has local automated
  evidence; it is not necessarily production-verified.
- **Planned:** the requirement is recorded, but the feature is absent.
- **Small change:** the existing design can be extended in a bounded way.
- **Substantial change:** current identity, storage, or operating assumptions
  need a broader redesign before that feature or release gate.
- **Safe later:** implementation can wait until the named stage if the listed
  boundary is respected now.

Rough effort for one engineer, including implementation and automated checks:
**S** = 1–3 days, **M** = 4–10 days, **L** = 2–6 weeks. Estimates exclude
product decisions, legal review, provider/account setup, user research, and
production validation. Deferral cost is relative, not a financial forecast.

## Evidence-based status matrix

| Area | Current status and repository evidence | Estimate | Cost of deferring | Release gate |
| --- | --- | --- | --- | --- |
| Workspace isolation for business records, settings, and AI context | **Implemented for current records; small change for each new record type.** PostgreSQL tables carry `workspace_id`; authenticated routes resolve workspace from the server-side owner session. Tests cover cross-workspace access, the consented chat suggestion flow, and aggregate appointment summaries. The local AI-usage ledger is also workspace-scoped and stores no prompts. Evidence: [repository contracts](../src/repository.ts), [PostgreSQL implementation](../src/postgres-repository.ts), migrations `0001`–`0017` in the current branch, `postgres-repository.test.ts`, `assistant.test.ts`, `business-chat-ai.test.ts`, and `ai-usage.test.ts`. The assistant calendar query selects only counts by saved local date and status, not individual appointment or client fields. No file store, durable reminder scheduler, or broad adversarial isolation suite exists; the Mission 070 worker only handles booking/calendar attention refreshes. | S per new data type; L for a full adversarial audit | Medium: a new unscoped table, cache, file, or worker can leak data. Pass an authenticated workspace context through every new boundary. | Now for every new persistence/API boundary; full isolation suite before commercial onboarding. |
| User identity versus workspace identity; many-to-many membership | **Substantial change needed.** `telegram_owner_bindings` uses Telegram user ID as its key, and an owner session names one workspace. One person cannot select among multiple workspaces; there is no explicit membership relation. Evidence: migrations `0001`–`0002`, `repository.ts`, `app.ts`. | L | High after teams or multi-workspace owners exist: backfill, session redesign, and permission bugs become harder to reverse. | Before multiple users per workspace, multiple workspaces per user, or another login channel. |
| Super Admin, workspace roles, and authority boundaries | **Planned; substantial change needed.** Current authorization is owner-session based. There is no platform-owner role, staff membership, client account role, cross-workspace admin API, or administrative audit log. `PRODUCT.md` defines the required separate Super Admin and manual access controls. | L for first secure admin surface; M–L for reusable role model | High if support work begins with direct database edits or ad hoc cross-tenant routes. | Before platform support staff or customer-facing account administration. |
| Telegram login, recovery, and channel-independent business logic | **Partially implemented; small-to-medium change for recovery and adapters.** Mini App `initData` signature/freshness validation and hashed server sessions have negative tests. Booking, catalog, ledger, and AI logic are modules, but login bootstrap and much owner routing are Telegram-specific. There is no recovery flow or web identity provider. Evidence: `src/telegram/init-data.ts`, `src/app.ts`, `test/init-data.test.ts`, `test/app.test.ts`. | M | Medium now, high if access recovery or web login is improvised around Telegram IDs. | Define a stable internal account/workspace principal before recovery or a second client channel. |
| Shared core and individually configured interfaces | **Architecture planned; safe later before custom interfaces are offered.** One static owner dashboard and shared API exist; workspace layout, navigation, visible modules, terminology, imagery, fonts, version history, preview, and rollback are not implemented. There are no per-specialist application copies. `PRODUCT.md` requires a workspace-scoped declarative configuration, preview, and rollback. | M for a safe versioned configuration and shared renderer; L for a full visual builder | Medium: isolated settings are easy to add later; scattered workspace-specific conditionals in shared screens are expensive. | Before selling custom interfaces or adding workspace-specific module visibility. Builder and designs are deferred. |
| Locale, currency, and time zones | **Small change needed before recurring local-time behavior; other localization is safe later.** Ledger amounts keep a currency and summaries do not combine currencies. Appointment instants are timestamped with a numeric offset; there is no workspace IANA time zone or locale setting. Evidence: `src/ledger.ts`, migrations `0005` and `0007`. | M before recurring local schedules or reminders | High around daylight-saving transitions if a fixed offset is treated as a region time zone. | Add IANA zone and explicit DST rules before recurring local-time schedules; keep stored instants in UTC. |
| Entitlements, trials, suspension, expiry, and subscriptions | **Planned; substantial change needed.** No shared access-grant/entitlement service, trial, expiry task, or subscription history exists. The manual ledger is not an access or payment system. The requirement is documented in `PRODUCT.md`. | M–L after commercial account decisions | High if UI gates or payment webhooks become independent sources of access truth. Suspension must preserve workspace data. | Before granting or selling time-limited access. Manual grants and payment renewals must use one server-side service. |
| Payment adapters and transaction history | **Planned; safe later until a price/payment method is approved.** No provider webhook, server-verified payment event, duplicate-event key, refund/cancellation history, or separation of one-time interface setup from recurring subscription is implemented. | M–L per first approved integration | High if access is granted from an unverified client notification or duplicate webhook. | Before accepting payments. Verify events server-side and make renewals idempotent through the entitlement service. Prices remain owner decisions. |
| AI provider boundary, privacy, consent, and spending limits | **Pre-call spend gate, retry identity, and per-chat consent are locally tested; production billing validation remains absent.** OpenAI and xAI are selectable, calls use bounded outputs, timeouts, and `store:false`; business-chat extraction requires per-chat opt-in and its own feature flag, then rechecks active consent after spend reservation immediately before provider dispatch. If consent was revoked or the lookup fails, no provider request occurs and the reservation is settled at zero cost. A request already sent to a provider cannot be recalled; its result is discarded if consent is later revoked. Migration `0012` adds a 48-hour hashed per-chat consent-command watermark and message IDs so delayed messages cannot qualify retroactively and stale opt-in commands cannot undo a newer opt-out. It also prunes processed update IDs after 48 hours because Telegram may restart the update-ID sequence after a week without updates. Mission 053 adds a per-connection update watermark and disabled tombstone, preventing stale connect or disconnect events from reversing a newer state; a lower update ID is accepted only after the documented weekly reset interval. Migration `0014` is applied in Development. Mission 055 adds privacy-safe result categories for future Telegram Business connection updates; older webhook POSTs cannot be retrospectively classified. Missions 057–058 add an owner review reminder and a deterministic marketing-draft check that rejects ungrounded digit sequences without returning rejected text; spelled-out numbers and semantic claims remain outside the check. Mission 059 rejects phone-like digit sequences from Business-chat service summaries; tests verify hostile customer instructions remain data separated from the fixed system prompt. The test does not prove model resistance or complete personal-data detection. Missions 060–061 add provider-free upper-bound reservation previews before owner-triggered live AI requests: campaign and campaign-idea flows, the read-only assistant, customer-message drafts, availability preparation, and ledger-entry preparation. Quotes bind the exact request, model, output limit, configured rate, and spend policy; missing or stale approvals fail before reservation and provider dispatch. Synthetic checks cover the previews and stale-quote rejection; no paid call was made. Legacy consent without the new version and grant message ID fails closed. Mission `040` adds provider-specific retention information to the per-chat notice; migration `0013` is applied in Railway Development, and v2 consent cannot authorize new provider calls. Owner changes still require separate confirmation. The local ledger adds pre-call global/workspace reservations, exact-model configured rates, hashed idempotency keys, token usage records, conservative uncertain-call accounting, and a per-workspace usage summary. Evidence: `src/marketing.ts`, `src/business-chat.ts`, `src/updates.ts`, `src/app.ts`, `src/ai-usage.ts`, `src/postgres-repository.ts`, migrations `0011`–`0014`, `public/ai-idempotency.js`, `test/business-chat-ai.test.ts`, `test/assistant.test.ts`, `test/ai-usage.test.ts`, `test/ai-idempotency.test.ts`, `test/marketing.test.ts`, and [Mission 030](MISSION-030.md), [Mission 031](MISSION-031.md), [Mission 036](MISSION-036.md), [Mission 038](MISSION-038.md), [Mission 040](MISSION-040.md), [Mission 053](MISSION-053.md), [Mission 055](MISSION-055.md), [Mission 057](MISSION-057.md), [Mission 058](MISSION-058.md), [Mission 059](MISSION-059.md), [Mission 060](MISSION-060.md), [Mission 061](MISSION-061.md), and [Mission 062](MISSION-062.md). The owner-facing Telegram status refresh now keeps the button busy through all read-only requests and reports webhook delivery separately from the Business account workspace link, including failed checks without stale-state claims. Monthly caps in `.env.example` are blank and the global live flag defaults off. In Railway Development, eight owner-facing live requests across the campaign, ideas, read-only assistant, generic message, availability, and ledger flows have returned results using synthetic data. Telegram owner login is verified. The authenticated owner status refresh after commit `4b2d015` returned HTTP 200 and confirmed Telegram Business updates are connected but `businessConnectionMapped=false`; the server has no account link for this workspace. Nine historical webhook POSTs in the setup window returned HTTP 200, but prior runtime logs do not identify update types or AI outcomes. The first POST preceded the authenticated owner session by about four minutes; this could explain why an initial connection update was not associated, but is unconfirmed. No AI-provider DNS request is evidenced during the setup window. Mission 067 later verified the saved link and owner match in Development; the latest owner refresh reported the link but could not reverify remote connection state. The screenshots show one selected synthetic chat; delivery of a new Business message remains unverified. The owner dashboard showed LUNA-tracked estimated cost and reserved usage; provider invoices were not reconciled. Exact usage and budget values are omitted from this public record. Mission 043 adds a synthetic regression test proving an unmapped Business message creates no suggestion and makes zero provider calls. The LUNA ledger records provider-reported token usage and estimated cost, not provider-invoice reconciliation. Global admin views, individualized workspace caps, and provider billing reconciliation are absent. | S for protected configuration/runbook; M for release-grade reporting and production validation | High: inaccurate rates or unmeasured provider charges can exceed reserved estimates. | Before routine or customer-facing paid use, verify exact-model pricing and reconcile the Development ledger against provider invoices. Business-chat live validation requires an isolated synthetic Telegram Business chat and remains a separate privacy gate. |
| AI outage handling, retries, and CRM independence | **Partially implemented.** Core CRM and booking do not require AI; present manual AI flows make one provider request and do not retry automatically. Missions 052 and 054 prove with synthetic HTTP tests that a failed campaign call does not prevent the authenticated owner from reading the service catalog, accepting a consented public booking request, and reviewing it in the pending queue; intake makes no second provider call. Failed or ambiguous paid calls retain their maximum reservation. Mission 051 caps successful provider response bodies at 256 KiB, discards non-success bodies without parsing, and marks malformed or oversized responses as uncertain without retry or provider switching. There is no automatic provider fallback, generalized retry policy, or durable AI job processor. | S–M when automated AI is approved | Low for owner-triggered drafts; high if scheduled or automatic workflows repeat expensive actions. | Before background/automatic AI. Add bounded retries and idempotency before any provider fallback; retain manual confirmation for consequential changes. |
| Booking concurrency | **Implemented locally; production/load validation remains.** Appointment confirmation is transactional and repository tests cover competing overlapping confirmations. Evidence: `src/postgres-repository.ts`, `test/appointments.test.ts`, `test/postgres-repository.test.ts`. | S–M for broader database race/load checks | High before meaningful concurrent traffic if correctness depends on client-side availability alone. | Load/concurrency check before broad onboarding. Keep final conflict checks in the database transaction. |
| Voice input across core workflows | **Partially implemented.** On-device speech capture is available in three assistant fields only; client, note, booking, reminder, manual-finance, and customer-message fields do not have controls. No Telegram Mini App iOS/Android device test is evidenced. Evidence: `public/assistant-dashboard.js`, `public/owner-dashboard.html`. | M to extract a reusable capture/field adapter and integrate required forms; real-device test effort depends on device/runtime matrix | Medium: fragmented implementations increase maintenance; unsupported iOS WebViews can leave a visible feature unusable. | Before marketing voice input as a core mobile capability. Keep typing fallback and test actual Telegram iOS/Android clients. |
| Durable owner reminders, background tasks, and Telegram delivery | **Partially implemented foundation; delivery is absent.** The generic outbox in migration `0016` records booking and appointment events and has a recoverable worker, but no `sendMessage` method, notification-specific preferences, notification event keys, delivery receipts, or duplicate-notification guard exists. Retention cleanup still uses an in-process hourly timer. Follow-up contacts are displayed for owner review and no customer message is sent automatically. Evidence: `src/server.ts`, `src/workspace-event-worker.ts`, `src/repository.ts`, `src/telegram/webhook-control.ts`, `public/owner-dashboard.html`; migrations `0001`–`0017`. | M–L for durable owner-only delivery and preference UI | High if a restart loses scheduled events, a retry duplicates a notification, or owner alerts are confused with client messages. | Before owner notifications ship. Obtain owner bot-message permission; add workspace-scoped preferences and event keys, then delivery state, idempotency, bounded retries, and minimum payloads. This requirement does not authorize automatic client messaging. |
| Files, quotas, export, restore, deletion, and retention | **Partial; substantial change needed before files or broad commercial use.** Specific booking, follow-up, and business-chat records have withdrawal, retention, or deletion paths. No user file store, quota, workspace-wide export, complete deletion workflow, reversible deletion for important records, or restore procedure is implemented. Several owner operations issue permanent SQL `DELETE`s. Evidence: `src/booking-requests.ts`, `src/business-chat.ts`, `src/postgres-repository.ts`, migrations `0004`–`0010`. | M–L before client history or files become business-critical | High once users rely on unexportable records or an accidental permanent delete cannot be undone. | Before accepting substantial long-lived data or any file. Design quotas, scanning, export, retention, reversible deletion, final deletion, and backup together. |
| Environments, secrets, migrations, backup, and rollback | **Partially implemented; production operations remain.** Versioned migrations and rollback checks run in PGlite with synthetic data. Secrets are environment-provided and `.env.example` contains placeholders only. The local runner and GitHub CI run a pattern-based scan of repository files for common credentials; the scan reports file and category, never the value, and does not inspect external text or Git history. Separate development/test/production isolation, tested production backups, restore drills, and expand/contract migration procedure are not evidenced. Migration `0011` deliberately refuses rollback after usage events exist. | M for environment/runbook and restore drill; ongoing per migration | High: destructive rollback or missing backup can lose real client history. | Before real customer data. Separate environments, rehearse restore, and use compatible forward migrations for populated production schemas. |
| Health, logs, monitoring, cost visibility, and load tests | **Partial.** `/health` is a liveness check only; there is no dispatcher-safe operational summary. The AI owner view can show a workspace's estimated spend when configured; no Super Admin aggregate cost view, infrastructure monitoring/alerts, or load/security test suite is evidenced. Missions 055 and 069 add fixed result categories for connection and incoming-message processing without identifiers, message text, provider, or model. Logs still reveal event timing; no message content or ID is retained. Evidence: `src/app.ts`, `src/server.ts`, `src/updates.ts`, `public/owner-dashboard.js`. | S for the bounded diagnostic; M for minimum operational visibility; L for production exercises | Medium before pilot, high before uptime or scale commitments. | Before commercial availability: metrics/alerts, a redacted technical status view, privacy-safe diagnostics, aggregate cost controls, load and recovery checks. |
| Product usability, branding, and real-device verification | **Not established by repository tests.** The dashboard has responsive CSS and UI checks, but no completed real-device user evaluation or final brand approval is evidenced. Branding is intentionally temporary. | M for a focused device/pilot pass | Medium: confusing onboarding and mobile workflows reduce adoption. | Before commercial launch and final branding approval. |

### Latest architecture increment — Mission 072

Telegram Business AI suggestions now have a narrow source-freshness lifecycle:
`source_fingerprint` is a workspace-keyed HMAC, and edits/deletions redact a
matching suggestion. Both PostgreSQL constraints and completion guards keep a
stale row unavailable, including when a provider result finishes late.
Evidence: migration `0017_business_chat_recommendation_freshness`,
`src/updates.ts`, `src/postgres-repository.ts`,
`src/memory-repository.ts`, and `test/business-chat-ai.test.ts`. The general
cross-domain recommendation store, event-triggered AI processing, refresh from
CRM/calendar changes, and owner-facing proactive summary remain planned; this
increment does not close those architecture gaps.

### Architecture increment — Mission 073

The shared client model now has a first manual directory slice: authenticated
create/list routes, tenant-scoped PostgreSQL rows, bounded pagination, and an
owner form for source, name, optional contact, and optional HTTPS profile or
conversation link. Migration `0018_client_records` refuses rollback while
records remain. This does not add source adapters, client history, notes,
booking/reminder relationships, editing/deletion, or AI context access.
Evidence: `src/clients.ts`, `src/app.ts`, `src/repository.ts`,
`src/postgres-repository.ts`, `migrations/0018_client_records.up.sql`, and
`test/clients.test.ts`.

### Latest architecture increment — Mission 074

Client cards can now hold dated, append-only notes created and listed through
authenticated workspace/client-scoped routes. A composite foreign key prevents
notes from being attached across workspaces. The owner dashboard presents
notes as private to the workspace and explicitly excludes them from AI
processing. There is no AI context selection, edit/delete/export/retention
control, voice-input control, or event/notification fan-out. Rollback refuses
to drop notes while records remain. Evidence: `src/client-notes.ts`,
`src/app.ts`, `src/repository.ts`, `src/postgres-repository.ts`,
`migrations/0019_client_notes.up.sql`, and `test/clients.test.ts`.

### AI marketing factual safeguards — Missions 085–087

Mission 085 extends the existing numeric-token guard to campaign ideas, which
previously could contain an invented number despite strict JSON shape. Mission
086 adds a narrower discount check because a number already present in a
business name or service description must not become evidence for the same
percentage discount. A numeric percentage paired with recognized discount
language must match an explicit owner-authored percentage offer or a structured
selected-service discount. Mission 087 also recognizes a bounded set of spoken
English and Russian percentage forms in discount claims, so an unrelated digit
cannot bypass the same check when written as words. Unsupported drafts and
ideas are withheld without automatic retry; cost accounting continues to
reflect that a live provider request may already have occurred. Evidence:
`src/marketing.ts`,
`public/api-errors.js`, `test/marketing.test.ts`, and
`test/api-errors.test.ts`.

Explicitly negated owner-authored percentage statements do not authorize an
offer; the filter conservatively rejects the approval when a supported English
or Russian negation appears in the same sentence as the percentage.

These are deterministic filters, not semantic fact verification. The
percentage-discount filter has bounded English/Russian vocabulary and cardinal
forms; it does not reliably detect fixed-amount offers, every language or
inflection, wrong service-to-offer association, or other unsupported claims.
Owner review remains required. Missions 086–087 automated checks use synthetic
provider responses; no paid provider request, Telegram call, deployment, or
merge was performed.

## Critical decisions before the current architecture is considered stable

These are the boundaries that should shape the current modular foundation now;
they do not require implementing every future subsystem today:

1. Keep an authenticated internal workspace context on every tenant-owned
   record and job. Never accept a client-supplied workspace selector as proof
   of access.
2. Treat Telegram IDs as login identities, not as the permanent account or
   workspace key. Keep domain services independent of Telegram before adding
   multi-user, recovery, or web login.
3. Keep workspace presentation declarative and versionable, and separate
   visible modules from server-side entitlement checks. Do not execute
   workspace-supplied code or create app copies.
4. Store time instants in UTC and add a workspace IANA zone before recurring
   local-time schedules.
5. Keep paid AI off unless a durable reservation is recorded before the call,
   the selected provider/model has an exact configured price, and global plus
   workspace budgets allow a conservative estimate for the bounded request.
   Never store prompts in the usage ledger. No provider retry or automatic
   fallback without idempotency.
6. Define one entitlement service before implementing Super Admin, trials,
   subscription expiry, or payment webhooks. Manual and verified-payment
   access changes must share it; suspension preserves data.
7. Before multiple proactive workflows, persist workspace-scoped domain events
   and recommendation lifecycle state; initially process them with a recoverable
   worker in the existing service rather than adding a queue product.
8. Build AI context from explicit allowlisted facts for one trigger, with
   workspace authorization, relevant consent, provenance, staleness checks,
   and the existing cost reservation before provider dispatch.
9. Add a durable owner-notification outbox only when notification categories
   and owner bot-message permission are ready; it never authorizes client
   messaging.
10. Keep operational status useful to the dispatcher while excluding secrets,
   prompts, customer identifiers, and private client content.

## Separate commercial-launch gates

Before accepting broad commercial use, close and verify these items with
synthetic, test, or real-device methods appropriate to the risk:

- Multi-user identity, role authorization, account recovery, and tenant
  isolation across every record type, API, file, and worker.
- Super Admin protection and an append-only log for grants, renewals,
  suspensions, restoration, module changes, and support access.
- One entitlement path for trials, manual access, expiry, and future verified
  payment events; idempotent payment/refund history before money is accepted.
- Provider-specific consent and privacy review; hard global/workspace AI
  limits, exact model pricing, usage accounting, and alerting before paid AI.
- Database concurrency and load tests, durable reminder delivery if approved,
  and evidence that AI outages do not interrupt core CRM operations.
- Separate environments, secret-safe logs, migration procedure, database/file
  backups, a restore rehearsal, workspace export, and managed deletion.
- Reversible recovery for important accidental deletions and a redacted
  technical status view for the dispatcher.
- Real-device usability, product onboarding, support status, final branding,
  and owner-approved commercial prices/terms.

## Review cadence

Recheck the evidence when a listed subsystem is scheduled and once more before
commercial onboarding. For each item, record exact code/tests, distinguish
automated evidence from production/user validation, update the deferral cost,
and identify its release gate. A working-tree test pass is not a deployment or
commercial-readiness claim. Keep this review focused: defer the visual builder,
multi-staff CRM, custom mobile applications, complex analytics, and paid
infrastructure until an approved need requires them.
