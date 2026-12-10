CREATE TABLE ai_usage_global_months (
  period_start DATE PRIMARY KEY CHECK (EXTRACT(DAY FROM period_start) = 1),
  policy_hash TEXT NOT NULL CHECK (policy_hash ~ '^[a-f0-9]{64}$'),
  monthly_limit_micro_usd BIGINT NOT NULL CHECK (monthly_limit_micro_usd >= 0),
  spent_micro_usd BIGINT NOT NULL DEFAULT 0 CHECK (spent_micro_usd >= 0),
  reserved_micro_usd BIGINT NOT NULL DEFAULT 0 CHECK (reserved_micro_usd >= 0),
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0)
);

CREATE TABLE ai_usage_workspace_months (
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  period_start DATE NOT NULL CHECK (EXTRACT(DAY FROM period_start) = 1),
  policy_hash TEXT NOT NULL CHECK (policy_hash ~ '^[a-f0-9]{64}$'),
  monthly_limit_micro_usd BIGINT NOT NULL CHECK (monthly_limit_micro_usd >= 0),
  spent_micro_usd BIGINT NOT NULL DEFAULT 0 CHECK (spent_micro_usd >= 0),
  reserved_micro_usd BIGINT NOT NULL DEFAULT 0 CHECK (reserved_micro_usd >= 0),
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  PRIMARY KEY (workspace_id, period_start)
);

CREATE TABLE ai_usage_events (
  request_id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  period_start DATE NOT NULL CHECK (EXTRACT(DAY FROM period_start) = 1),
  idempotency_key_hash TEXT NOT NULL CHECK (idempotency_key_hash ~ '^[a-f0-9]{64}$'),
  feature TEXT NOT NULL CHECK (feature IN (
    'marketing_campaign', 'marketing_ideas', 'owner_assistant', 'owner_availability',
    'owner_ledger_entry', 'customer_message_draft', 'business_chat_extraction'
  )),
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'xai')),
  model TEXT NOT NULL CHECK (length(model) BETWEEN 1 AND 100),
  estimated_input_tokens INTEGER NOT NULL CHECK (estimated_input_tokens >= 0),
  max_output_tokens INTEGER NOT NULL CHECK (max_output_tokens > 0),
  reserved_micro_usd BIGINT NOT NULL CHECK (reserved_micro_usd > 0),
  actual_micro_usd BIGINT CHECK (actual_micro_usd >= 0),
  input_tokens INTEGER CHECK (input_tokens >= 0),
  output_tokens INTEGER CHECK (output_tokens >= 0),
  status TEXT NOT NULL CHECK (status IN ('reserved', 'completed', 'uncertain')),
  created_at TIMESTAMPTZ NOT NULL,
  finalized_at TIMESTAMPTZ,
  UNIQUE (workspace_id, idempotency_key_hash),
  CHECK (
    (status = 'reserved' AND actual_micro_usd IS NULL AND input_tokens IS NULL
      AND output_tokens IS NULL AND finalized_at IS NULL)
    OR (status = 'completed' AND actual_micro_usd IS NOT NULL AND input_tokens IS NOT NULL
      AND output_tokens IS NOT NULL AND finalized_at IS NOT NULL)
    OR (status = 'uncertain' AND actual_micro_usd IS NULL AND input_tokens IS NULL
      AND output_tokens IS NULL AND finalized_at IS NOT NULL)
  )
);

CREATE INDEX ai_usage_events_workspace_period_idx
  ON ai_usage_events (workspace_id, period_start, created_at DESC);

CREATE INDEX ai_usage_events_provider_model_idx
  ON ai_usage_events (period_start, provider, model);
