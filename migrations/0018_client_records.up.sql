CREATE TABLE client_records (
  client_id TEXT PRIMARY KEY CHECK (client_id ~ '^cl-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 64),
  source_detail TEXT CHECK (source_detail IS NULL OR length(source_detail) BETWEEN 1 AND 64),
  contact_label TEXT CHECK (contact_label IS NULL OR length(contact_label) BETWEEN 1 AND 40),
  contact_value TEXT CHECK (contact_value IS NULL OR length(contact_value) BETWEEN 1 AND 160),
  profile_url TEXT CHECK (profile_url IS NULL OR (
    length(profile_url) <= 2048 AND profile_url ~ '^https://[^[:space:]]+$'
  )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (workspace_id, client_id),
  CHECK ((contact_label IS NULL) = (contact_value IS NULL))
);

CREATE INDEX client_records_workspace_recent_idx
  ON client_records (workspace_id, created_at DESC, client_id DESC);
