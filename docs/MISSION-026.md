# Mission 026: optional post-visit follow-up consent and retention

Status: implemented locally. Migration 0009 is present in source but has not
been applied to an external or Railway database in this mission. No merge,
deployment, provider call, or customer message was performed.

## Product behavior

- The public booking form has a separate, optional follow-up checkbox. A booking
  can be submitted without it; booking consent alone never opts a client into
  follow-up.
- The notice says why the service owner may retain the contact, that LUNA sends
  no messages automatically, that names and contact details are not sent to an
  AI provider, and how to opt out or withdraw the booking.
- Consent belongs to one booking. A later booking does not renew the existing
  retention period and requires its own opt-in. LUNA does not match identities
  or combine records across bookings.
- The owner must explicitly mark a confirmed appointment complete, and can do
  so only after its scheduled end. If the client opted in, the owner can then
  see that booking's contact in the owner-only follow-up list.
- The contact is deleted 12 months after the appointment's scheduled end. If
  the owner marks a visit complete after that period, the contact is removed
  immediately. A periodic database cleanup also removes expired contacts. The
  owner API omits expired completed-visit contacts even if cleanup is delayed.
- If there was no opt-in, or the client opts out after a completed visit, the
  name and contact are removed while the appointment remains as non-identifying
  calendar metadata. Opting out before a visit leaves the pending or confirmed
  booking intact; cancelling the appointment clears its contact immediately.
- The private code shown once at booking can separately stop follow-up and
  withdraw the booking. Opting out does not consume full-withdrawal access. A
  full withdrawal clears the code hash and booking identifiers under the
  existing booking consent rules.

## Interfaces and storage

- `GET /api/public/booking-follow-up-consent` serves the current optional
  consent notice.
- `POST /api/public/booking-requests/follow-up-opt-out` accepts only the
  submitted private code and does not cancel the booking.
- `POST /api/owner/appointments/{appointmentId}/complete` marks an ended,
  confirmed visit complete; it accepts no tenant selector or body.
- `GET /api/owner/follow-up-contacts` returns only active, unexpired contacts
  from completed visits in the authenticated owner's workspace.
- Migration `0009_booking_follow_up_consent` adds consent metadata, appointment
  completion time and expiry lookup. Its rollback refuses to erase stored
  consent, completed appointment states, or the new booking-consent version.
- Contact deletion is automated at process start and hourly when PostgreSQL is
  configured. The repository still requires the normal migration command before
  the new routes can work with an external database.

## Privacy and AI boundaries

No AI provider receives a client's name, contact value, or booking record from
these routes. No reminder is generated or sent in this mission. A later
owner-reviewed AI follow-up draft can use the consented service facts without
including customer identifiers, and must remain manual until the owner confirms
otherwise.

## Verification

The new PGlite integration test covers separate consent, workspace isolation,
invalid consent versions, explicit completion, pre-end rejection, 12-month
expiry, opt-out without booking cancellation, full withdrawal with the same
code, non-consented completion, late completion, and rollback protection. It
uses synthetic identities only.

Local verification completed: `pnpm.cmd lint`, `pnpm.cmd typecheck`,
`pnpm.cmd check:browser`, `pnpm.cmd test` (70 tests), and `git diff --check`
passed. An external PostgreSQL instance and real user workflow remain
unverified.
