# Mission 012 — AI marketing campaign drafts

## Scope and behavior

The authenticated owner dashboard now has a campaign-draft form. An owner
selects active services from their own workspace and supplies a campaign goal,
audience, brand voice, and constraints. The server loads only those selected
service facts from the authenticated workspace and sends only that brief to the
chosen provider. It does not read Telegram updates, booking contacts, or client
messages. The draft is rendered as text and can be copied; the feature does not
save campaigns, publish posts, or send messages.

The provider selector supports a local preview, OpenAI Responses, and xAI
Responses. Each generation calls only the selected provider; there is no
automatic fallback or double request. Preview mode is the default. Live calls
require `AI_LIVE_REQUESTS_ENABLED=true` and the selected provider key. The
example environment keeps this switch set to `false`. Provider keys stay on
the server. The requests cap output at 1,200 tokens, use a 25-second timeout,
set `store: false`, and return a generic provider error without exposing the
provider response body or key.

The prompt treats service descriptions and the campaign brief as data, tells
the provider not to invent prices, discounts, credentials, results, reviews, or
availability, and prohibits publishing or messaging. The browser uses text
nodes for the returned draft. Owner authentication, active-service validation,
bounded input fields, request-size limits, and tenant-scoped service lookup are
enforced before a request reaches a provider.

## Configuration

- `AI_LIVE_REQUESTS_ENABLED=false` keeps paid calls disabled.
- `OPENAI_API_KEY` and `XAI_API_KEY` are optional server-only secrets.
- `OPENAI_MODEL` defaults to `gpt-6-luna`; `XAI_MODEL` defaults to `grok-4.7`.
- Select `mock`, `openai`, or `xai` for each generation. The UI requires a
  confirmation before a live provider request.

At the close of Mission 012, the Railway `LUNA Business` development service
had no source attached or deployment. Later Development deployment state and
the missing PostgreSQL dependency are recorded in the latest completed
mission document. Provider credentials are not stored in this repository.

## Verification and limits

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (46 tests).
- `pnpm.cmd check:browser`: PASS.
- Provider adapter tests used a synthetic fetch stub; no live OpenAI or xAI
  request was made.
- No Telegram account, customer data, external database, Railway deployment,
  merge, or real campaign was used.

This is the first AI marketing vertical, not the complete planned AI suite.
The owner has not yet enabled live calls or supplied a paid-test budget. The
business profile and preferences are currently entered per campaign; they are
not persisted as a reusable brand profile, and generated campaigns are not
saved for later editing or performance feedback.

## Rollback

Revert the marketing generator, owner API route, dashboard form, configuration
and tests. This mission adds no database migrations or persistent campaign
records. The Railway service remains empty and can be left unused; if removing
it, also remove its `AI_LIVE_REQUESTS_ENABLED` variable through the Railway
dashboard.

## Follow-up — exact provider-bound campaign review

On 2026-12-09, the live-request confirmation was updated to display the exact
business profile, campaign brief, selected service descriptions and prices,
owner-set discounts, selected free calendar periods, and the exact bounded
text of selected style examples before the owner approves a paid request. The
confirmation states that client names, contact details, booking records,
appointment details, and chat messages are not loaded. Cancelling sends no
provider request.

Local verification after this follow-up: lint, typecheck, all 69 tests,
browser syntax checks, and `git diff --check` passed. No paid AI request was
made. This follow-up had not yet been deployed at the time of verification.
