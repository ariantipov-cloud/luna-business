# Development plan v0.2
Status: the local tenant-scoped PostgreSQL foundation, authenticated owner
sessions, services, booking requests, and appointment confirmation are
implemented and tested with PGlite. A live PostgreSQL service, Telegram account
and deployment have not been tested.
Proposed stack: TypeScript, Telegram Mini App, Bot API, PostgreSQL, Railway, OpenAI. Modular monolith initially.
0. Validate Telegram business connection, selected chat updates and management entry, consent and data terms, public booking deep link, notification limits. Synthetic data only.
1. Foundation: local HTTP/initData/webhook checks, versioned tenant-scoped PostgreSQL persistence, authenticated owner sessions, and an owner-managed service catalog with public read-only listings are implemented. Mission 004 adds consent-based client booking requests, token-based revocation, and owner review/removal. Mission 005 adds owner availability windows and atomic appointment confirmation/cancellation. Live Telegram and external PostgreSQL verification remain open.
2. CRM and calendar: verified facts vs inferred suggestions; idempotent events; booking concurrency, timezone, working hours, rest days.
3. Public booking and finance: atomic reservations, cancel/reschedule, owner approval, campaign attribution; no revenue until confirmed payment.
4. Mobile UI and branding; test on real devices with pilot owner.
5. Assistant, retention and marketing: structured outputs, tool permissions, confirmation, token budgets, shareable templates; no autoposting.
6. Pilot, measure usefulness and costs, fix defects.
7. Admin onboarding, subscription and commercial validation.
Each mission requires test evidence, changed files, known limitations, rollback notes. No secrets or personal data in this public repo. No NEXUS changes.

For database configuration, migration apply/rollback commands, stored fields,
and the distinction between PGlite tests and an external PostgreSQL check, see
[Mission 001](MISSION-001.md). For owner sessions, see
[Mission 002](MISSION-002.md). For the service catalog and public workspace
page endpoint, see [Mission 003](MISSION-003.md). For client-submitted
booking requests, consent, revocation, and retention, see
[Mission 004](MISSION-004.md).
For owner-managed availability and appointment confirmation, see
[Mission 005](MISSION-005.md).
