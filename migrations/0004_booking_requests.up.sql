ALTER TABLE services ADD COLUMN public_service_id TEXT;

UPDATE services
SET public_service_id = 'ps-' || md5('luna-public-service:' || workspace_id || ':' || service_id::text)
WHERE public_service_id IS NULL;

ALTER TABLE services
  ALTER COLUMN public_service_id SET NOT NULL,
  ADD CONSTRAINT services_public_service_id_unique UNIQUE (public_service_id),
  ADD CONSTRAINT services_public_service_id_format CHECK (public_service_id ~ '^ps-[a-f0-9]{32}$'),
  ADD CONSTRAINT services_workspace_service_id_unique UNIQUE (workspace_id, service_id);

CREATE TABLE booking_requests (
  request_id TEXT PRIMARY KEY CHECK (request_id ~ '^br-[a-f0-9]{32}$'),
  workspace_id TEXT NOT NULL REFERENCES workspaces (workspace_id) ON DELETE CASCADE,
  service_id BIGINT,
  preferred_at TIMESTAMPTZ,
  preferred_offset_minutes SMALLINT,
  client_name TEXT CHECK (client_name IS NULL OR char_length(client_name) BETWEEN 1 AND 100),
  contact_method TEXT CHECK (contact_method IS NULL OR contact_method IN ('email', 'phone')),
  contact_value TEXT CHECK (contact_value IS NULL OR char_length(contact_value) BETWEEN 1 AND 254),
  consent_version TEXT NOT NULL CHECK (consent_version = 'booking-request-v1'),
  consented_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'revoked')),
  revocation_token_hash TEXT UNIQUE CHECK (revocation_token_hash IS NULL OR revocation_token_hash ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (workspace_id, service_id)
    REFERENCES services (workspace_id, service_id) ON DELETE RESTRICT,
  CHECK (preferred_offset_minutes IS NULL OR preferred_offset_minutes BETWEEN -1439 AND 1439),
  CHECK (
    (status = 'pending' AND service_id IS NOT NULL AND preferred_at IS NOT NULL AND preferred_offset_minutes IS NOT NULL
      AND client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL
      AND revoked_at IS NULL AND revocation_token_hash IS NOT NULL)
    OR
    (status = 'revoked' AND service_id IS NULL AND preferred_at IS NULL AND preferred_offset_minutes IS NULL
      AND client_name IS NULL AND contact_method IS NULL AND contact_value IS NULL
      AND revoked_at IS NOT NULL AND revocation_token_hash IS NULL)
  )
);

CREATE INDEX booking_requests_workspace_pending_idx
  ON booking_requests (workspace_id, created_at DESC) WHERE status = 'pending';
