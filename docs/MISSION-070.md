# Mission 070 — Durable workspace events and recoverable attention refresh

Status: complete in Development; the PR remains draft and unmerged.

## Scope

Add the first durable event path for the proactive owner-attention surface.
Public booking creation and appointment confirmation, cancellation, and
completion enqueue a workspace-scoped event in the same database transaction
as the domain change. The existing API continues to calculate the visible
owner summary from current records; background snapshots are a count-only
derived cache and are not used as an authoritative response.

The existing server runs a small PostgreSQL-backed worker. It recovers jobs
whose lease expired after a restart, rebuilds a count-only workspace snapshot,
and marks the event complete. Failures use a fixed error category, exponential
backoff, a 60-second lease, and a five-attempt dead-letter limit. Concurrent
instances claim work with `FOR UPDATE SKIP LOCKED`.

## Privacy and operational boundaries

- Event records contain only the workspace, a fixed event type, and an opaque
  booking or appointment ID. They do not carry names, contact details,
  message text, prompts, provider/model data, or Telegram identifiers.
- Attention snapshots contain category counts and timestamps only. They are
  derived, internal, and currently not read by the owner API.
- No AI/provider call, Telegram API call, customer message, notification, new
  service, or paid infrastructure is part of this mission.
- The owner dashboard keeps reading current workspace records, so a delayed
  worker or stale snapshot cannot make its visible summary authoritative.
- Migration rollback refuses to remove queued, leased, or dead-lettered work.

## Acceptance criteria

- Supported booking/calendar changes enqueue one idempotent event per domain
  transition in the same PostgreSQL transaction.
- Duplicate events are ignored by a workspace-scoped unique key.
- Claims are isolated from duplicate workers through row leases and `SKIP
  LOCKED`; an expired lease can be reclaimed after process restart.
- Failed work retries with bounded exponential backoff, then becomes
  dead-lettered after five attempts.
- A worker refreshes only count/timestamp attention snapshots and stores no
  client identity.
- Workspace ownership is checked on event writes and snapshot reads/writes;
  all test fixtures are synthetic.
- No paid API, Telegram request, or external message is sent.

## Verification

The full local suite passed 168/168. Lint, typecheck, browser syntax, secret
scan, and `git diff --check` passed. The new focused tests cover transaction
rollback, idempotency, worker restart recovery, bounded retry/dead-letter
behavior, tenant checks, and the count-only snapshot. GitHub CI passed, Railway
Development applied migration `0016_workspace_event_outbox`, and `/health` and
`/owner` returned HTTP 200. The Development API and PostgreSQL are online with
no pending work. No paid AI or Telegram request was made; Production was not
touched. See `docs/DEVELOPMENT.md` for commit, CI, and deployment identifiers.

## Rollback

Migration `0016_workspace_event_outbox.down.sql` refuses rollback while any
event is pending, processing, or dead-lettered. After completed events are no
longer needed, the migration may remove the outbox and derived snapshots.
Remove the worker and event enqueue calls only after confirming no later
mission depends on them. No user-facing behavior or external service is
changed by rolling this foundation back.
