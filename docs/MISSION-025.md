# Mission 025 — Public booking and withdrawal pages

## Status and outcome

The owner dashboard now shows a shareable public booking URL for the current
workspace. A client can open `/booking?workspace=<slug>`, review the current
booking consent notice, choose an active service and preferred future date and
time, enter a name and one contact method, and submit a pending booking request.
The page reports that a request is not an appointment confirmation or payment.
The owner must review and separately confirm it.

After a successful submission, the browser displays the one-time private
revocation code and a link to `/booking/revoke`. The client can enter the code
there to revoke the request. The code is not stored by the page in browser
storage. The server accepts only future preferred times, in addition to the
existing request validation and consent-version checks.

## Privacy and boundaries

- The pages use the existing public booking and revocation APIs. No new
  persistence model or database migration was added.
- The client must affirm the current booking notice before submitting. The
  server remains authoritative for the notice version and validates submitted
  fields.
- The public request remains pending and does not reserve a calendar slot.
  Atomic reservation, client cancellation/rescheduling, campaign attribution,
  and payment processing remain outside this mission.
- The new flow does not send client information to OpenAI, xAI/Grok, Telegram,
  email, or SMS. It adds no AI consent for client data and no customer-message
  sending feature.
- Existing retention and revocation behavior is documented in
  [Mission 004](MISSION-004.md); this page does not introduce an expiry job.

## Changed files

- `public/booking.html`, `public/booking.js`, and `public/booking.css`: responsive
  public booking form, consent display, client-side validation, submission, and
  one-time revocation-code display.
- `public/booking-revoke.html` and `public/booking-revoke.js`: client request
  withdrawal form.
- `public/owner-dashboard.html`, `public/owner-dashboard.js`, and
  `public/owner-dashboard.css`: owner share-link panel.
- `src/app.ts`: serves the pages and assets and rejects past booking times.
- `test/booking-requests.test.ts` and `test/dashboard.test.ts`: cover past-time
  rejection, page/asset wiring, consent endpoint use, and client-side safety
  constraints.
- `README.md`, `docs/DEVELOPMENT.md`, and this file: usage and scope notes.

## Verification and limitations

Local checks completed for this change:

- `pnpm.cmd lint`: passed.
- `pnpm.cmd typecheck`: passed.
- `pnpm.cmd check:browser`: passed.
- `pnpm.cmd test`: passed (69 tests).
- `git diff --check`: passed with the final documentation and code changes.

Remote verification:

- GitHub Actions [CI run 39](https://github.com/ariantipov-cloud/luna-business/actions/runs/48221857397): passed for commit `bbfd0fbe8d609cb30df5b6026d069cc029fad194`.
- Railway Development [deployment e4da4f0f-8e5d-4ebe-9665-e59edd7059a8](https://railway.com/project/cd328378-8757-4d2a-bff6-dc2768805055/service/3e7f60e3-a42d-45c8-94c7-b27ad879a770?id=e4da4f0f-8e5d-4ebe-9665-e59edd7059a8&environmentId=b6694366-98d6-4be7-a2c7-2ddd3b1a0cb6): succeeded with one replica online.
- The deployed `/health`, `/booking`, `/booking/revoke`, `/booking.js`, and `/booking-revoke.js` routes returned HTTP 200.

These checks validate the API and static page/script wiring, not a real-browser
booking session. No real client data, provider request, Telegram message,
external database, or paid API call was used. Railway Development has no
`DATABASE_URL` and therefore cannot provide persistent authenticated owner
sessions or a production-like booking flow until storage is configured. The
service also lacks a verified live Telegram owner session in this environment.

## Rollback

Revert the public booking and withdrawal assets, owner share-link panel, static
route additions and future-time validation in `src/app.ts`, associated tests,
and this mission documentation. This mission adds no database migration or
external service integration.
