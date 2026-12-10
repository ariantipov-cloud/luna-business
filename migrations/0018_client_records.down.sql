ALTER TABLE client_records
  ADD CONSTRAINT client_records_rollback_guard CHECK (FALSE) NOT VALID;
ALTER TABLE client_records
  VALIDATE CONSTRAINT client_records_rollback_guard;
ALTER TABLE client_records
  DROP CONSTRAINT client_records_rollback_guard;

DROP INDEX client_records_workspace_recent_idx;
DROP TABLE client_records;
