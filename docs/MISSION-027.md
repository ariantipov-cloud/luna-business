# Mission 027: owner-reviewed AI return-visit drafts

Status: implemented and locally verified. No push or external deployment.

## Outcome

An owner can start a generic return-visit message draft directly from a
consented, completed follow-up contact. The card selects the associated active
service in the existing customer-message assistant and scrolls the owner to its
review flow. The owner still checks the exact service facts and approves them
before a draft is prepared.

The assistant receives only the selected purpose, tone, language, and bounded
service title and description. It receives no client name, contact information,
booking, appointment, or follow-up record. The resulting generic text is not
saved or sent. The owner must separately copy and send it. Local mock mode
remains the default; paid providers remain subject to the existing explicit
live-request setting and key configuration.

## Privacy and limits

- The follow-up API adds the service ID needed to select the matching catalog
  entry; it is returned only inside the authenticated owner's workspace.
- Clicking the card button passes only that service ID to the local dashboard
  assistant. No contact name or value is included in an AI request.
- If the service is no longer active, the owner sees an error and must choose
  another active service.
- There is no automated reminder, delivery, schedule, saved draft, or customer
  message.
- No live provider call, real customer data, Railway change, or deployment was
  used for this mission.

## Verification

- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd lint`: PASS.
- `pnpm.cmd check:browser`: PASS.
- `pnpm.cmd test`: PASS (70 tests).
- Targeted follow-up and dashboard tests: PASS.
- `git diff --check`: PASS; Git printed only line-ending notices.
- Changed-file secret scan: PASS (28 files scanned, no key-shaped values found;
  the user's local `AGENTS.md` was excluded).
- No real customer data or live provider calls were used.

## Rollback

Remove the service ID from the owner follow-up contact response and remove the
card action that opens the existing return-visit customer-message draft form.
The booking follow-up consent and retention behavior from Mission 026 is
independent of this action.
