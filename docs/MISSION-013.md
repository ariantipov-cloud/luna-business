# Mission 013 — Reusable marketing profile and campaign history

## Scope and behavior

The owner dashboard can save one marketing profile per workspace: business
name, a factual business summary, typical audience, brand voice, and marketing
constraints. The owner can save generated campaign drafts to a history list,
copy them, record a helpful / needs-changes rating with an optional short note,
and delete saved drafts with their feedback.

The campaign form uses the profile audience, voice, and constraints as defaults.
The server reloads the profile from the authenticated workspace and returns the
exact brief used for generation so the owner can choose to save that result.
Generation itself does not save history automatically. History and feedback
stay in the owning workspace. They are not automatically included in later
provider requests, used as model training data, or sent to a provider.

The saved campaign is a snapshot of the owner-provided campaign brief, selected
active service facts, provider name, and generated text. It contains no Telegram
messages, booking contacts, or client records. The owner can remove each saved
campaign. Workspace deletion cascades to its profile and campaign history.

## Owner API

All routes require the authenticated owner session. The server takes the
workspace only from that session; request fields and query strings cannot select
a tenant.

- GET /api/owner/marketing/profile returns the saved workspace profile or an
  empty profile when none has been saved.
- PUT /api/owner/marketing/profile validates bounded text fields and saves the
  profile for the authenticated workspace.
- GET /api/owner/marketing/campaigns?offset=0 returns up to 25 campaigns and a
  hasMore flag. Offsets are bounded.
- POST /api/owner/marketing/campaigns explicitly saves the generated draft
  returned by the campaign endpoint.
- PATCH /api/owner/marketing/campaigns/{campaignId}/feedback saves the owner's
  rating and optional note.
- DELETE /api/owner/marketing/campaigns/{campaignId} removes the draft and
  feedback.

Migration 0008_marketing_workspace adds one profile row per workspace and
workspace-scoped campaign records. PostgreSQL values are parameterized. The
memory adapter mirrors these operations for synthetic tests.

## Changed files

- Marketing types and bounded parsers: src/marketing.ts.
- Tenant repository contract and memory/PostgreSQL adapters: src/repository.ts,
  src/memory-repository.ts, and src/postgres-repository.ts.
- Owner-authenticated API routes and generation profile composition: src/app.ts.
- Reusable profile, save/copy/history, feedback, delete, and pagination UI:
  public/owner-dashboard.html, public/owner-dashboard.js, and
  public/owner-dashboard.css.
- Reversible schema change: migrations/0008_marketing_workspace.up.sql and
  migrations/0008_marketing_workspace.down.sql.
- Coverage and plan references: test/marketing.test.ts,
  test/postgres-repository.test.ts, test/appointments.test.ts,
  test/ledger.test.ts, test/dashboard.test.ts, README.md, and
  docs/DEVELOPMENT.md.

## Privacy and provider behavior

The profile contains owner-entered marketing facts only. The campaign prompt
continues to use the chosen provider and the currently selected services. A
saved history item is not read by the generator. To make a later generation,
the owner must select a provider; live generation remains behind the existing
explicit confirmation and AI_LIVE_REQUESTS_ENABLED gate. Preview mode makes no
provider request.

Do not enter customer names, chat content, or booking data in the profile,
campaign brief, draft, or feedback note. The application does not read Telegram
Business chats or booking records for this feature.

## Verification and limits

Verification on 2026-12-09:

- pnpm.cmd lint: PASS.
- pnpm.cmd typecheck: PASS.
- pnpm.cmd test: PASS (48 tests).
- pnpm.cmd check:browser: PASS.
- git diff --check: PASS.

Tests use synthetic business/profile/campaign values and PGlite. Coverage
includes profile and campaign persistence, feedback, deletion, bounded input,
owner authentication, cross-workspace access rejection, migration apply /
rollback / reapply, and browser DOM behavior. PGlite is not an external
PostgreSQL connection test. No paid AI call, Telegram connection, customer
data, Railway deployment, or production migration is part of verification.

The feedback record is not used to alter prompts automatically. [Mission 014](MISSION-014.md)
adds a separate one-request opt-in: the owner can select up to two drafts marked
helpful as style examples for a confirmed live request. The broader AI
assistant, consent-gated CRM assistance, image generation, calendar and finance
assistant workflows, and pilot cost measurement remain open.

## Rollback

Migration 0008_marketing_workspace can be reversed with the normal latest
migration rollback. This drops the profile and campaign tables and all rows in
them. Back up any database before rollback. Reapplying the migration creates
empty marketing tables.
