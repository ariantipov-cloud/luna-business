# Mission 056: Owner-controlled sharing for AI marketing

## Outcome

Marketing drafts can be shared from both the current result and saved campaign
history through the device's native share sheet. The owner can also share the
locally rendered campaign card as a PNG when the browser confirms file-sharing
support. If file sharing is unavailable, LUNA offers to share the campaign text
and explains that the PNG can be downloaded and attached manually.

Sharing happens only after the owner taps a share button. Previewing or
downloading the card makes no network request. LUNA does not automatically
publish or send the campaign to customers.

## Privacy and provider boundary

The campaign draft and locally rendered image are passed only to the operating
system share sheet after an explicit owner action. The browser does not send
them to LUNA's server or an AI provider for sharing. Campaign cards still use
only workspace business facts and include no client, chat, or appointment data.

## Verification and limits

- Synthetic unit tests cover successful text sharing, file sharing, text-only
  fallback, user cancellation, and unsupported or failed share APIs.
- The local HTTP dashboard test verifies the new share module is served with
  the page's restrictive security policy.
- Focused sharing and dashboard tests passed 8/8; the full local suite passed
  134/134. Lint, typecheck, browser syntax, repository secret scan, and
  `git diff --check` passed.
- No paid AI call, Telegram request, customer data, or live external share was
  used. Availability of native file sharing depends on the owner's browser and
  operating system and has not been tested on every device.

## Rollback

Remove the share controls and `public/marketing-sharing.js`, its declaration and
tests, the static asset route, and this mission record. No database migration or
stored-data change is introduced.
