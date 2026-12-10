ALTER TABLE business_chat_ai_suggestions
  DROP CONSTRAINT business_chat_ai_suggestions_stale_redaction_check,
  DROP COLUMN source_state,
  DROP COLUMN source_fingerprint;
