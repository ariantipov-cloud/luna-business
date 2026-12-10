# Mission 073 — Source-independent manual client directory

## Outcome

Give a specialist a simple place to add and find client cards regardless of
where the client first made contact. Telegram Business is not required.

## Scope

- Add owner-authenticated create/list endpoints and tenant-scoped PostgreSQL
  storage for a manually entered name, source, optional source detail,
  contact label/value, optional HTTPS profile or conversation link, and
  creation time.
- Add a compact owner-dashboard form and a bounded, paginated client list.
- Treat channel names as source labels only. No Instagram, VK, or Telegram
  channel adapter is added by this mission.
- Keep writes and reads scoped to the authenticated workspace. Do not expose
  client records through an AI endpoint or pass them to an AI provider.
- Add a migration rollback guard so populated client cards cannot be dropped
  accidentally.

## Explicit limits

This is the directory foundation only. It does not yet attach bookings,
notes, interaction history, or reminders to a client; add edit/delete/search
or identity-matching flows; process a manually pasted conversation; or make
client records available to AI. Those steps need their own privacy and
permission design. The form's Telegram/Instagram/VK values do not connect those
accounts.

## Acceptance criteria

- A signed-in owner can create and list cards with a source-independent value.
- An unauthenticated request is rejected; a workspace cannot list another
  workspace's clients or select a tenant through query/body data.
- Contact label and value are either both present or both omitted; profile
  links accept HTTPS only and reject embedded credentials.
- Lists are bounded and offset parsing fails closed on noncanonical or
  excessive values.
- Database rollback is refused while any manually entered client record
  remains.
- Synthetic tests cover input validation, authentication, tenant isolation,
  pagination, and migration rollback. No AI or Telegram request is made.

## Verification

Focused client tests passed 4/4. The full local suite passed 175/175. Lint,
TypeScript typecheck, browser syntax, repository secret scan, and
`git diff --check` passed. GitHub CI run #133 succeeded for commit
`97d8fe7bea2c83844664a3b33c1b47052debd873`. The authorized automatic Railway
Development deployment `4332f0c7-434f-4130-9da6-7beed0ac07c5` succeeded for
that same commit. API and PostgreSQL reported online with no recent failures;
read-only GET checks returned HTTP 200 for `/health` and `/owner`. This
mission made no paid AI or Telegram API calls; its API cost was $0.

## Rollback

Migration `0018_client_records` can be rolled back only when the client table is
empty. Keep the migration applied once owner-entered records exist; use a
forward migration for later schema changes.
