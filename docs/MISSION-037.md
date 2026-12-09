# Mission 037: OpenAI-first provider selection

## Outcome

When the owner-facing live and cost gates confirm OpenAI is ready, campaign,
assistant, customer-message, availability, and ledger-preparation forms start
with OpenAI selected. The owner can still select xAI (Grok) as the alternative.
If live AI, the budget guard, model pricing, or the OpenAI key is not ready,
forms stay in free preview mode. A provider the owner explicitly selected is
preserved while it remains available.

Selecting a provider or loading configuration never makes an API request.
Existing exact-facts review and separate confirmation before any provider call
or business-data change remain required. Telegram Business AI remains under its
separate disabled gate and per-chat consent.

## Verification

- Unit tests cover OpenAI as the guarded default, free preview when OpenAI is
  unavailable, preserving an explicit Grok or preview choice, and reverting to
  preview when a selected provider becomes unavailable.
- Browser JavaScript syntax check includes the shared provider-selection
  module.
- Full repository suite: 105 passed, 0 failed. Typecheck, lint,
  `check:browser`, and `git diff --check` passed.
- Railway Development deployed commit `86e7af4` successfully. `/health`,
  `/owner-dashboard.js`, `/assistant-dashboard.js`, and
  `/ai-provider-selection.js` each returned HTTP 200; both dashboards import
  the provider module and the deployed module contains the guarded OpenAI
  default.
- No AI provider request or Telegram message is sent by this mission.
- The Development owner dashboard's read-only Telegram status check reports
  that the bot is not connected to LUNA; no webhook change was made.

## Remaining gate

The live provider default was not visually confirmed in an authenticated owner
session: the open Telegram mini-app had lost its owner session, and desktop
window capture failed. The deployed assets and server-side route are verified;
reopening the mini-app from Telegram is still needed for visual confirmation.
Actual Telegram Business validation still requires an isolated synthetic
Business chat; it remains disabled.
