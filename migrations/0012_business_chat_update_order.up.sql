ALTER TABLE business_chat_ai_consents
  DROP CONSTRAINT business_chat_ai_consents_consent_version_check;

ALTER TABLE business_chat_ai_consents
  ADD CONSTRAINT business_chat_ai_consents_consent_version_check
  CHECK (consent_version IN ('telegram-chat-ai-v1', 'telegram-chat-ai-v2'));

ALTER TABLE business_chat_ai_consents
  ADD COLUMN granted_message_id BIGINT CHECK (granted_message_id IS NULL OR granted_message_id > 0);

CREATE INDEX processed_updates_processed_at_idx ON processed_updates (processed_at);

CREATE TABLE business_chat_ai_consent_commands (
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES business_connections (connection_id) ON DELETE CASCADE,
  chat_hash TEXT NOT NULL CHECK (chat_hash ~ '^[a-f0-9]{64}$'),
  last_message_id BIGINT NOT NULL CHECK (last_message_id > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (workspace_id, connection_id, chat_hash)
);

CREATE INDEX business_chat_ai_consent_commands_expiry_idx
  ON business_chat_ai_consent_commands (expires_at);
