ALTER TABLE booking_requests
  ADD CONSTRAINT booking_follow_up_rollback_guard
  CHECK (follow_up_consent_status = 'not_given') NOT VALID;
ALTER TABLE booking_requests VALIDATE CONSTRAINT booking_follow_up_rollback_guard;
ALTER TABLE booking_requests DROP CONSTRAINT booking_follow_up_rollback_guard;

ALTER TABLE appointments
  ADD CONSTRAINT completed_appointment_rollback_guard
  CHECK (status <> 'completed') NOT VALID;
ALTER TABLE appointments VALIDATE CONSTRAINT completed_appointment_rollback_guard;
ALTER TABLE appointments DROP CONSTRAINT completed_appointment_rollback_guard;

ALTER TABLE booking_requests
  ADD CONSTRAINT booking_request_consent_rollback_guard
  CHECK (consent_version IN ('booking-request-v1', 'booking-request-v2')) NOT VALID;
ALTER TABLE booking_requests VALIDATE CONSTRAINT booking_request_consent_rollback_guard;
ALTER TABLE booking_requests DROP CONSTRAINT booking_request_consent_rollback_guard;

DROP INDEX booking_requests_follow_up_expiry_idx;

ALTER TABLE appointments
  DROP CONSTRAINT appointments_state_fields_check,
  DROP COLUMN completed_at,
  DROP CONSTRAINT appointments_status_check,
  ADD CONSTRAINT appointments_status_check CHECK (status IN ('confirmed', 'cancelled')),
  ADD CONSTRAINT appointments_check1
    CHECK ((status = 'confirmed' AND cancelled_at IS NULL) OR (status = 'cancelled' AND cancelled_at IS NOT NULL));

ALTER TABLE booking_requests
  DROP CONSTRAINT booking_requests_follow_up_requires_identity_check,
  DROP CONSTRAINT booking_requests_state_fields_check,
  DROP CONSTRAINT booking_requests_follow_up_consent_fields_check,
  DROP CONSTRAINT booking_requests_follow_up_consent_status_check,
  DROP CONSTRAINT booking_requests_consent_version_check,
  ADD CONSTRAINT booking_requests_consent_version_check
    CHECK (consent_version IN ('booking-request-v1', 'booking-request-v2')),
  ADD CONSTRAINT booking_requests_state_fields_check CHECK (
    (status = 'pending' AND service_id IS NOT NULL AND preferred_at IS NOT NULL AND preferred_offset_minutes IS NOT NULL
      AND client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL
      AND revoked_at IS NULL AND revocation_token_hash IS NOT NULL)
    OR (status = 'confirmed' AND service_id IS NOT NULL AND preferred_at IS NOT NULL AND preferred_offset_minutes IS NOT NULL
      AND ((client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL)
        OR (client_name IS NULL AND contact_method IS NULL AND contact_value IS NULL))
      AND revoked_at IS NULL)
    OR (status = 'revoked' AND service_id IS NULL AND preferred_at IS NULL AND preferred_offset_minutes IS NULL
      AND client_name IS NULL AND contact_method IS NULL AND contact_value IS NULL
      AND revoked_at IS NOT NULL AND revocation_token_hash IS NULL)
  ),
  DROP COLUMN follow_up_expires_at,
  DROP COLUMN follow_up_revoked_at,
  DROP COLUMN follow_up_consented_at,
  DROP COLUMN follow_up_consent_version,
  DROP COLUMN follow_up_consent_status;
