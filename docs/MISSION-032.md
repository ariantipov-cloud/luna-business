# Mission 032 — Privacy-preserving owner calendar assistant

## Outcome

The read-only owner assistant can summarize calendar appointments for an
explicit date range. It accepts only an unambiguous supported question about
the service catalog, ledger, or calendar; questions that combine tools or omit
the required ledger/calendar period are rejected.

Calendar facts contain only daily counts of confirmed, completed, and cancelled
appointments. The repository groups each appointment by its saved local date
and returns status counts scoped to the signed-in workspace. The query does not
select appointment IDs, customer names, contact values, service titles, or
individual time slots. The selected AI provider receives only these aggregate
counts and the requested date range after the owner reviews the exact facts.

Mock remains the default and makes no provider request. OpenAI and xAI/Grok use
the existing shared live-request switch, selected-provider flow, spend guard,
and facts-hash confirmation. The assistant remains read-only; it cannot edit
appointments, contact clients, or send messages.

## Implementation

- `src/appointments.ts`: shared date-range and daily-summary contracts.
- `src/repository.ts`: tenant-scoped summary repository method.
- `src/postgres-repository.ts`: SQL aggregation that reads no client or
  appointment detail columns.
- `src/memory-repository.ts`: equivalent local-date and workspace-scoped
  aggregation for synthetic/test runs.
- `src/assistant.ts` and `src/app.ts`: intent selection, bounded facts, mock
  response, and authenticated route composition.
- `src/marketing.ts`: provider task and data-minimization instructions.
- `public/owner-dashboard.html` and `public/assistant-dashboard.js`: date-range
  guidance, review copy, and display of exact aggregate counts.
- `test/assistant.test.ts`, `test/postgres-repository.test.ts`, and
  `test/dashboard.test.ts`: parsing, tenant isolation, local-date grouping,
  provider payload exclusion, and interface checks.

## Verification and limits

All implementation checks use synthetic records and provider stubs. No paid
provider request, client data, Telegram message, database migration, Railway
change, or deployment was used for this mission. The local repository tests
verify that the PostgreSQL query groups by the appointment's saved UTC offset
and scopes rows to one workspace. The assistant output continues to keep exact
counts in the deterministic facts panel; generated commentary does not supply
new numbers or dates.

This summary shows counts, not customer identities, exact times, pending
booking requests, or available time slots. The calendar's date grouping uses
the offset stored with each booking; a workspace IANA time zone is a separate
future architecture step. The code has not been deployed or live-tested.

## Rollback

Revert the read-only calendar intent, repository aggregation method, interface
copy, tests, and this mission record. No data migration or persisted AI state
was added.
