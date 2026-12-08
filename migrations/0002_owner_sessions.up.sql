CREATE TABLE owner_sessions (
  token_hash TEXT PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  telegram_user_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CHECK (expires_at > created_at),
  FOREIGN KEY (telegram_user_id, workspace_id)
    REFERENCES telegram_owner_bindings (telegram_user_id, workspace_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX owner_sessions_expires_at_idx ON owner_sessions (expires_at);
