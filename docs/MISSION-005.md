# Mission 005 — Availability and appointment confirmation

## Status and scope

This mission adds explicit owner-created availability windows and a transactional
path from a pending Mission 004 booking request to a confirmed appointment.
A request remains a request until the owner confirms it. There are no recurring
hours, client-side confirmations, reminders, or message sending.

Migration `0005_appointments` adds tenant-scoped `availability_windows` and
`appointments` tables. Availability-window IDs (`av-…`) and appointment IDs
(`ap-…`) contain 128 random bits; sequential service IDs and workspace IDs are
not returned by these routes. A unique constraint permits at most one
appointment per booking request, including after cancellation.

## Owner routes

All routes below require the authenticated `luna_session` cookie. The server
hashes the cookie token and derives the workspace from the persisted owner
session. Request bodies and query strings cannot select a workspace.

### Availability windows

- `POST /api/owner/availability-windows` creates a window and returns
  `201 { "window": { "windowId", "startsAt", "endsAt" } }`.
- `GET /api/owner/availability-windows` lists only the owner's windows as
  `{ "windows": [...] }`, ordered by start instant.
- `DELETE /api/owner/availability-windows/{windowId}` removes one of the
  owner's windows and returns `{ "removed": true }`.

Create accepts exactly `{ "startsAt": "…+08:00", "endsAt": "…+08:00" }`.
Both values need a numeric UTC offset; `Z` and offset-free date-times are
rejected. They are stored as PostgreSQL `timestamptz` instants and returned in
UTC. The end must be later than the start. Windows do not recur and may
overlap.

### Booking requests and appointments

- `GET /api/owner/booking-requests` continues to list pending requests only.
- `POST /api/owner/booking-requests/{requestId}/confirm` accepts exactly
  `{ "startAt": "…+08:00" }`. It returns `201 { "appointment": ... }` on
  confirmation, `404` if the request is missing or no longer pending, and
  `409` if the selected service is inactive, the interval does not fit in one
  availability window, or the interval overlaps a confirmed appointment.
- `GET /api/owner/appointments` lists calendar fields only:
  `appointmentId`, `serviceTitle`, optional `clientName`, `startAt`, `endAt`,
  `utcOffsetMinutes`, and `status`. Confirmed and cancelled records are
  included, ordered by start instant.
- `DELETE /api/owner/appointments/{appointmentId}` changes a confirmed
  appointment to cancelled and returns `{ "cancelled": true }`. Repeating the
  cancellation or using another owner's ID returns `404`.

The submitted `startAt` must include a numeric UTC offset. PostgreSQL stores
the computed start/end instants; the submitted offset in minutes is retained
for display. Duration comes from the selected service only when that service
is active. An appointment must fit entirely inside one owner's window.
Intervals are half-open: an appointment ending at 11:00 does not overlap one
starting at 11:00. Cancellation changes status to `cancelled`, so the time is
available for another pending request.

## State transitions and transaction guard

```text
booking request: pending ──owner confirmation──> confirmed
                 pending ──client revocation───> revoked
                 confirmed ──client revocation─> revoked
                 pending ──owner removal────────> deleted

appointment:     confirmed ──owner cancellation─> cancelled
```

Confirmation runs in one database transaction. It locks the workspace row
with `SELECT … FOR UPDATE` before checking for overlaps, then locks the pending
request and selected service. It verifies the service is active, checks that
the full service duration fits inside one availability window, checks
half-open interval overlap against `status = 'confirmed'`, inserts the
appointment, and changes the request to `confirmed` while retaining its
revocation-token hash. Any failure rolls both writes back. Revocation also
locks the workspace before changing request state, so confirmation and
revocation use the same lock order. All application
appointment creation and cancellation paths take this workspace lock. Window
creation and removal also take it, so they serialize with confirmation.

The workspace lock serializes confirmations and cancellations for the same
workspace while allowing different workspaces to proceed independently. The
database's unique `(workspace_id, request_id)` constraint prevents duplicate
appointments even if another writer bypasses the repository. It does not
replace the guarded application path for overlap checks.

## Persistence, retention, and limits

- A confirmed request no longer appears in the pending-request list. Its
  request data remains available to render the owner's calendar entry under
  Mission 004's consent purpose. Confirmation retains the one-time
  revocation-token hash, so the client can revoke after confirmation. Revoking
  removes the client's name and contact and clears request-level service/time
  fields, while the appointment retains its service and calendar interval as
  anonymous operational metadata. Its calendar response omits `clientName`.
- Cancelling an appointment leaves the request and appointment history in
  place. The cancelled record remains in the owner calendar list. The unique
  request constraint prevents confirming that same request a second time.
- Removing a window does not cancel or alter existing appointments.
- Appointment conflict protection applies to this repository path. Direct SQL
  writers must also take the workspace lock and perform the overlap check;
  PostgreSQL has no exclusion constraint for this status-aware rule in this
  migration.
- There is no recurring availability, client self-confirmation, appointment
  rescheduling, cancellation notification, expiry job, external calendar
  integration, or live PostgreSQL test in this mission.

If migration 0006 is applied, roll it back first before rolling back
`0005_appointments` with `pnpm db:rollback`. The 0005 rollback drops
availability windows and appointments, deletes booking requests that were
confirmed by this mission, and restores the Mission 004 request state
constraint. Back up a database before rollback.

## Local verification and limits

The local checks recorded before Mission 006 passed on 2026-12-08:

- `pnpm install --frozen-lockfile`: PASS.
- `pnpm lint`: PASS.
- `pnpm typecheck`: PASS.
- `pnpm test`: PASS (28 tests).
- `git diff --check`: PASS.

Automated tests use synthetic values, PGlite, and loopback HTTP only. They
cover offset validation and preservation, availability containment, interval
boundaries, owner isolation, pending-to-confirmed state, cancellation and slot
release, transaction rollback, migration rollback, and two concurrent
overlapping confirmations where at most one succeeds. The concurrency test
serializes PGlite transaction connections because PGlite is a single embedded
session; it verifies the application result and SQL path, not PostgreSQL's
behavior under multiple live server connections.

Migration `0006_confirmed_revocation` adds the current consent version and
allows confirmed requests to keep a token hash. Rolling it back first converts
v2 consent versions to v1 and clears confirmed token hashes before restoring
the previous constraints.

No Telegram behavior changed, so this mission requires no Telegram research.
No external PostgreSQL, customer data, paid API, live messaging, Railway
resource, deployment, merge, or push is used.
