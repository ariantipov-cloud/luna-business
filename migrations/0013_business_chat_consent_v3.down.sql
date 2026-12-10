ALTER TABLE business_chat_ai_consents
  ADD CONSTRAINT business_chat_ai_consents_v3_rollback_guard
  CHECK (consent_version <> 'telegram-chat-ai-v3') NOT VALID;
ALTER TABLE business_chat_ai_consents
  VALIDATE CONSTRAINT business_chat_ai_consents_v3_rollback_guard;
ALTER TABLE business_chat_ai_consents
  DROP CONSTRAINT business_chat_ai_consents_v3_rollback_guard;

ALTER TABLE business_chat_ai_consents
  DROP CONSTRAINT business_chat_ai_consents_consent_version_check;

ALTER TABLE business_chat_ai_consents
  ADD CONSTRAINT business_chat_ai_consents_consent_version_check
  CHECK (consent_version IN ('telegram-chat-ai-v1', 'telegram-chat-ai-v2'));
