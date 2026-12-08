# Mission 016 — Owner-selected calendar periods in campaigns

## Scope and behavior

The owner may choose up to three of their one-time availability windows while
preparing a campaign. LUNA includes only future portions within 60 days, splits
them around confirmed appointments, merges overlapping periods, and keeps only
free periods long enough for every selected service. Expired, out-of-range,
removed, or fully occupied selections are rejected before any provider call.

The owner reviews the exact computed periods in the live-provider confirmation.
The prompt treats them as current UTC facts, not reservations, and tells the
provider to preserve the listed times and ask readers to confirm availability.
Mock preview shows the periods without calling a provider. The live request must
include a hash of the previewed campaign brief; if prices, availability, or
profile facts changed after confirmation, LUNA rejects the request before a
provider call. No calendar period is selected automatically.

## Privacy boundary

The availability query is workspace-scoped and reads only the selected owner's
availability rows plus confirmed appointment start/end timestamps. The
repository does not select client names, service titles, appointment IDs, or
offset metadata for this operation. Cancelled appointments are omitted. The
provider request and saved campaign brief receive only the resulting start and
end UTC instants; window IDs and appointment records are not included.

The confirmation states that calendar details are sent to the selected
provider. Availability can change after generation, so the copy must not claim
that an opening is reserved or guaranteed. The normal owner approval and paid
request gates remain in place.

## Changed files

- Safe interval calculation: `src/marketing-availability.ts`.
- Workspace-scoped busy-interval query: `src/appointments.ts`,
  `src/repository.ts`, `src/memory-repository.ts`, and
  `src/postgres-repository.ts`.
- Request, brief parser, mock preview, and campaign prompt: `src/marketing.ts`.
- Authenticated selection validation and brief composition: `src/app.ts`.
- Optional calendar-period selection and exact live confirmation:
  `public/owner-dashboard.html` and `public/owner-dashboard.js`.
- Synthetic interval, parser, provider-free preview, tenant-isolation and
  repository tests: `test/marketing.test.ts`, `test/appointments.test.ts`, and
  `test/postgres-repository.test.ts`.

## Verification and limits

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (50 tests).
- `pnpm.cmd check:browser`: PASS.
- Tests use synthetic owner, service, appointment and calendar data. No paid
  provider request or customer-data processing occurred.
Railway `development` deployment `633d4c5a-d566-4e5d-926f-5297f9772796` from
commit `4e013d7e8b823a0b1696a27eaaa64729fe68fe92` completed successfully.
`GET /health` and `GET /owner` on
`https://luna-business-api-development.up.railway.app` both returned HTTP 200.
`AI_LIVE_REQUESTS_ENABLED` is set to `false`; the OpenAI and xAI key names are
present but values are hidden in this verification. No live provider requests
or customer-data processing occurred. The environment still has no database or
Telegram bot token, so persistent owner login is unavailable.

## Rollback

This mission adds no migration. Reverting it removes the campaign calendar
selection and the read-only confirmed-interval query; the existing availability
and appointment data remains unchanged.
