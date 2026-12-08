CREATE TABLE workspaces (
  workspace_id TEXT PRIMARY KEY CHECK (workspace_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE telegram_owner_bindings (
  telegram_user_id TEXT PRIMARY KEY CHECK (telegram_user_id ~ '^[1-9][0-9]{0,15}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (telegram_user_id, workspace_id)
);

CREATE TABLE business_connections (
  connection_id TEXT PRIMARY KEY CHECK (connection_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  telegram_user_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (telegram_user_id, workspace_id)
    REFERENCES telegram_owner_bindings (telegram_user_id, workspace_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE processed_updates (
  update_id BIGINT PRIMARY KEY CHECK (update_id >= 0),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'business_connection',
    'business_message',
    'edited_business_message',
    'deleted_business_messages'
  )),
  connection_id TEXT NOT NULL CHECK (connection_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  processed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
