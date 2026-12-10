ALTER TABLE business_chat_ai_suggestions
  ADD COLUMN source_fingerprint TEXT
    CHECK (source_fingerprint IS NULL OR source_fingerprint ~ '^[a-f0-9]{64}$'),
  ADD COLUMN source_state TEXT NOT NULL DEFAULT 'current'
    CHECK (source_state IN ('current', 'stale')),
  ADD CONSTRAINT business_chat_ai_suggestions_stale_redaction_check
    CHECK (source_state = 'current' OR (
      source_fingerprint IS NULL
      AND client_label = 'Telegram client'
      AND status = 'unavailable'
      AND service_request IS NULL
      AND agreed_price IS NULL
      AND booking_status IS NULL
    ));
