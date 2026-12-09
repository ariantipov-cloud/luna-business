CREATE TABLE business_chat_ai_consents (
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES business_connections (connection_id) ON DELETE CASCADE,
  chat_hash TEXT NOT NULL CHECK (chat_hash ~ '^[a-f0-9]{64}$'),
  client_label TEXT NOT NULL CHECK (length(client_label) BETWEEN 1 AND 100),
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'xai')),
  consent_version TEXT NOT NULL CHECK (consent_version = 'telegram-chat-ai-v1'),
  granted_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > granted_at AND expires_at <= granted_at + INTERVAL '12 months'),
  PRIMARY KEY (workspace_id, connection_id, chat_hash)
);

CREATE TABLE business_chat_ai_suggestions (
  suggestion_id BIGSERIAL PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  chat_hash TEXT NOT NULL CHECK (chat_hash ~ '^[a-f0-9]{64}$'),
  client_label TEXT NOT NULL CHECK (length(client_label) BETWEEN 1 AND 100),
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'xai')),
  source_message_id BIGINT NOT NULL CHECK (source_message_id > 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'ready', 'unavailable')),
  service_request TEXT,
  agreed_price TEXT,
  booking_status TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at),
  FOREIGN KEY (workspace_id, connection_id, chat_hash)
    REFERENCES business_chat_ai_consents (workspace_id, connection_id, chat_hash) ON DELETE CASCADE,
  UNIQUE (workspace_id, connection_id, chat_hash, source_message_id),
  CHECK (
    (status IN ('pending', 'unavailable')
      AND service_request IS NULL AND agreed_price IS NULL AND booking_status IS NULL)
    OR (status = 'ready'
      AND (service_request IS NULL OR length(service_request) BETWEEN 1 AND 400)
      AND (agreed_price IS NULL OR length(agreed_price) BETWEEN 1 AND 40)
      AND booking_status IN ('inquiry', 'price_agreed', 'booking_requested',
        'booking_confirmed', 'cancellation_requested', 'unclear'))
  )
);

CREATE INDEX business_chat_ai_suggestions_workspace_expiry_idx
  ON business_chat_ai_suggestions (workspace_id, expires_at);

CREATE INDEX business_chat_ai_suggestions_workspace_created_idx
  ON business_chat_ai_suggestions (workspace_id, created_at DESC, suggestion_id DESC);
