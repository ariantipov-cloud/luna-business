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
- These checks use synthetic data and mocked services. No provider request or
  API spend occurred while implementing this mission.

## Current state and next step

The code is implemented and locally verified. Deployment of this mission to
Railway Development and the bounded OpenAI/xAI owner-only smoke tests remain
pending. Those live checks must use only the synthetic studio profile and
service, stay inside the owner's existing shared monthly cap, and confirm
that one campaign request reaches only the selected provider. Business-chat
AI remains disabled and is outside these smoke tests.

## Rollback

Revert this mission's code and static-asset allowlist entry. No database
migration or provider configuration changes are required.
