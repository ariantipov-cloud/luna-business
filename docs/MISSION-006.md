# Mission 006 — Preserve consent revocation after confirmation

## Scope and behavior

The current public notice is `booking-request-v2`. Migration
`0006_confirmed_revocation` keeps existing v1 request records valid and permits
confirmed requests to retain the SHA-256 hash of the client's one-time
revocation token. The raw token is returned only in the initial successful
submission response.

The public revocation endpoint accepts pending or confirmed requests. It
clears the request's client name, contact method/value, selected service,
preferred time and offset, revocation-token hash, then retains only opaque
request/workspace references, consent version/time, status, and operational
timestamps. A revoked pending request disappears from the owner's pending
list. A previously confirmed appointment remains on the calendar with its
service and interval, but the calendar response omits `clientName` and never
includes client contact fields. The consumed token cannot be used again.

Confirmation and revocation both run in transactions and lock the workspace
row before changing request state. Revocation first resolves the workspace
from the token hash, then locks that workspace and updates only a still-pending
or confirmed row in that workspace. This gives both transitions one lock order
and prevents confirmation from restoring fields cleared by revocation.

## Migration and rollback

Migration 0006 expands the consent-version constraint to v1 and v2 and updates
the request state constraints without editing migrations 0001–0005. Confirmed
rows created before this migration remain valid with no token hash; newly
confirmed requests retain the hash. Rolling back 0006 maps v2 versions to v1
and clears hashes from confirmed requests before restoring the prior
constraints. A client can no longer revoke after such a rollback. Rolling
back 0005 also removes appointment records as documented in Mission 005.

## Verification and limits

The local suite uses synthetic data, PGlite, and loopback HTTP only. It covers
pending and confirmed revocation, hash-only token storage, one-time use,
anonymous calendar retention, old v1 records across migration 0006, tenant
isolation, and concurrent HTTP confirmation/revocation outcomes. PGlite uses a
single embedded database session, so concurrent HTTP requests serialize at
the test pool; this does not establish lock behavior on a live PostgreSQL
server. No external PostgreSQL, Telegram account, customer data, messaging,
paid API, Railway resource, deployment, merge, or push was used.

Local checks: frozen install passed, lint passed, typecheck passed, all 30
tests passed, and `git diff --check` passed.
