ALTER TABLE client_notes
  ADD CONSTRAINT client_notes_rollback_guard CHECK (FALSE) NOT VALID;
ALTER TABLE client_notes
  VALIDATE CONSTRAINT client_notes_rollback_guard;
ALTER TABLE client_notes
  DROP CONSTRAINT client_notes_rollback_guard;

DROP INDEX client_notes_workspace_client_recent_idx;
DROP TABLE client_notes;
