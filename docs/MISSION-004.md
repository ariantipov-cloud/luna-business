# Mission 004 — Consent-based booking requests

## Status and scope

The local implementation accepts client-submitted booking requests after
affirmative consent to the current notice, `booking-request-v2`. Requests are
stored as pending review items. They are not appointments and do not check or
reserve calendar availability. This mission does not read Telegram messages,
send Telegram/email/SMS messages, confirm appointments, or create reminders.

Migration `0004_booking_requests` adds an opaque `public_service_id` to each
service and creates `booking_requests`. New service IDs use 128 random bits;
existing services receive stable, non-sequential digest IDs during migration.
Public service listings return `publicServiceId` and never return the internal
sequential database service ID. Requests select a service with this public ID.
The request is inserted only when that service is active in the workspace
identified by the public workspace slug.

## Consent and collected fields

`GET /api/public/booking-consent` returns the current notice version, purpose,
stored field list, and revocation instructions. The client must submit both
`consent: true` and the exact current `consentVersion` to
`POST /api/public/workspaces/{publicSlug}/booking-requests`.
Migration `0004_booking_requests` initially constrained records to v1;
`0006_confirmed_revocation` keeps v1 readable for existing requests while
allowing new submissions to use v2.

The purpose is to let the service owner review and respond to that request
using the chosen contact method. The request stores:

- The selected service reference and its opaque public service identifier.
- Preferred date/time as a timestamp plus the UTC offset submitted by the
  client.
- Client name.
- One contact method (`email` or `phone`) and its value.
- Consent notice version and server-recorded consent time.
- Operational metadata: opaque request ID, workspace reference, request
  status, creation and revocation timestamps, and a SHA-256 hash of a 32-byte
  one-time revocation token while it remains usable.
- If the owner confirms the request, its appointment service and calendar
  interval may remain after revocation as non-identifying operational data.

The endpoint validates input sizes and formats, explicit timestamp offsets,
the current notice version, and the selected active service. It rejects
unknown fields, including client-supplied tenant IDs. It does not check
availability or reserve time.

## Owner access and client revocation

Owner routes are `GET /api/owner/booking-requests` and
`DELETE /api/owner/booking-requests/{requestId}`. Both derive the workspace
only from the authenticated owner session. Tenant selectors in the owner
query string or removal body are rejected. Repository SQL scopes every owner
read or deletion by that session workspace.

On successful submission, the browser receives the revocation token once in
the HTTP response. The database stores only its SHA-256 hash. Confirmation
retains that hash so the client can still revoke. Luna Business does not send
it or any request message through Telegram, email, or SMS. The client can
revoke a pending or confirmed request with `POST /api/public/booking-requests/revoke` and
`{ "revocationToken": "<token>" }`.

Revocation sets `revoked_at` and status `revoked`, clears the token hash, and
deletes the client name, contact method/value, selected service reference,
preferred timestamp, and submitted offset from the request. Revoked rows
disappear from the owner pending list. If the request was already confirmed,
its appointment remains on the owner's calendar with the service and calendar
interval but without a client name or contact. The retained request row
contains only the opaque request ID, workspace reference, consent version/time,
status, and creation/revocation timestamps. The one-time token cannot be reused
after revocation.

Pending request name/contact and service/time details are retained until the
owner removes the pending request or the client revokes consent. There is no
automatic expiry or cleanup job in this mission. Owner removal hard-deletes
the pending row, including its identifying fields and token hash. Revocation
retains the limited operational metadata described above indefinitely; no
automatic expiry for those metadata rows is implemented.

## Local verification and limits

Tests use synthetic values, PGlite, and a local loopback HTTP server. They
cover consent rejection, current and legacy consent versions, opaque service IDs, invalid and
cross-workspace services, timestamp/contact validation, token hashing,
revocation minimization, owner tenant isolation, pending removal, and rollback
after an injected post-insert failure. This does not verify an external
PostgreSQL service, Telegram client, email/SMS delivery, or a production
deployment. No Telegram research was needed for this mission because it adds
no Telegram integration or message processing. There is no public-request
rate limit or abuse-control mechanism in this implementation.

Rolling back migration `0004_booking_requests` drops the request table and
deletes all booking request records, then removes public service identifiers.
Back up any database before rolling it back. No external service, customer
data, paid service, Railway resource, deployment, merge, or push was used.
