# Mission 079 — protect Telegram message freshness across event ordering

Status: implementation and synthetic checks in progress. Do not treat this as
closing the live Telegram mission.

## Outcome and scope

Do not prepare or dispatch an AI request for an obsolete Telegram Business
message when its edit or deletion was already handled. Preserve tenant and
chat isolation, the existing per-chat provider-specific consent and spend
gates, and the owner's review of results. Do not store original message text.

## Required evidence

- Synthetic edit-before-original and delete-before-original cannot produce an
  AI request or a current suggestion, in memory and PostgreSQL repositories.
- Parallel transactions cannot both observe an absent invalidation and allow a
  stale suggestion to commit. Verify the locking/serialization protocol against
  actual PostgreSQL with independent connections; PGlite alone is insufficient.
- An edit or deletion processed after pending creation withdraws its suggestion;
  a late AI result cannot restore its facts. Recheck both freshness and consent
  immediately before dispatch and handle lookup failures closed.
- Events in different workspaces, connections, chats and messages do not block
  unrelated messages; replay, message ID reuse boundaries, out-of-order opt-in,
  opt-out and reconnect are covered.
- Invalidation metadata has a documented bounded lifetime and contains no text,
  client names or directly exposed chat identifiers. State explicitly what
  happens after expiration and how the bound relates to delayed delivery and
  retries. Do not present bounded suppression as protection against unlimited
  historic replay.
- Existing enabled/disabled connection, source-redaction, duplicate prevention,
  consent, error, and cost reservation tests continue passing. Add migration
  up/down coverage if persistence changes.

## Boundaries

Synthetic-only checks; no live Telegram actions, AI provider calls, customer
messages, Production changes, publication, deployment or merge. Mission 078
uses overlapping database components and must finish before implementation.

An edit that arrives after a provider request has already begun cannot retract
data already transmitted. Checks immediately before dispatch narrow, but cannot
eliminate, that timing window; tests and documentation must not claim otherwise.

Mixed-version rollout is not protected: an older instance can acknowledge an
edit or deletion without recording a source-order row, so a newer instance may
later process an obsolete original. Before enabling inbound AI on a deployment,
disable that flow and drain all old instances; verify the migration and the new
version are active throughout the deployment, then re-enable only after the
documented Telegram pending-update retention interval has passed or queued old
events have been safely handled. Old pending suggestions have no source-order
row and the new pre-dispatch check rejects them. This is a deployment prerequisite,
not evidence that a rollout has been performed or approved.

The source-order table stores only workspace, connection, keyed chat hash,
message number, invalidation state and expiry; it never stores message text.
The existing privacy cleanup deletes entries after 48 hours, twice Telegram's
documented 24-hour update retention. An arbitrary replay after cleanup is not
protected. Rollback fails while these records exist; allowing cleanup first
preserves the guard instead of silently discarding it.

The SQL implementation serializes conflicting source rows through PostgreSQL
upsert before pending suggestion creation or redaction. PGlite and in-memory
tests cover edit/delete arriving before the original, workspace/chat isolation,
expiry, and a mock-provider edit during reservation. A separate local,
checksum-verified PostgreSQL 16.16 cluster with two independent connections
passed transaction-race checks covering invalidation before creation,
creation before invalidation, and a pre-dispatch check waiting for an in-flight
invalidation. Both source creation and invalidation were also checked with a
synthetic timestamp after 2038, as was the existing consent-command watermark.
The temporary server was stopped afterward. This
does not establish production behavior or live Telegram delivery. Existing
production, Development and provider state is unchanged.

Local verification after strengthening the pre-dispatch check: 182/182 tests,
lint, typecheck, browser-script checks, secret scan, diff whitespace check, and
the real-PostgreSQL concurrency harness passed on synthetic data. No real
Telegram or AI calls were made. Do not deploy or publish this change without
the required review and authorization.
