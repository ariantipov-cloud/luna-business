# LUNA Business — Product concept v1.4
LUNA is a proactive intelligent business assistant for independent service professionals. CRM, calendar, finance, communications, and marketing are shared tools and sources of context the assistant uses to help the owner. One configurable platform, separate workspaces, owner dashboard, and public booking page. Pilot with a real solo service provider; validate demand locally before scaling.

LUNA is a temporary technical name. Final product naming, visual identity, and
commercial branding are owner decisions for a later product stage.

## Approved product vision: proactive business assistant

- LUNA is not a CRM with optional AI features. It is an intelligent assistant
  that uses CRM, calendar, finance, communications, and marketing as parts of
  one workspace-aware business context.
- LUNA should notice meaningful business events, identify what may need
  attention, prepare a relevant recommendation or draft, and refresh it when
  its source facts change. The owner should not need to write a prompt or visit
  a separate AI screen to discover routine help.
- The first screen should summarize today's attention: upcoming appointments,
  requests needing review, important reminders, current recommendations, and
  practical next actions. Standard management tools remain available from the
  same app.
- Proactive processing is event-driven and economical, not a continuous stream
  of paid model calls. Use ordinary code for deterministic rules, deduplicate
  or combine repeated events, reuse valid results, and call AI only when a
  specific task needs contextual understanding and passes consent and spend
  controls.
- Every recommendation must be scoped to the authenticated workspace and use
  only context the owner is authorized to provide and the relevant people have
  consented to share. A result must be traceable to its source facts, screened
  for staleness, and refreshed or withdrawn when those facts change.
- LUNA may prepare an action, but the owner retains control: no customer
  message, promotion, booking change, financial record, or other consequential
  business action is executed without the required owner confirmation. Owner
  notifications are separate from customer communication.
- Treat the existing manual assistant as an optional fallback and direct tool;
  it must not be the only way the owner receives routine intelligence.
- Start the field version with a small number of end-to-end scenarios. The
  initial recommendation is a concise daily attention summary and a consented
  new-message recommendation with an owner-reviewed draft. Add other proactive
  scenarios only after their data model, consent, freshness, and cost controls
  are ready.

## Scope
- Smart CRM: selected work chats, new messages only, extract service requests, agreed prices and booking status, not personality or private relationships. Consent and Telegram terms are hard gates; do not disclose chat data to third-party AI providers without the required client authorization.
- Calendar: working hours, breaks, days off, duration, booking conflicts, reschedule/cancel.
- Public booking: branded link, service/date/time, atomic reservation, optional approval, notifications, campaign attribution. Manual and public bookings share availability.
- Finance: confirmed income and expenses only; currency per workspace.
- Retention: owner reminders, draft messages for opted-in clients; no unsolicited outreach.
- AI marketing: use the owner's business facts, voice, audience, services, prices, selected successful prior campaigns, and optionally selected free calendar windows. The owner sets any discount; LUNA calculates promotional prices. Prepare copy and branded visual templates, then save, copy, or share. No autoposting, Instagram connection, or Make integration. Campaign performance learning is a later phase.
- Assistant: text and voice commands using authorized tools, verified business data, and deterministic calculations. Ask for confirmation before changing records or preparing any customer communication; sending remains an owner action.
- Admin: configure brand, services, theme, modules and account without code changes.

## Voice input and owner notifications

- Make voice input available in the core owner workflows: manually adding a
  client, creating notes, preparing a booking, setting a reminder, recording
  income or expenses, and using the AI assistant. Reuse one voice-capture and
  transcript-insertion implementation wherever possible.
- Treat recognition as a convenience, not an automatic action: put the
  transcript into the active field, let the owner review and edit it, and
  require the same confirmation as typed input before saving, changing a
  record, or sending content to an AI provider. Keep ordinary typing available
  whenever recognition or microphone permission is unavailable.
- For private data, prefer on-device recognition. Never silently transmit
  microphone audio to a provider; disclose the destination and obtain the
  required consent before any future remote transcription.
- Verify the actual Telegram Mini App runtime on supported iOS and Android
  devices, including microphone permission, language availability, interruptions,
  and returning to the form. Browser API presence alone is not compatibility
  evidence.
- Let an owner opt in to notifications from the LUNA bot that remain deliverable
  while the Mini App is closed. Notification categories include new bookings,
  reminders, return-contact follow-ups, important AI recommendations, and
  schedule events. Each workspace can enable or disable categories.
- Deliver owner notifications through a durable, workspace-scoped queue with
  stable event identifiers, duplicate suppression, bounded retry and backoff,
  and visible delivery/failure state. Obtain the owner's permission to receive
  bot messages before relying on private bot delivery; include only the minimum
  information needed to open the relevant LUNA screen.
- Owner notifications do not authorize LUNA to send messages to clients.
  Client communication remains an owner-reviewed, separately approved action.

## Channel-independent client CRM

- Keep each specialist's client directory and core CRM usable without Telegram
  Business. Clients may come from Telegram, Instagram, VK, or another source;
  channel integrations must map into the same workspace-scoped client model.
- Support quick manual client creation for any source, with source, name,
  contact details, and an optional profile or conversation link.
- Keep one client card for interaction history, bookings, owner notes, and
  reminders regardless of where the client first contacted the specialist.
- Allow AI recommendations to use the selected client's card, history, and
  notes only within the existing privacy, consent, provider, and spend controls.
  Let the owner manually provide a conversation excerpt for a suggested reply;
  LUNA must keep the result as a draft for owner review and never send it.
- Do not build Instagram or VK integrations in the current scope. Add them only
  in a later approved phase; basic CRM must remain available if Telegram
  Business is disconnected or unsupported.

## Workspace presentation architecture

- LUNA is one shared multi-tenant product. Business rules, APIs, services, and data storage stay in the common application; do not create a separate application copy for each specialist.
- Each workspace may eventually have its own presentation configuration: screen composition and layout, navigation, visible functions, images, logo, colors, typography, and terminology.
- Presentation settings belong to the workspace and must be loaded through the signed-in workspace context. They must never change another workspace's interface or data.
- Keep presentation choices declarative and separate from business logic. Do not execute workspace-supplied code, HTML, or CSS. Use shared components and safe presentation tokens/layout descriptions.
- Save presentation changes as versions, allow an owner to preview before publishing, and support rollback. Keep configurations compatible with shared-core updates; a hidden module is never an authorization check.
- This is an architectural requirement, not current visual-design scope. Do not build a visual constructor or individual workspace designs until a later approved product phase.

## Commercial platform foundations

- Treat a person's account identity separately from a workspace. Preserve Telegram as one authentication method; keep business rules independent of Telegram so a future web client can use the same services and APIs.
- Resolve every request to an authorized workspace on the server. Future membership supports several people per workspace and several workspaces per person, with explicit platform-owner, workspace-owner, staff, and client permissions.
- Keep booking instants in UTC and add a workspace IANA time zone before recurring local-time schedules or reminders. Locale, currency, and date formats are workspace settings; financial summaries never combine currencies.
- Use one server-side entitlement service for trial, manual access, suspension, expiry, and future verified-payment renewals. Payment adapters report confirmed events into that service; they do not grant access independently.
- Before paid AI use, reserve against global and workspace limits, account for provider/model token usage and estimated cost, and make repeat requests idempotent. AI outages must not disable ordinary CRM and booking operations.
- Product-wide data lifecycle, payment integrity, backups, restore, operations, security, and commercial-launch gates are maintained in [ARCHITECTURE.md](ARCHITECTURE.md), which is the detailed evidence and planning record for these requirements.

## Platform administration

- Plan a separate platform-owner Super Admin area for managing specialist accounts, workspaces, workspace presentation settings, individually enabled product modules, access status, and subscription status.
- Super Admin privileges must be distinct from specialist owner sessions and regular workspace APIs. Cross-workspace operations require a separate, narrowly scoped privileged authorization path and an audit trail.
- Access and subscription administration must work independently of payment integrations. Super Admins can grant free or trial access for an arbitrary period, extend access, suspend and restore access without deleting the specialist's data, and inspect the full change history.
- Access expires automatically at its configured end time. Future payment integrations may renew access only after verified payment, by calling the same server-side entitlement mechanism used by manual grants; payment adapters must not implement a separate access system.
- Keep payment status, access grants, suspension state, and audit history explicit and traceable. Suspending access must preserve workspace data; retention and deletion follow separate product rules.
- Keep one-time interface-setup charges separate from recurring subscriptions. Verify payments server-side, process duplicate events idempotently, and retain the history of payments, renewals, cancellations, and refunds. Specific prices, plans, and payment integrations remain for owner approval.
- Plan per-workspace and aggregate AI/API usage and cost visibility, with configurable limits enforced before provider calls. Later commercial analytics must distinguish usage cost from revenue and must not expose client content to administrators.
- Keep the Super Admin UI and subscription-management implementation out of the current AI and MVP work. Schedule it for the platform administration and commercial-validation phase after the account and subscription model is defined.

Cross-cutting commercial architecture requirements, current code evidence,
deferral costs, and readiness gates are tracked in
[ARCHITECTURE.md](ARCHITECTURE.md).
## Acceptance
Simple enough to use unaided; no double booking or cross-workspace access; measure time saved and API cost. Test willingness to pay and onboarding without code changes. Proposed subscription and setup pricing is not validated.
