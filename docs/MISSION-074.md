# Mission 074 — Owner-only client notes

## Outcome

Let a specialist keep dated notes on a source-independent client card. Notes
stay inside the authenticated workspace and are not included in AI context.

## Scope

- Add workspace- and client-scoped PostgreSQL notes with stable note IDs and a
  composite foreign key to the owning client card.
- Add authenticated, bounded create/list routes and a compact notes section in
  each client card.
- Keep note text out of AI prompts, owner summaries, notifications, public
  endpoints, and runtime logs.
- Keep the notes append-only in this increment. Do not add edit, delete,
  export, or automatic retention behavior until the data lifecycle is designed.
- Guard migration rollback while any notes remain.
- Use synthetic test data only. No provider or Telegram requests.

## Acceptance criteria

- The signed-in owner can add a dated note and view the notes for a client.
- A note cannot be listed or written through another workspace's owner session.
- Inputs are trimmed, limited to 3,000 characters, reject unsafe controls, and
  support ordinary line breaks.
- Notes are paginated and remain attached to their client in PostgreSQL.
- Migration rollback is refused while notes exist.
- Tests cover validation, tenant isolation, authentication, rollback guard,
  and transaction recovery. No AI endpoint receives client notes.

## Explicit limits

The notes section is an append-only history for now. It does not support
editing, deletion, restore, export, or automatic expiry; these lifecycle
controls are required before commercial use with real client notes. The note
field has no voice-input control yet. Notes remain unavailable to AI until a
separate permissioned client-context design is approved and implemented.

## Verification

Focused client/dashboard tests passed 9/9; the full local suite passed 176/176.
Lint, TypeScript typecheck, browser syntax, secret scan, and `git diff --check`
passed. GitHub Actions CI run `48563086766` passed for commit
`b3691c40a8ea3a74d406c86ba63fb2ea4495dcf8`. Railway Development deployment
`4fe73dcb-d65d-46b3-910f-59d69f5af6dc` succeeded; API and PostgreSQL are
online with no pending work. Read-only `/health` and `/owner` requests returned
HTTP 200, the deployed dashboard script contains the client-notes UI, and an
unauthenticated request to the notes API returned HTTP 401. No client note was
created in Development. No AI or Telegram API request was made; this mission's
API cost is $0. Production and NEXUS were not touched.

## Rollback

Migration `0019_client_notes` can be rolled back only when the notes table is
empty. Keep it applied after notes have been saved; use a forward migration for
schema changes to populated workspaces.
