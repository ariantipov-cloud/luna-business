CREATE TABLE business_chat_ai_message_order (
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES business_connections (connection_id) ON DELETE CASCADE,
  chat_hash TEXT NOT NULL CHECK (chat_hash ~ '^[a-f0-9]{64}$'),
  message_id BIGINT NOT NULL CHECK (message_id > 0),
  invalidated BOOLEAN NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (workspace_id, connection_id, chat_hash, message_id)
);
CREATE INDEX business_chat_ai_message_order_expiry_idx ON business_chat_ai_message_order (expires_at);
