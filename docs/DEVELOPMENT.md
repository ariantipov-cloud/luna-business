# Development plan v0.2
Status: the local tenant-scoped PostgreSQL foundation, authenticated owner
sessions, services, booking requests, appointment confirmation, and manual
income and expense ledger are implemented and tested with PGlite. A live
PostgreSQL service, Telegram account and deployment have not been tested.
Proposed stack: TypeScript, Telegram Mini App, Bot API, PostgreSQL, Railway, OpenAI and xAI/Grok. Modular monolith initially.
0. Validate Telegram business connection, selected chat updates and management entry, consent and data terms, public booking deep link, notification limits. Synthetic data only.
1. Foundation: local HTTP/initData/webhook checks, versioned tenant-scoped PostgreSQL persistence, authenticated owner sessions, and an owner-managed service catalog with public read-only listings are implemented. Missions 004–006 add consent-based booking requests, owner review and confirmation, token-based revocation before or after confirmation, and an anonymous retained calendar interval after confirmed revocation. Mission 008 adds a manual tenant-scoped ledger; entries are not payment processing. Live Telegram and external PostgreSQL verification remain open.
2. CRM and calendar: verified facts vs inferred suggestions; idempotent events; booking concurrency, timezone, working hours, rest days.
3. Public booking and finance: the client-facing request and withdrawal pages are implemented in [Mission 025](MISSION-025.md). [Mission 026](MISSION-026.md) adds optional post-visit follow-up consent, an owner-only contact list, and deletion 12 months after the opted-in completed visit. [Mission 027](MISSION-027.md) opens the existing owner-reviewed AI draft flow from those contacts without sending client identity to the provider. A submitted request remains pending and does not reserve availability; the owner separately confirms it. Atomic reservation at request time, rescheduling, campaign attribution, and payment tracking remain open. No revenue is recorded before confirmed payment.
4. Mobile UI and branding; test on real devices with pilot owner. In a later
   presentation-architecture step, add a workspace-scoped declarative
   presentation configuration and shared renderer for layouts, navigation,
   visible modules, imagery, typography, and terminology. Do not build a visual
   constructor or per-specialist app copies in the current AI work.
5. Assistant, retention and marketing: structured outputs, tool permissions, confirmation, token budgets, shareable templates; no autoposting.
   AI work is implemented in code and deployed to Railway Development through Mission 030: [Mission 012](MISSION-012.md) adds a mock-first campaign draft flow with OpenAI and xAI provider adapters. [Mission 013](MISSION-013.md) adds a workspace-scoped reusable brand profile, explicitly saved campaign history, and owner feedback. [Mission 014](MISSION-014.md) adds one-request opt-in use of owner-rated helpful drafts as style and structure examples. [Mission 015](MISSION-015.md) adds owner-selected discount offers with deterministic promotional prices. [Mission 016](MISSION-016.md) adds optional owner-selected calendar periods after removing confirmed appointments. [Mission 017](MISSION-017.md) adds downloadable branded campaign cards rendered locally from one selected service and its catalog prices. [Mission 018](MISSION-018.md) adds owner-reviewed campaign goal and audience ideas. [Mission 019](MISSION-019.md) starts the text-based, read-only owner assistant over active services and currency-separated ledger summaries. [Mission 020](MISSION-020.md) adds on-device voice input for those same read-only assistant questions. [Mission 021](MISSION-021.md) adds an owner-reviewed assistant flow to prepare one-time availability, with a separate final calendar confirmation. [Mission 022](MISSION-022.md) adds assistant-prepared manual ledger entries with exact currency conversion and a separate save confirmation.
   [Mission 023](MISSION-023.md) extends on-device dictation to assistant availability and ledger commands; transcripts remain editable and never trigger an action automatically. [Mission 024](MISSION-024.md) adds an owner-reviewed, generic customer-message draft using only one selected service's facts, with no customer records and no automatic send. [Mission 027](MISSION-027.md) connects that draft flow to opted-in completed-visit contacts without exposing client identity. [Mission 028](MISSION-028.md) adds per-chat, provider-specific Telegram consent and manually reviewed booking suggestions; paid chat analysis stays off unless separately enabled. [Mission 029](MISSION-029.md) adds a durable global/workspace AI spend reservation and usage ledger; owner-facing live AI is enabled in Railway Development under approved shared caps. The Telegram owner login is verified. Bounded OpenAI and xAI/Grok campaign requests have each returned a draft in the authenticated Development Mini App using synthetic business data; the owner dashboard recorded provider charges and returned reserved usage to zero. No client data was used, and business-chat AI remains disabled. [Mission 030](MISSION-030.md) replaces the long native campaign confirmation with a mobile-friendly exact-data review dialog.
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
