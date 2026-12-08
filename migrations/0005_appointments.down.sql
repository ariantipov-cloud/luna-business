DROP TABLE appointments;
DROP TABLE availability_windows;

DELETE FROM booking_requests WHERE status = 'confirmed';

ALTER TABLE booking_requests
  DROP CONSTRAINT booking_requests_workspace_request_unique,
  DROP CONSTRAINT booking_requests_state_fields_check,
  DROP CONSTRAINT booking_requests_status_check,
  ADD CONSTRAINT booking_requests_status_check CHECK (status IN ('pending', 'revoked')),
  ADD CONSTRAINT booking_requests_check CHECK (
    (status = 'pending' AND service_id IS NOT NULL AND preferred_at IS NOT NULL AND preferred_offset_minutes IS NOT NULL
      AND client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL
      AND revoked_at IS NULL AND revocation_token_hash IS NOT NULL)
    OR
    (status = 'revoked' AND service_id IS NULL AND preferred_at IS NULL AND preferred_offset_minutes IS NULL
      AND client_name IS NULL AND contact_method IS NULL AND contact_value IS NULL
      AND revoked_at IS NOT NULL AND revocation_token_hash IS NULL)
  );
