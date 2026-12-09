# Development plan v0.2
Status: the local tenant-scoped PostgreSQL foundation, authenticated owner
sessions, services, booking requests, appointment confirmation, and manual
income and expense ledger are implemented and tested with PGlite. A live
PostgreSQL service, Telegram account and deployment have not been tested.
Proposed stack: TypeScript, Telegram Mini App, Bot API, PostgreSQL, Railway, OpenAI and xAI/Grok. Modular monolith initially.
0. Validate Telegram business connection, selected chat updates and management entry, consent and data terms, public booking deep link, notification limits. Synthetic data only.
1. Foundation: local HTTP/initData/webhook checks, versioned tenant-scoped PostgreSQL persistence, authenticated owner sessions, and an owner-managed service catalog with public read-only listings are implemented. Missions 004–006 add consent-based booking requests, owner review and confirmation, token-based revocation before or after confirmation, and an anonymous retained calendar interval after confirmed revocation. Mission 008 adds a manual tenant-scoped ledger; entries are not payment processing. Live Telegram and external PostgreSQL verification remain open.
2. CRM and calendar: verified facts vs inferred suggestions; idempotent events; booking concurrency, timezone, working hours, rest days.
3. Public booking and finance: the client-facing request and withdrawal pages are implemented in [Mission 025](MISSION-025.md). A submitted request remains pending and does not reserve availability; the owner separately confirms it. Atomic reservation at request time, cancel/reschedule, campaign attribution, and payment tracking remain open. No revenue is recorded before confirmed payment.
4. Mobile UI and branding; test on real devices with pilot owner.
5. Assistant, retention and marketing: structured outputs, tool permissions, confirmation, token budgets, shareable templates; no autoposting.
   AI work is in progress: [Mission 012](MISSION-012.md) adds a mock-first campaign draft flow with OpenAI and xAI provider adapters. [Mission 013](MISSION-013.md) adds a workspace-scoped reusable brand profile, explicitly saved campaign history, and owner feedback. [Mission 014](MISSION-014.md) adds one-request opt-in use of owner-rated helpful drafts as style and structure examples. [Mission 015](MISSION-015.md) adds owner-selected discount offers with deterministic promotional prices. [Mission 016](MISSION-016.md) adds optional owner-selected calendar periods after removing confirmed appointments. [Mission 017](MISSION-017.md) adds downloadable branded campaign cards rendered locally from one selected service and its catalog prices. [Mission 018](MISSION-018.md) adds owner-reviewed campaign goal and audience ideas. [Mission 019](MISSION-019.md) starts the text-based, read-only owner assistant over active services and currency-separated ledger summaries. [Mission 020](MISSION-020.md) adds on-device voice input for those same read-only assistant questions. [Mission 021](MISSION-021.md) adds an owner-reviewed assistant flow to prepare one-time availability, with a separate final calendar confirmation. [Mission 022](MISSION-022.md) adds assistant-prepared manual ledger entries with exact currency conversion and a separate save confirmation. Retention workflows and consent-gated CRM assistance remain open.
   [Mission 023](MISSION-023.md) extends on-device dictation to assistant availability and ledger commands; transcripts remain editable and never trigger an action automatically. [Mission 024](MISSION-024.md) adds an owner-reviewed, generic customer-message draft using only one selected service's facts, with no customer records and no automatic send.
6. Pilot, measure usefulness and costs, fix defects.
7. Admin onboarding, subscription and commercial validation.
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
For the mobile-first public booking form, explicit booking consent, and client request withdrawal page, see [Mission 025](MISSION-025.md).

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

The current booking consent notice is `booking-request-v2`. A submitted
request stores the selected service, preferred date/time and offset, client
name, one contact method/value, consent version/time, opaque request/workspace
references, timestamps, and only a SHA-256 hash of the one-time revocation
token. The raw token is returned once at submission. Confirmation retains the
hash. Revocation clears the name and contact and invalidates the token. For a
pending request, it also clears the selected service and preferred time. For a
confirmed request, the appointment's service and calendar interval remain as
non-identifying owner calendar metadata; its client name is omitted and no
contact is exposed. Request identifiers and consent/operational timestamps
remain. See [Mission 004](MISSION-004.md) and
[Mission 005](MISSION-005.md) for the detailed retention behavior.
