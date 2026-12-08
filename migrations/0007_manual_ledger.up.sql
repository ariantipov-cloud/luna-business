CREATE TABLE ledger_entries (
  entry_id TEXT PRIMARY KEY CHECK (entry_id ~ '^le-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
  category TEXT NOT NULL CHECK (char_length(btrim(category)) BETWEEN 1 AND 80),
  description TEXT CHECK (description IS NULL OR char_length(btrim(description)) BETWEEN 1 AND 500),
  business_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ledger_entries_workspace_date_idx
  ON ledger_entries (workspace_id, business_date DESC, created_at DESC, entry_id);
