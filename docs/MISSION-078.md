# Mission 078 — Workspace event snapshot serialization

## Scope

Prevent concurrent workspace event workers from replacing a newer owner-attention snapshot with an older refresh. The live owner API and event types remain unchanged. This mission adds no notifications, AI calls, schema migration, or production operation.

## Processing invariants

- A worker acquires a session advisory lock for the event's workspace before opening its refresh transaction. The transaction uses `REPEATABLE READ`, so the four source reads and snapshot upsert share one PostgreSQL view.
- Snapshot upsert and event completion commit in the same transaction. A handler or database failure rolls back both. A disconnected PostgreSQL session releases its advisory lock; the event lease and attempt limit allow a later worker to reclaim work.
- The claimed attempt count is a fencing token. Before refresh, on completion, and when scheduling a retry, the stored attempt must still match. A worker whose lease was reclaimed cannot overwrite a snapshot, complete the newer attempt, or reschedule it.
- Reads and writes use the workspace ID carried by the claimed event. The worker serializes events for each workspace within a batch; the repository lock also serializes workers in separate processes.
- If the lock wait exceeds 30 seconds, the event attempt is retried with the existing bounded backoff. The worker releases its pool connection between failed non-blocking lock attempts.

## Batch and connection limits

The worker still claims up to 20 events per poll, with the existing 5-second poll interval. It processes events for one workspace serially and up to four workspace groups concurrently. The production pool is configured for 10 connections, so this worker itself uses at most four event connections at once; this does not reserve the other six from API requests or other workers. Non-blocking advisory-lock retries do not retain a connection while waiting.

This preserves multi-event batches and permits parallel refreshes across workspaces. It does not establish a global connection ceiling across multiple application instances, reserve pool capacity from other traffic, or guarantee a measured events-per-second rate; total database load still depends on instance count and API traffic. No load or throughput benchmark was run.

## Failure and recovery

If the current attempt is stale, the worker returns without touching the snapshot. If a refresh fails before commit, the snapshot and lease extension roll back; a fenced retry records a bounded delay or dead-letters the fifth failure. If a worker loses its connection around commit, a later delivery checks the event state and attempt token before doing any work, making a committed event a no-op.

## Verification limits

Deterministic memory-repository regressions force two same-workspace workers to arrive out of order, check that a reclaimed attempt cannot persist a stale snapshot, verify per-workspace facts, and enforce the four-group local concurrency cap. PGlite-backed repository tests exercise the SQL transaction, rollback, and stale-attempt fencing paths.

The current base CI has only the PGlite harness; it has no PostgreSQL service. The local environment has no `psql`, PostgreSQL server, or Docker, and the Mission 075 PostgreSQL backup/restore harness is on an unmerged PR and is not a dependency here. Therefore this mission does **not** claim a real simultaneous PostgreSQL integration test or production concurrency measurement. CI-level real-PostgreSQL concurrency remains unverified.
