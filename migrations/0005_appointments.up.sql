ALTER TABLE booking_requests
  DROP CONSTRAINT booking_requests_status_check,
  DROP CONSTRAINT booking_requests_check,
  ADD CONSTRAINT booking_requests_status_check
    CHECK (status IN ('pending', 'revoked', 'confirmed')),
  ADD CONSTRAINT booking_requests_state_fields_check CHECK (
    (status = 'pending' AND service_id IS NOT NULL AND preferred_at IS NOT NULL AND preferred_offset_minutes IS NOT NULL
      AND client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL
      AND revoked_at IS NULL AND revocation_token_hash IS NOT NULL)
    OR
    (status = 'confirmed' AND service_id IS NOT NULL AND preferred_at IS NOT NULL AND preferred_offset_minutes IS NOT NULL
      AND client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL
      AND revoked_at IS NULL AND revocation_token_hash IS NULL)
    OR
    (status = 'revoked' AND service_id IS NULL AND preferred_at IS NULL AND preferred_offset_minutes IS NULL
      AND client_name IS NULL AND contact_method IS NULL AND contact_value IS NULL
      AND revoked_at IS NOT NULL AND revocation_token_hash IS NULL)
  ),
  ADD CONSTRAINT booking_requests_workspace_request_unique UNIQUE (workspace_id, request_id);

CREATE TABLE availability_windows (
  window_id TEXT PRIMARY KEY CHECK (window_id ~ '^av-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (ends_at > starts_at)
);

CREATE INDEX availability_windows_workspace_start_idx
  ON availability_windows (workspace_id, starts_at, ends_at);

CREATE TABLE appointments (
  appointment_id TEXT PRIMARY KEY CHECK (appointment_id ~ '^ap-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  service_id BIGINT NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  utc_offset_minutes SMALLINT NOT NULL CHECK (utc_offset_minutes BETWEEN -1439 AND 1439),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at TIMESTAMPTZ,
  FOREIGN KEY (workspace_id, request_id)
    REFERENCES booking_requests (workspace_id, request_id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, service_id)
    REFERENCES services (workspace_id, service_id) ON DELETE RESTRICT,
  CONSTRAINT appointments_one_per_request UNIQUE (workspace_id, request_id),
  CHECK (end_at > start_at),
  CHECK ((status = 'confirmed' AND cancelled_at IS NULL) OR (status = 'cancelled' AND cancelled_at IS NOT NULL))
);

CREATE INDEX appointments_workspace_start_idx
  ON appointments (workspace_id, start_at, end_at) WHERE status = 'confirmed';
