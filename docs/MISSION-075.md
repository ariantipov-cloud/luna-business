# Mission 075 — Synthetic PostgreSQL backup/restore drill

## Outcome

Add a repeatable CI drill that migrates an isolated PostgreSQL database, inserts synthetic rows for two workspaces, creates a custom-format logical backup, restores it into a newly created isolated database, and verifies the restored schema and selected data. This exercises the repository's migration and PostgreSQL backup/restore path before commercial operation.

The drill is limited to synthetic CI data. It does not configure or verify Railway, Development, or Production backups, point-in-time recovery, retention, or restore procedures for live data.

## Scope

- Add a path-filtered GitHub Actions workflow with an ephemeral PostgreSQL service and PostgreSQL client tools.
- Apply all current migrations to a fresh temporary source database and seed only fixed synthetic data in at least two workspaces.
- Use `pg_dump` custom format and `pg_restore` into a separate, newly created temporary database.
- Verify migration versions, exact selected rows, tenant separation, and representative schema constraints/indexes after restore.
- Fail closed for malformed settings, non-loopback PostgreSQL connections, identical source/restore names, or pre-existing temporary database names.
- Suppress connection strings, passwords, and row values from command output; remove only databases and backup artifacts created by this run.
- Add focused automated tests for configuration, loopback, target-name, collision, and cleanup-scope guards.

## Acceptance criteria

1. The CI workflow runs only when the drill's code, migrations, workflow, or documentation changes and has read-only repository permissions.
2. Each run creates fresh source and restore databases on its local PostgreSQL service, applies the current migration set, and seeds synthetic records for two distinct workspaces.
3. A custom-format `pg_dump` artifact restores successfully with `pg_restore` into a different, previously absent database.
4. The drill verifies equal schema-migration versions and exact expected synthetic records, plus representative constraints and indexes.
5. Unit tests demonstrate rejection of non-loopback or malformed connection configuration, identical database names, and collisions with pre-existing temporary databases.
6. Cleanup drops only databases whose creation this run confirmed and deletes only this run's backup file and empty temporary directory; failures are reported without exposing secrets or data.
7. Documentation states that this is a synthetic CI drill and not evidence of Railway or Production backup coverage.

## Coordination and file overlap

Mission 075 started in a separate worktree at `5f3874d170c09866a493b6c87b1f8437a032b839`, then was rebased before PR creation onto `aa14e84f71b8c3b2fdf4c671db8fd47b1509bd6d`, after Mission 074's code commit `b3691c40a8ea3a74d406c86ba63fb2ea4495dcf8` and documentation commit `aa14e84`. The primary developer confirmed that Mission 074 edited client-note code, migration `0019_client_notes`, related repository/API/UI files and tests. Mission 074 updated `docs/DEVELOPMENT.md`; Mission 075 left `docs/ARCHITECTURE.md` untouched, and the dispatcher received the confirmed overlap list and a request to insert the architecture note later without conflict.

## Verification

- `pnpm install --frozen-lockfile`: passed.
- `pnpm lint`: passed.
- `pnpm typecheck`: passed.
- `pnpm test` on the final code base `aa14e84f71b8c3b2fdf4c671db8fd47b1509bd6d`: passed, 180/180 tests, including the four Mission 075 safety tests and Mission 074.
- `pnpm check:secrets`: passed.
- `git diff --check`: passed.
- Early CI attempts exposed a missing required workspace `public_slug` and a PostgreSQL client/service version mismatch. The fixture now supplies and verifies distinct valid slugs; the workflow pins Ubuntu 24.04 and checks the PostgreSQL 16 client versions before running.
- Dedicated backup/restore workflow run 5 passed on PostgreSQL 16.16: safety tests passed 4/4, the custom-format backup restored successfully, and schema plus synthetic rows matched. [Run details](https://github.com/ariantipov-cloud/luna-business/actions/runs/48566809652).
- General GitHub Actions CI run 142 passed.
- Local `pg_dump`/`pg_restore` execution: not run because this workstation has no PostgreSQL client tools or Docker service.
- Railway and Production were not accessed or tested.
