ALTER TABLE ai_usage_events
  ADD CONSTRAINT ai_usage_events_rollback_guard CHECK (FALSE) NOT VALID;
ALTER TABLE ai_usage_events
  VALIDATE CONSTRAINT ai_usage_events_rollback_guard;
ALTER TABLE ai_usage_events
  DROP CONSTRAINT ai_usage_events_rollback_guard;

DROP INDEX ai_usage_events_provider_model_idx;
DROP INDEX ai_usage_events_workspace_period_idx;
DROP TABLE ai_usage_events;
DROP TABLE ai_usage_workspace_months;
DROP TABLE ai_usage_global_months;
