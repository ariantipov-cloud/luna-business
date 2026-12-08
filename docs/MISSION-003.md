# Mission 003 — Tenant-scoped services catalog

## Status and scope

The local implementation adds a versioned service catalog, an opaque public
workspace slug, authenticated owner catalog routes, and a public read-only
services endpoint. It prepares service display data for a later booking flow;
it does not accept booking requests or confirm bookings.

Migration `0003_service_catalog` adds `workspaces.public_slug` and the
`services` table. Existing workspaces receive a stable `ws-` slug formed from
a domain-separated digest of their internal ID. New workspaces receive a
separate random slug. A unique constraint and format check enforce the slug
shape (`ws-` followed by 32 lowercase hexadecimal characters). The slug is a
public lookup key; it is not an authorization credential. The internal
`workspace_id` remains separate and is never returned by public listing.

## Service fields

Services store:

- `title`: trimmed text, 1–120 characters.
- `description`: trimmed text, up to 2,000 characters; omitted descriptions
  become an empty string.
- `durationMinutes`: integer from 1 to 1,440.
- `priceMinor`: non-negative integer in minor currency units, up to the
  PostgreSQL integer limit. For example, `4500` represents 45.00 in a currency
  whose minor unit is one hundredth.
- `currency`: a three-letter supported currency code; input is normalized to
  uppercase.
- `isActive`: active by default; archived offerings remain visible to the
  owner and can be reactivated.

All service queries are parameterized. Owner repository calls receive the
workspace ID from the verified `luna_session` cookie's persisted session.
Mutation bodies reject unknown fields, including `workspaceId`, `workspace_id`,
`tenantId`, and `tenant_id`; the browser cannot select the tenant. A service ID
from another workspace returns the same not-found response as an unknown ID.

## API examples

The owner logs in through `POST /api/mini-app/login`; subsequent requests use
the host-only `HttpOnly` session cookie described in [Mission 002](MISSION-002.md).

Create a service:

```http
POST /api/owner/services
Content-Type: application/json
Cookie: luna_session=<session-cookie>

{
  "title": "Consultation",
  "description": "A synthetic example service",
  "durationMinutes": 45,
  "priceMinor": 4500,
  "currency": "USD"
}
```

`GET /api/owner/services` returns `{ "publicSlug": "ws-…", "services": [...] }`.
Owner service objects contain `serviceId`, the service fields above, and
`isActive`. Create returns `201`; list returns `200`.

Archive or reactivate an offering with `PATCH /api/owner/services/{serviceId}`
and `{ "isActive": false }` or `{ "isActive": true }`. The same route edits
service fields. Only supplied fields are changed; invalid values return `400`.

The unauthenticated public endpoint is
`GET /api/public/workspaces/{publicSlug}/services`. It returns
`{ "services": [...] }` with only active service `title`, `description`,
`durationMinutes`, `priceMinor`, and `currency`. It omits service IDs, internal
workspace IDs, owner IDs, database fields, inactive offerings, and session
information. An unknown slug returns `404`; an existing workspace with no
active offerings returns an empty list.

Mission 004 extends each public service object with an opaque, non-sequential
`publicServiceId` for consent-based booking requests. The internal sequential
service database ID remains private.

## Booking and privacy limits

- The public page exposes active offerings to anyone who knows the slug. It
  does not authenticate clients or make the catalog private.
- Mission 003 did not add customer booking requests, slot reservations,
  availability checks, booking confirmation, payments, or calendar integration.
  Mission 004 adds pending requests only; it does not check or reserve time.
- The catalog does not read or process Telegram chat data and does not send
  Telegram messages. No Telegram research or live Telegram test was part of
  this mission.
- No external PostgreSQL service, customer data, paid service, or deployment
  was used. Migration and route tests use PGlite and synthetic owner/service
  values only; this is not evidence of an external database or live account
  integration.
- Rolling back migration `0003_service_catalog` drops the services table and
  removes public slugs. It leaves migration `0001` and `0002` data intact.

## Verification

- `pnpm install --frozen-lockfile`: PASS.
- `pnpm lint`: PASS.
- `pnpm typecheck`: PASS.
- `pnpm test`: PASS (23 tests, including PGlite migration/repository tests and
  local HTTP requests with synthetic sessions and offerings).
- `git diff --check`: PASS.

The existing CI workflow runs the frozen install, lint, typecheck, and test
suite on pull requests. PGlite and loopback HTTP tests do not verify behavior
against an external PostgreSQL instance or live Telegram account.
