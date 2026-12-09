# LUNA commercial architecture requirements and audit

Status: planning and preliminary code audit, 2026-12-09. This document records
cross-cutting commercial requirements without scheduling their full
implementation in the current AI mission. Workspace presentation, Super Admin,
and access administration requirements already recorded in
[PRODUCT.md](PRODUCT.md) remain authoritative and are referenced below rather
than copied.

The audit describes the repository as it exists locally, including the
uncommitted Mission 028 work. Automated local tests use synthetic data; this is
not evidence of production readiness.

## Status and estimate scale

- **Implemented:** code and automated evidence exist for the stated scope.
- **Partial:** the current single-owner Telegram product has a foundation, but
  the commercial requirement is broader.
- **Planned:** a product requirement exists; implementation does not.
- **Absent:** neither a product implementation nor a durable design contract is
  present.

Engineering estimates are rough one-engineer effort, including implementation
and automated checks but excluding product decisions, external account setup,
legal review, and live-user validation: **S** = 1–3 days, **M** = 4–10 days,
**L** = 2–6 weeks. They are planning ranges, not delivery commitments.

## Preliminary repository audit

| Requirement area | Current evidence and status | Work estimate | Cost of deferring |
| --- | --- | --- | --- |
| Tenant-scoped business data | **Implemented for existing records.** PostgreSQL tables carry workspace_id; repository APIs take the workspace from the authenticated owner session, and PGlite tests cover cross-workspace reads and writes. Files and a durable job system do not exist yet. | S to extend each new data type; L for a broad audit and adversarial test suite. | Medium: any new unscoped table or worker can leak data. Enforce the workspace context at every new boundary now. |
| User identity separate from workspace identity; many-to-many membership | **Partial.** telegram_owner_bindings uses telegram_user_id as primary key and the owner session contains one workspaceId (migrations/0001_tenant_persistence.up.sql, migrations/0002_owner_sessions.up.sql, src/repository.ts). One Telegram user can have only one workspace; the schema can bind multiple Telegram IDs to a workspace, but there is no explicit membership or role model and the app bootstraps one workspace per owner. | L. | High after teams or multi-workspace owners exist: ownership backfill, session redesign, and authorization bugs. Define account and membership boundaries before adding team access or web login. |
| Roles for platform owner, specialist owner, client, and staff | **Planned for Super Admin; other role model absent.** Current authorization checks owner sessions rather than reusable membership roles. | M–L. | High if role checks are scattered through routes. Add a central authorization boundary before any second staff role or cross-workspace operation. |
| Telegram initData and owner sessions | **Implemented for the current Telegram owner flow.** HMAC/freshness validation and hashed server-side session tokens have synthetic negative tests (src/telegram/init-data.ts, src/app.ts, test/init-data.test.ts). Account recovery and identity changes are **absent**. | S for a reviewed recovery policy and flow; M for safe recovery plus audit. | Low while Telegram is the only identity provider; high if lost-account recovery is improvised by changing owner bindings. |
| Telegram-independent domain and future web access | **Partial.** Catalog, booking, ledger, and AI logic live in modules, but HTTP session bootstrap and much owner routing are Telegram-specific (src/app.ts). There is no web identity provider. | M. | Medium: adding a web client later may duplicate authorization and business rules unless channel adapters use one internal principal/workspace context. |
| Workspace presentation and shared application core | **Planned in PRODUCT.md.** Current owner UI is one static shared dashboard; there is no workspace presentation configuration, module visibility system, versioning, preview, or rollback. There are no per-specialist app copies. | M for a versioned safe configuration and shared renderer; L for a complete builder. | Medium: adding isolated configuration later is safe; embedding tenant-specific conditionals in each screen first will make compatible shared updates expensive. A builder is deliberately deferred. |
| Locale, currency, and time zones | **Partial.** Currency is stored per ledger entry and never combined. Appointment instants use PostgreSQL timestamps plus a numeric UTC offset (migrations/0005_appointments.up.sql); there is no IANA time-zone identifier or workspace locale preference. | M before recurring hours or scheduled local-time reminders. | High around daylight-saving transitions: an offset alone cannot reliably reconstruct recurring local business hours. Keep instants in UTC and add an IANA zone before those features. |
| Super Admin, specialist/workspace control, and UI access | **Planned in PRODUCT.md; absent in code.** There is no platform role, cross-workspace admin API, subscription record, feature entitlement, or admin audit log. | L for the secure first admin and audit surface; more as billing/payment scope is approved. | High if support staff need to edit database rows directly. Safe to defer while the product remains a controlled pilot; do not create ad hoc cross-tenant endpoints. |
| Manual access, trials, expiry, payment adapters, and shared entitlements | **Planned in PRODUCT.md; absent in code.** No access-grant, subscription, payment-event, renewal, or refund model exists. Existing ledger entries are owner-entered accounting records, not payment events. | M–L after the account and subscription model is approved. | High if payment webhooks become the source of access truth. Define one entitlement service first; manual and confirmed-payment renewals must use it. |
| Provider adapters and AI safety | **Partial.** OpenAI and xAI adapters are selectable; live calls have a global gate, bounded output, timeout, and store=false. Sensitive actions have owner confirmations. Mission 028 adds per-chat opt-in for Telegram extraction and a separate feature gate. | S to keep adapter contracts stable; M–L for usage ledger and enforceable budgets. | High if paid use grows before usage attribution exists. Before real paid traffic, add per-workspace/global request and token limits, cost estimates, provider/model records, and an idempotent usage record without storing prompts. |
| AI outage, retries, and independent CRM | **Partial.** Core CRM routes do not require AI. The chat path creates a pending record before one provider request and does not automatically retry that paid call. Provider errors become unavailable suggestions. There is no general job retry/backoff policy. | S–M. | Low for the current one-call path; high if automatic workflows or scheduled AI are later introduced without idempotency and budget checks. |
| Scheduled work and Telegram delivery | **Absent beyond cleanup.** Retention cleanup uses an in-process hourly timer (src/server.ts); there is no durable queue, reminder scheduler, send adapter, or delivery receipt. The product currently has no automatic Telegram messages. | M–L when a scheduled feature is approved. | High if reminders are implemented with timers: restart can lose work and concurrent replicas can duplicate sends. Use a durable job/outbox boundary before adding them. |
| Booking concurrency | **Partial.** Appointment confirmation is transactional and local tests cover availability conflicts; production load/concurrency testing has not been run. | S–M for database-level race tests and a load check. | High before real concurrent booking volume; do not rely only on UI checks or a single process. |
| Files, export, restore, and deletion | **Absent / partial.** There is no user file store or export flow. Specific booking, follow-up, and Mission 028 consent data have retention/deletion paths; this is not a workspace-wide export or recovery policy. | M–L before accepting substantial client history or files. | High if no restore/export plan exists when users depend on stored records. Keep files out of scope until quotas, scanning, ownership, backup, export, and deletion are designed together. |
| Environments, secrets, migrations, and rollback | **Partial.** Migrations are versioned and local PGlite tests exercise rollback; tests and fixtures use synthetic data. A production-grade backup/restore drill and expand/contract migration policy are not evidenced in this repository. | M for operational runbooks and restore rehearsal; ongoing per migration. | High: a destructive schema rollback can lose production writes. Prefer compatible expand/contract changes and tested restore over assuming every migration is safely reversible. |
| Health, logs, monitoring, support status, and load tests | **Partial/absent.** /health exists. There is no evidenced alerting, structured operational metrics, cost dashboard, support-status endpoint, or load-test suite. Cleanup errors log only a generic message. | M for minimum monitoring and cost/status views; L for production load/security exercises. | Medium before pilot, high before commercial uptime promises. Never expose tokens, prompts, or client content in diagnostics. |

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
