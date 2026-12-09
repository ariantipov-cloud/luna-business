# LUNA commercial architecture requirements and audit

Status: planning and preliminary code audit, 2026-12-09. This document records
cross-cutting commercial requirements without scheduling their full
implementation in the current AI mission. Workspace presentation, Super Admin,
and access administration requirements already recorded in
[PRODUCT.md](PRODUCT.md) remain authoritative and are referenced below rather
than copied.

The audit describes the repository as it exists locally, including the
committed Mission 028 implementation. Automated local tests use synthetic
data; this is not evidence of production readiness.

## Status and estimate scale

- **Implemented:** code and automated evidence exist for the stated scope.
- **Architecture planned:** the product requirement and direction are recorded,
  but the feature is not implemented.
- **Small change:** the foundation exists and a bounded design/code change is
  needed before the relevant release gate.
- **Substantial change:** current identity, data, or operational assumptions
  need a broader redesign before the relevant release gate.
- **Safe later:** implementation can wait until its stated product stage, as
  long as the listed boundary is kept now.

Engineering estimates are rough one-engineer effort, including implementation
and automated checks but excluding product decisions, external account setup,
legal review, and live-user validation: **S** = 1–3 days, **M** = 4–10 days,
**L** = 2–6 weeks. They are planning ranges, not delivery commitments.

## Preliminary repository audit

| Requirement area | Current evidence and status | Work estimate | Cost of deferring |
| --- | --- | --- | --- |
| Tenant-scoped business data, files, settings, AI context, and jobs | **Implemented for current business records; small change per new tenant-owned record.** PostgreSQL tables carry workspace_id; repository APIs take the workspace from the authenticated owner session, and PGlite tests cover cross-workspace reads and writes. Business-chat consent and suggestions are scoped by workspace/connection/chat hash. No file store or durable job system exists. Evidence: src/repository.ts, src/postgres-repository.ts, migrations/0001–0010, test/postgres-repository.test.ts, test/business-chat-ai.test.ts. | S per new data type; L for a broad isolation audit and adversarial suite. | Medium: any new unscoped table, cache, file, or worker can leak data. Pass a trusted workspace context through every new boundary now. Full file/job mechanisms are **safe later** until those features are approved. |
| User identity separate from workspace identity; many-to-many membership | **Substantial change needed.** telegram_owner_bindings uses telegram_user_id as primary key and the owner session contains one workspaceId (migrations/0001_tenant_persistence.up.sql, migrations/0002_owner_sessions.up.sql, src/repository.ts). One Telegram user can have only one workspace; multiple Telegram IDs can map to a workspace, but there is no explicit membership or role model and the app bootstraps one workspace per owner. | L. | High after teams or multi-workspace owners exist: ownership backfill, session redesign, and authorization bugs. Define account and membership boundaries before adding team access or web login. |
| Roles for platform owner, specialist owner, client, and staff | **Architecture planned for Super Admin; substantial change needed for reusable roles.** Current authorization checks owner sessions rather than reusable membership roles (src/app.ts, src/repository.ts). No platform role or staff membership tables exist. | M–L. | High if role checks are scattered through routes. Add a central authorization boundary before any second staff role or cross-workspace operation. |
| Telegram initData, sessions, recovery, and channel-independent domain | **Implemented for current Telegram owner flow; small-to-medium change needed for recovery and channel adapter.** HMAC/freshness validation and hashed server-side session tokens have synthetic negative tests (src/telegram/init-data.ts, src/app.ts, test/init-data.test.ts, test/app.test.ts). Account recovery and identity changes are absent. Catalog, booking, ledger, and AI logic live in modules, but HTTP session bootstrap and much owner routing are Telegram-specific (src/app.ts). There is no web identity provider. | M for safe recovery and a shared principal/workspace boundary. | Medium now; high if recovery or web login is improvised. Keep Telegram identity as an authentication method, not the business identity. **Safe later** until a second login channel or recovery flow is approved. |
| Workspace presentation and shared application core | **Architecture planned in PRODUCT.md; safe later before custom interfaces are sold.** Current owner UI is one static shared dashboard (public/owner-dashboard.html, public/owner-dashboard.js); there is no workspace presentation configuration, module visibility system, versioning, preview, or rollback. There are no per-specialist app copies. | M for versioned safe configuration/shared renderer; L for a complete builder. | Medium: adding isolated configuration later is safe; embedding tenant-specific conditionals in each screen first makes compatible shared updates expensive. A builder is deliberately deferred. |
| Locale, currency, and time zones | **Small change needed before local-time scheduling; remaining localization is safe later.** Currency is stored per ledger entry and never combined (src/ledger.ts, migrations/0007_manual_ledger.up.sql). Appointment instants use PostgreSQL timestamps plus a numeric UTC offset (migrations/0005_appointments.up.sql); there is no IANA time-zone identifier or workspace locale preference. | M before recurring hours or scheduled local-time reminders. | High around daylight-saving transitions: an offset alone cannot reliably reconstruct recurring local business hours. Keep instants in UTC and add an IANA zone before those features. |
| Super Admin, specialist/workspace control, UI access, and audit history | **Architecture planned in PRODUCT.md; substantial change needed; safe later while controlled pilot access is manual and limited.** There is no platform role, cross-workspace admin API, subscription record, feature entitlement, or admin audit log in src/app.ts, src/repository.ts, or migrations/0001–0010. | L for secure first admin and audit surface; more as billing/payment scope is approved. | High if support staff need to edit database rows directly. Do not create ad hoc cross-tenant endpoints. |
| Manual access, trials, expiry, payment adapters, shared entitlements, and billing history | **Architecture planned in PRODUCT.md; substantial change needed; safe later until commercial access is sold.** No access-grant, subscription, payment-event, renewal, or refund model exists in migrations/0001–0010. Existing ledger entries (src/ledger.ts, migrations/0007_manual_ledger.up.sql) are owner-entered accounting records, not payment events. | M–L after account/subscription model is approved. | High if payment webhooks become the source of access truth. Define one entitlement service first; manual and verified-payment renewals must use it. |
| Provider adapters, AI privacy, consent, and spending limits | **Partially implemented; small extension needed before any paid production traffic.** OpenAI and xAI adapters are selectable; live calls have a global gate, bounded output, timeout, and store=false (src/marketing.ts). Sensitive actions have owner confirmations (src/app.ts, src/assistant.ts). Mission 028 (committed) adds per-chat opt-in for Telegram extraction and a separate feature gate (src/business-chat.ts, src/updates.ts, migrations/0010_business_chat_ai.up.sql, test/business-chat-ai.test.ts). There is no usage ledger, workspace/global budget enforcement, or idempotent cost record. | M–L for usage ledger and hard budgets; S to maintain adapter contracts. | High: without attribution and pre-call limits, spend cannot be reliably contained. Keep all live switches off until workspace/global limits and cost ceilings are enforced. |
| AI outage, retries, and independent CRM | **Partial; safe to defer generalized retries until scheduled/automatic AI is approved.** Core CRM routes do not require AI. The chat path creates a pending record before one provider request and does not automatically retry that paid call (src/updates.ts, src/app.ts). Provider errors become unavailable suggestions (src/marketing.ts). There is no general job retry/backoff policy. | S–M. | Low for current manual one-call flows; high if automatic workflows or scheduled AI are later introduced without idempotency and budget checks. |
| Scheduled work and Telegram delivery | **Safe later until customer-facing scheduled actions are approved.** Retention cleanup uses an in-process hourly timer (src/server.ts); there is no durable queue, reminder scheduler, send adapter, or delivery receipt in src/repository.ts. The product currently has no automatic Telegram messages. | M–L when a scheduled feature is approved. | High if reminders are implemented with timers: restart can lose work and concurrent replicas can duplicate sends. Add durable jobs/outbox before that feature. |
| Booking concurrency | **Partially implemented; small change plus production validation needed before broader booking load.** Appointment confirmation is transactional (src/postgres-repository.ts), and local tests cover availability conflicts (test/appointments.test.ts, test/postgres-repository.test.ts); production load/concurrency testing has not been run. | S–M for database-level race tests and a load check. | High before real concurrent booking volume; do not rely only on UI checks or a single process. |
| Files, export, restore, deletion, retention, and recovery | **Partial for specific retained data; substantial change needed before file storage or broad commercial use.** There is no user file store or export flow. Specific booking, follow-up, and Mission 028 consent data have retention/deletion paths (src/booking-requests.ts, src/business-chat.ts, migrations/0004–0010, test/booking-requests.test.ts, test/follow-up-consent.test.ts, test/business-chat-ai.test.ts); this is not a workspace-wide export or recovery policy. | M–L before accepting substantial client history or files. | High if no restore/export plan exists when users depend on stored records. Keep files out of scope until quotas, scanning, ownership, backup, export, and deletion are designed together. |
| Environments, secrets, migrations, backup, and rollback | **Partially architected; small-to-medium operational work needed before production use.** Migrations are versioned and local PGlite tests exercise rollback (src/migrations.ts, scripts/migrate.ts, test/postgres-repository.test.ts); tests and fixtures use synthetic data. A production-grade backup/restore drill and expand/contract migration policy are not evidenced in this repository. | M for operational runbooks and restore rehearsal; ongoing per migration. | High: a destructive schema rollback can lose production writes. Prefer compatible expand/contract changes and tested restore over assuming every migration is safely reversible. |
| Health, logs, monitoring, support status, resource accounting, and load tests | **Partial/absent; small-to-medium change for pilot operations and substantial validation before commercial promises.** /health exists (src/app.ts, test/app.test.ts). There is no evidenced alerting, structured operational metrics, cost dashboard, support-status endpoint, or load-test suite. Cleanup errors log only a generic message (src/server.ts). | M for minimum monitoring and cost/status views; L for production load/security exercises. | Medium before pilot, high before commercial uptime promises. Never expose tokens, prompts, or client content in diagnostics. |

## Decisions to carry into the next architecture stages

These decisions constrain future implementations and should be settled before
the corresponding subsystem is expanded:

1. **Before multi-user workspaces or web login:** introduce an internal account
   identity and workspace-membership relation with explicit roles. Keep
   Telegram user IDs as one authentication identity, not as the workspace key.
   Route and background-job authorization must resolve a trusted workspace
   context server-side.
2. **Before recurring local-time calendar features:** store an IANA time-zone
   identifier alongside UTC instants and define daylight-saving behavior.
3. **Before enabling paid AI for real users:** implement per-workspace and
   global usage accounting, hard request/token limits, a cost ceiling, and
   duplicate-call protection. Keep the feature and global live switches off
   until the owner sets the limit.
4. **Before configurable modules or interface customization:** version a
   declarative workspace configuration and render it through shared approved
   components. Separate presentation visibility from server-side entitlement
   checks; hiding a button must never grant or revoke API permissions.
5. **Before Super Admin and subscriptions:** define a single entitlement
   service and append-only administrative/payment event history. Manual grants,
   suspension, restoration, expiry, and verified payment renewals must flow
   through that service. Suspension preserves workspace data.
6. **Before scheduled client notifications:** add durable jobs/outbox records,
   per-workspace idempotency, delivery state, bounded retry policy, and
   cancellation semantics. No in-process timer may be the only record of a
   customer-facing task.

## Commercial-readiness gate

After the current AI mission and before broad commercial onboarding, perform a
full evidence-based audit against this document. For each requirement, record
one of: implemented and tested, implemented but unverified, planned, or absent;
link the exact code/tests; estimate the remaining work; identify the cost of
deferring it; and assign a release gate. The audit should include tenant
isolation for every persistent type and worker, recovery/backup restoration,
payment-event idempotency, AI budget enforcement, real-device usability,
load/concurrency checks, and a privacy-safe operations review.

The goal is to make only decisions that prevent expensive rework now, then
implement each subsystem when its user need and release stage justify it.
