# LUNA Business — Product concept v1.2
Personal business office for independent service professionals. One configurable platform, separate workspaces, owner dashboard and public booking page. Pilot with a real solo service provider; validate demand locally before scaling.
## Scope
- Smart CRM: selected work chats, new messages only, extract service requests, agreed prices and booking status, not personality or private relationships. Consent and Telegram terms are hard gates; do not disclose chat data to third-party AI providers without the required client authorization.
- Calendar: working hours, breaks, days off, duration, booking conflicts, reschedule/cancel.
- Public booking: branded link, service/date/time, atomic reservation, optional approval, notifications, campaign attribution. Manual and public bookings share availability.
- Finance: confirmed income and expenses only; currency per workspace.
- Retention: owner reminders, draft messages for opted-in clients; no unsolicited outreach.
- AI marketing: use the owner's business facts, voice, audience, services, prices, selected successful prior campaigns, and optionally selected free calendar windows. The owner sets any discount; LUNA calculates promotional prices. Prepare copy and branded visual templates, then save, copy, or share. No autoposting, Instagram connection, or Make integration. Campaign performance learning is a later phase.
- Assistant: text and voice commands using authorized tools, verified business data, and deterministic calculations. Ask for confirmation before changing records or preparing any customer communication; sending remains an owner action.
- Admin: configure brand, services, theme, modules and account without code changes.

## Workspace presentation architecture

- LUNA is one shared multi-tenant product. Business rules, APIs, services, and data storage stay in the common application; do not create a separate application copy for each specialist.
- Each workspace may eventually have its own presentation configuration: screen composition and layout, navigation, visible functions, images, logo, colors, typography, and terminology.
- Presentation settings belong to the workspace and must be loaded through the signed-in workspace context. They must never change another workspace's interface or data.
- Keep presentation choices declarative and separate from business logic. Do not execute workspace-supplied code, HTML, or CSS. Use shared components and safe presentation tokens/layout descriptions.
- This is an architectural requirement, not current visual-design scope. Do not build a visual constructor or individual workspace designs until a later approved product phase.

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
