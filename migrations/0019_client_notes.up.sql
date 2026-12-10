CREATE TABLE client_notes (
  note_id TEXT PRIMARY KEY CHECK (note_id ~ '^cn-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  body TEXT NOT NULL CHECK (
    length(btrim(body)) BETWEEN 1 AND 3000 AND length(body) <= 3000 AND
    translate(body, E'\n\r\t', '') !~ '[[:cntrl:]]'
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (workspace_id, client_id)
    REFERENCES client_records (workspace_id, client_id) ON DELETE RESTRICT
);

CREATE INDEX client_notes_workspace_client_recent_idx
  ON client_notes (workspace_id, client_id, created_at DESC, note_id DESC);
