CREATE TABLE marketing_brand_profiles (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  business_name TEXT NOT NULL DEFAULT '' CHECK (char_length(business_name) <= 120),
  business_summary TEXT NOT NULL DEFAULT '' CHECK (char_length(business_summary) <= 1000),
  default_audience TEXT NOT NULL DEFAULT '' CHECK (char_length(default_audience) <= 500),
  brand_voice TEXT NOT NULL DEFAULT '' CHECK (char_length(brand_voice) <= 300),
  constraints_text TEXT NOT NULL DEFAULT '' CHECK (char_length(constraints_text) <= 500),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE marketing_campaigns (
  campaign_id TEXT PRIMARY KEY CHECK (campaign_id ~ '^mc-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('mock', 'openai', 'xai')),
  brief JSONB NOT NULL CHECK (jsonb_typeof(brief) = 'object'),
  draft TEXT NOT NULL CHECK (char_length(btrim(draft)) BETWEEN 1 AND 20000),
  feedback_rating TEXT CHECK (feedback_rating IN ('helpful', 'needs_changes')),
  feedback_note TEXT CHECK (feedback_note IS NULL OR char_length(btrim(feedback_note)) BETWEEN 1 AND 500),
  feedback_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (feedback_rating IS NULL AND feedback_note IS NULL AND feedback_updated_at IS NULL)
    OR (feedback_rating IS NOT NULL AND feedback_updated_at IS NOT NULL)
  )
);

CREATE INDEX marketing_campaigns_workspace_created_idx
  ON marketing_campaigns (workspace_id, created_at DESC, campaign_id DESC);
