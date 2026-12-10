ALTER TABLE workspace_event_outbox
  ADD CONSTRAINT workspace_event_outbox_rollback_guard
  CHECK (status = 'completed') NOT VALID;
ALTER TABLE workspace_event_outbox
  VALIDATE CONSTRAINT workspace_event_outbox_rollback_guard;
ALTER TABLE workspace_event_outbox
  DROP CONSTRAINT workspace_event_outbox_rollback_guard;

DROP INDEX workspace_event_outbox_claim_idx;
DROP TABLE owner_attention_snapshots;
DROP TABLE workspace_event_outbox;
