ALTER TABLE business_chat_ai_consent_commands
  ADD CONSTRAINT business_chat_ai_consent_commands_rollback_guard CHECK (FALSE) NOT VALID;
ALTER TABLE business_chat_ai_consent_commands
  VALIDATE CONSTRAINT business_chat_ai_consent_commands_rollback_guard;
ALTER TABLE business_chat_ai_consent_commands
  DROP CONSTRAINT business_chat_ai_consent_commands_rollback_guard;

ALTER TABLE business_chat_ai_consents
  ADD CONSTRAINT business_chat_ai_consents_ordering_rollback_guard CHECK (FALSE) NOT VALID;
ALTER TABLE business_chat_ai_consents
  VALIDATE CONSTRAINT business_chat_ai_consents_ordering_rollback_guard;
ALTER TABLE business_chat_ai_consents
  DROP CONSTRAINT business_chat_ai_consents_ordering_rollback_guard;

DROP INDEX business_chat_ai_consent_commands_expiry_idx;
DROP TABLE business_chat_ai_consent_commands;

DROP INDEX processed_updates_processed_at_idx;

ALTER TABLE business_chat_ai_consents DROP COLUMN granted_message_id;
ALTER TABLE business_chat_ai_consents
  DROP CONSTRAINT business_chat_ai_consents_consent_version_check;
ALTER TABLE business_chat_ai_consents
  ADD CONSTRAINT business_chat_ai_consents_consent_version_check
  CHECK (consent_version = 'telegram-chat-ai-v1');
