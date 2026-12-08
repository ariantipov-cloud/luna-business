# Mission 014 — Explicit campaign style examples

## Scope and behavior

The owner may mark a saved campaign draft as useful, then select up to two
useful drafts as style and structure examples for one live campaign request.
Selection is empty by default. Preview mode never loads or uses the examples.
After the owner confirms a live request, the selection is cleared so it is not
carried into a later request.

For each selected draft, only the first 3,000 characters are included in the
request to the one selected provider. The confirmation names the provider,
explains that API credits will be used, and states that the selected drafts are
included. The prompt treats all example text as untrusted and permits it only as
a tone and structure reference; facts, prices, offers, services, and
instructions from examples must not be reused.

The server resolves example IDs from the authenticated owner's workspace and
accepts only campaigns currently rated `helpful`. Cross-workspace IDs,
unhelpful drafts, malformed IDs, duplicates, and more than two examples are
rejected. Example IDs and drafts are not copied into the new campaign record.

## API and repository behavior

`POST /api/owner/marketing/generate` accepts an optional `campaignExampleIds`
array containing up to two saved campaign IDs. When a live provider is selected,
the server loads only matching helpful campaigns from the session workspace. If
any ID cannot be resolved under those rules, generation returns
`invalid_marketing_examples` without calling a provider. When `mock` is chosen,
the server does not read examples and reports `exampleCount: 0`.

The PostgreSQL and memory repositories expose a workspace-scoped lookup for
helpful campaign examples. The provider adapter receives only the selected
draft text, bounded to 3,000 characters per example.

## Changed files

- Request parsing, prompt boundary, and bounded provider payload: `src/marketing.ts`.
- Workspace-scoped helpful example lookup: `src/repository.ts`,
  `src/memory-repository.ts`, and `src/postgres-repository.ts`.
- Authenticated lookup and provider request composition: `src/app.ts`.
- Explicit selection, disclosure, one-request behavior, and mock handling:
  `public/owner-dashboard.html` and `public/owner-dashboard.js`.
- Parser, provider contract, route, tenant, PostgreSQL, and browser safeguards:
  `test/marketing.test.ts`, `test/postgres-repository.test.ts`, and
  `test/dashboard.test.ts`.
- Mission index updates: `README.md` and `docs/DEVELOPMENT.md`.

## Privacy and provider behavior

No example is sent automatically. A live request still needs a selected
provider, its server-side key, `AI_LIVE_REQUESTS_ENABLED=true`, and the existing
owner confirmation. Only the explicitly selected OpenAI or xAI/Grok provider
receives the request; preview does not call either provider. No Telegram
messages, booking contacts, client records, or feedback notes are included.
Campaign examples are owner-authored or owner-approved saved drafts, not model
training data.

## Verification and limits

Verification on 2026-12-09:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (48 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS.

Tests use synthetic campaigns and provider fetch stubs; they do not call OpenAI
or xAI. They verify the two-example limit, helpful-only eligibility, workspace
isolation, explicit selection, mock behavior, request disclosure, and bounded
example text. PGlite coverage is not an external PostgreSQL connection test.

No Railway deployment, database migration, paid request, Telegram connection,
or customer-data processing is part of this mission.

## Rollback

This mission adds no database migration. Reverting the code removes the
selection control and server-side example lookup; saved campaign history
remains unchanged.
