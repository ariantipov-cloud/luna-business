# Mission 030: Accessible AI provider review

## Purpose

Make the owner-facing live marketing request review usable in Telegram's narrow
Mini App window while preserving the exact-data review and explicit send gate.

## Scope

- Replace the long host confirmation for marketing campaign drafts and campaign
  ideas with an accessible in-page dialog.
- Keep the provider name, paid-credit notice, exact request sections, and
  visible Send and Cancel actions together. The content scrolls independently;
  the action row stays visible on small screens.
- Focus Cancel by default. Cancel, Escape, backdrop dismissal, and unsupported
  dialog implementations fail closed without sending a provider request.
- Insert all request details as text nodes. Do not add any client, booking,
  appointment, or chat content to these requests.

## Verification

- `pnpm.cmd test`: 90 passed, 0 failed.
- `pnpm.cmd typecheck`: passed.
- `pnpm.cmd lint`: passed.
- `pnpm.cmd check:browser`: passed.
- Focused tests verify approval, cancellation, Escape, unsupported browser
  behavior, safe text rendering, and local static-asset delivery.
- OpenAI and xAI/Grok were each called once through the owner-facing Telegram
  Mini App on Railway Development. Both calls used only the synthetic
  `Synthetic Demo Studio` profile and `Synthetic Demo Service`; no client,
  booking, appointment, calendar-window, or chat data was included.
- Both live requests returned a campaign draft. The final owner-dashboard
  usage status showed `$0.010859 charged`, `$0.000000 reserved`, of the
  authorized `$5.000000` monthly development cap. The OpenAI call increased
  usage from `$0.000000` to `$0.000305`; after the Grok call it was
  `$0.010859`. No other provider calls were made for this verification.
- The generated drafts were left unsaved in campaign history. No campaign was
  posted or sent to customers. Business-chat AI remains disabled.

## Current state and next step

The code is implemented, locally verified, and deployed to Railway
Development. The bounded owner-only smoke tests confirmed that the exact-data
review dialog sends one request only to the selected provider and that both
OpenAI and xAI/Grok can return a campaign draft. Production was not touched.
Further AI scenarios and commercial-readiness work remain in the broader LUNA
development goal.

## Rollback

Revert this mission's code and static-asset allowlist entry. No database
migration or provider configuration changes are required.
