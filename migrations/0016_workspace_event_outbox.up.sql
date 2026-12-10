CREATE TABLE workspace_event_outbox (
  event_id TEXT PRIMARY KEY CHECK (event_id ~ '^evt-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'booking_request.created',
    'appointment.confirmed',
    'appointment.cancelled',
    'appointment.completed'
  )),
  aggregate_type TEXT NOT NULL CHECK (aggregate_type IN ('booking_request', 'appointment')),
  aggregate_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'dead')),
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  available_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lease_until TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IN ('handler_failed', 'unsupported_event')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (event_type = 'booking_request.created' AND aggregate_type = 'booking_request'
      AND aggregate_id ~ '^br-[a-f0-9]{32}$')
    OR (event_type IN ('appointment.confirmed', 'appointment.cancelled', 'appointment.completed')
      AND aggregate_type = 'appointment' AND aggregate_id ~ '^ap-[a-f0-9]{32}$')
  ),
  CHECK ((status = 'processing') = (lease_until IS NOT NULL)),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  UNIQUE (workspace_id, event_type, aggregate_type, aggregate_id)
);

CREATE INDEX workspace_event_outbox_claim_idx
  ON workspace_event_outbox (available_at, created_at, event_id)
  WHERE status IN ('pending', 'processing');

CREATE TABLE owner_attention_snapshots (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces (workspace_id) ON DELETE RESTRICT,
  booking_requests_count INTEGER NOT NULL CHECK (booking_requests_count >= 0),
  upcoming_appointments_count INTEGER NOT NULL CHECK (upcoming_appointments_count >= 0),
  ai_suggestions_count INTEGER NOT NULL CHECK (ai_suggestions_count >= 0),
  follow_up_contacts_count INTEGER NOT NULL CHECK (follow_up_contacts_count >= 0),
  generated_at TIMESTAMPTZ NOT NULL,
  appointment_window_ends_at TIMESTAMPTZ NOT NULL,
  CHECK (appointment_window_ends_at > generated_at)
);
