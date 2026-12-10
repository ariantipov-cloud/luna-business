# Mission 076 — Client-note lifecycle design

Status: design draft only. This document proposes decisions for review; it does
not authorize product implementation or set a retention period.

## Purpose

Define how owner-only client notes may be edited, deleted, restored, retained,
audited, and isolated before lifecycle controls are built. Mission 074
deliberately made notes append-only until this design exists. The owner must
decide the data-retention and recovery trade-offs before implementation.

## Current behavior and constraints

- Migration 0019 stores a note ID, workspace ID, client ID, body, and creation
  timestamp. The body is bounded to 1–3,000 characters. A composite foreign key
  prevents a note from referring to a client in another workspace.
- The authenticated owner can create and list notes for a client. The server
  derives the workspace from the owner session; callers cannot select it.
  PostgreSQL reads include workspace and client IDs, and a client in another
  workspace is reported as not found.
- Notes are append-only today. There is no update, delete, restore, export, or
  automatic-expiry path. The migration rollback guard refuses to drop the notes
  table while notes remain. The client relationship currently uses
  ON DELETE RESTRICT; there is no owner client-delete route.
- Notes are excluded from AI context, owner summaries, notifications, public
  endpoints, and runtime logs. This boundary must remain unless a separate
  permission and consent design is approved.
- The Mission 075 backup/restore workflow exercises synthetic data in an
  isolated CI PostgreSQL service. It does not establish live backup retention,
  encryption, deletion from backups, or recovery behavior for Railway or
  Production.
- The current owner identity maps one Telegram owner to one workspace. There is
  no staff membership model or multi-user audit actor.

## Proposed lifecycle principles

### Editing

If editing is approved, update the current note in place, preserve the original
creation timestamp, and record a last-edited timestamp. Do not retain prior
note bodies by default: version history duplicates sensitive text and extends
its retention. If the owner needs a content history, define who can see it and
how long it is retained before implementing it.

### Deletion and recovery

Two models are viable; neither is selected yet:

| Model | Owner experience | Data and operational effect |
| --- | --- | --- |
| Immediate hard delete | The note disappears and cannot be restored in LUNA. | Removes the row from the live database in the delete transaction. Copies may remain in backups until those backups expire; restoring an older backup could reintroduce the note unless deletion records are replayed. |
| Reversible delete | The note is hidden but can be restored for a stated period. | The body remains recoverable during the window. A scheduled purge must delete expired bodies, and backup restores must reapply deletions that happened after the restored backup was made. The undo period is also a retention period and must be explicit in the UI. |

An owner-confirmed deletion should identify one note, not delete the client
card. A restore action is only meaningful while the body still exists; after a
purge, the UI must report that recovery is unavailable. A prior database
backup is operational disaster recovery, not an implicit owner-facing undo
feature.

### Retention and backups

Decide separately how long active notes may remain and how long recoverable
copies may remain in backups. If notes expire automatically, define whether the
clock starts at creation or last edit, how owners are notified, and how the
system purges expired records reliably after downtime.

For any deletion that is expected to survive disaster recovery, choose one of
these approaches before implementation:

1. State that deletion from old backups completes only after the maximum
   backup-retention period, and publish that delay; or
2. Maintain a minimal workspace-scoped deletion journal in durable storage
   that is independent of the backups being restored. Before reopening traffic,
   replay verified journal entries newer than the restore point. Fail closed if
   the journal is missing, incomplete, or cannot be verified. Retain it at
   least as long as any backup that could contain the note.

The journal must not contain the note body. A marker stored only inside the
same backup cannot record a deletion made after that backup was taken. The
journal's integrity, independent durability, retention, replay ordering, and
failure procedure must be demonstrated before claiming deleted notes cannot
reappear. No such journal is currently evidenced. Mission 075 does not
implement either live-data guarantee.

### Audit

If auditing is required, prefer metadata-only events: action, workspace, client
and note IDs, timestamp, and an actor reference only if the authenticated
identity model supports it. Never log note text or before/after bodies. A full
content-version history is a separate, higher-retention choice. Audit records
also need an access rule and retention period; keeping them forever can defeat
a deletion promise.

### Workspace isolation

All future list, update, delete, restore, expiry, and audit operations must use
the authenticated workspace. Each query must also scope to the relevant client
and note IDs. Never accept workspace IDs from request bodies or query strings.
Keep the composite workspace/client relationship, use parameterized queries,
and return the existing not-found behavior for a note outside the session's
workspace. Background cleanup and restore replay must carry the workspace ID
from trusted stored state and must not scan or mutate another tenant's rows.

## Decisions required from the owner

| Decision | Options to resolve | Why implementation depends on it |
| --- | --- | --- |
| Active-note retention | Owner keeps notes until deleting them, or notes expire automatically after a chosen period. For automatic expiry, choose whether edits reset the clock. | Determines expiry behavior, owner messaging, and cleanup cadence. No duration is defined in the product docs. |
| Delete semantics | Immediate and irreversible, or reversible for a fixed owner-approved window. | A recovery window necessarily keeps the note body. The window cannot be silently invented. |
| Backup deletion guarantee | Delete from the live database and wait for all copies to age out, or build and validate an independent durable deletion journal for restore replay. | Determines when the product can claim that deleted note content is gone from recoverable copies. A marker in the same restored backup is insufficient. Live backup policy and a journal are not currently verified. |
| Audit scope | No audit trail, metadata-only events, or retained body versions; decide who can view the trail and how long it remains. | Audit data can itself reveal client relationships and can conflict with deletion. |
| Client or workspace removal | Decide whether removing a client/workspace removes notes, blocks removal until notes are handled, or supports an export first. | The current foreign key restricts client deletion and no deletion/export workflow exists. |
| Data protection | Obtain a qualified review of which privacy/platform terms apply to owner-entered notes in the Telegram Mini App; verify encryption-at-rest and key-separation controls for both the database and backups. | Owner product choices do not replace legal/platform review. Current project evidence does not document those controls for notes; they are release gates before real client notes are stored. |

The current [Telegram Bot Platform Developer Terms, §§4.2 and 4.4](https://telegram.org/tos/bot-developers)
describe deletion on request and when retention is no longer necessary, and
state data-at-rest protection requirements for Bot Platform data. Notes are
entered by the business owner through the Mini App, so the precise applicability
to these records and any additional legal duties must be reviewed before
commercial use. This design does not interpret local law or choose a retention
duration. Owner approval of a product policy does not establish legal or
platform compliance by itself.

## Implementation sequence after decisions

1. Record the selected retention, deletion, restore, audit, backup, and client
  removal rules as acceptance criteria.
2. Design only the schema and cleanup mechanism needed by those approved rules;
  keep workspace constraints and the migration rollback guard intact.
3. Add owner-authenticated routes and a clear confirmation/undo experience.
4. Keep note text out of logs, AI requests, summaries, notifications, and
  public routes; test that boundary during edits, deletion, restore, and purge.
5. Add synthetic tests for same-tenant operations, cross-tenant rejection,
  expiry after restart, concurrent edits/deletes, restore behavior, and
  replaying post-backup deletions if that guarantee is chosen.
6. Rehearse only in an isolated non-production database until an approved
  Development test plan exists. Do not treat the synthetic Mission 075 drill
  as proof of live-data deletion or backup policy.

## Design acceptance criteria

- The selected active retention and deletion/restore semantics are explicit,
  including their periods and user-visible wording.
- The design defines whether backups may temporarily retain deleted content
  and either shows a verified independent replay path that prevents deleted
  notes from silently reappearing or states that no such guarantee is available
  until the relevant backups expire.
- Audit events, if any, contain no note text and have a defined access and
  retention policy.
- Every operation is tenant-scoped from the authenticated session; no
  implementation trusts a caller-supplied workspace selector.
- Notes remain unavailable to AI and external messaging unless separately
  approved through a privacy and consent design.
- Owner decisions listed above are resolved before implementation begins.

## Explicit limits

This mission is a document-only design draft. It does not change code, schema,
API behavior, retention settings, backup configuration, Development or
Production data, or the Mission 075 PR. It does not authorize a client-note
delete, restore, export, or AI-context feature.
