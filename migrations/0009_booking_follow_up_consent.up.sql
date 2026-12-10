ALTER TABLE booking_requests
  DROP CONSTRAINT booking_requests_consent_version_check,
  ADD CONSTRAINT booking_requests_consent_version_check
    CHECK (consent_version IN ('booking-request-v1', 'booking-request-v2', 'booking-request-v3'));

ALTER TABLE booking_requests
  ADD COLUMN follow_up_consent_status TEXT NOT NULL DEFAULT 'not_given',
  ADD COLUMN follow_up_consent_version TEXT,
  ADD COLUMN follow_up_consented_at TIMESTAMPTZ,
  ADD COLUMN follow_up_revoked_at TIMESTAMPTZ,
  ADD COLUMN follow_up_expires_at TIMESTAMPTZ;

ALTER TABLE booking_requests
  DROP CONSTRAINT booking_requests_state_fields_check,
  ADD CONSTRAINT booking_requests_follow_up_consent_status_check
    CHECK (follow_up_consent_status IN ('not_given', 'active', 'revoked', 'expired')),
  ADD CONSTRAINT booking_requests_follow_up_consent_fields_check CHECK (
    (follow_up_consent_status = 'not_given'
      AND follow_up_consent_version IS NULL AND follow_up_consented_at IS NULL
      AND follow_up_revoked_at IS NULL AND follow_up_expires_at IS NULL)
    OR (follow_up_consent_status = 'active'
      AND follow_up_consent_version = 'booking-follow-up-v1' AND follow_up_consented_at IS NOT NULL
      AND follow_up_revoked_at IS NULL)
    OR (follow_up_consent_status = 'revoked'
      AND follow_up_consent_version = 'booking-follow-up-v1' AND follow_up_consented_at IS NOT NULL
      AND follow_up_revoked_at IS NOT NULL AND follow_up_expires_at IS NULL)
    OR (follow_up_consent_status = 'expired'
      AND follow_up_consent_version = 'booking-follow-up-v1' AND follow_up_consented_at IS NOT NULL
      AND follow_up_revoked_at IS NULL AND follow_up_expires_at IS NOT NULL
      AND client_name IS NULL AND contact_method IS NULL AND contact_value IS NULL)
  ),
  ADD CONSTRAINT booking_requests_state_fields_check CHECK (
    (status = 'pending' AND service_id IS NOT NULL AND preferred_at IS NOT NULL
      AND preferred_offset_minutes IS NOT NULL AND client_name IS NOT NULL
      AND contact_method IS NOT NULL AND contact_value IS NOT NULL
      AND revoked_at IS NULL AND revocation_token_hash IS NOT NULL)
    OR (status = 'confirmed' AND service_id IS NOT NULL AND preferred_at IS NOT NULL
      AND preferred_offset_minutes IS NOT NULL AND revoked_at IS NULL
      AND ((client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL)
        OR (client_name IS NULL AND contact_method IS NULL AND contact_value IS NULL)))
    OR (status = 'revoked' AND service_id IS NULL AND preferred_at IS NULL
      AND preferred_offset_minutes IS NULL AND client_name IS NULL AND contact_method IS NULL
      AND contact_value IS NULL AND revoked_at IS NOT NULL AND revocation_token_hash IS NULL
      AND follow_up_consent_status IN ('not_given', 'revoked', 'expired'))
  ),
  ADD CONSTRAINT booking_requests_follow_up_requires_identity_check CHECK (
    follow_up_consent_status <> 'active'
    OR (client_name IS NOT NULL AND contact_method IS NOT NULL AND contact_value IS NOT NULL)
  );

ALTER TABLE appointments
  ADD COLUMN completed_at TIMESTAMPTZ,
  DROP CONSTRAINT appointments_status_check,
  DROP CONSTRAINT appointments_check1,
  ADD CONSTRAINT appointments_status_check
    CHECK (status IN ('confirmed', 'cancelled', 'completed')),
  ADD CONSTRAINT appointments_state_fields_check CHECK (
    (status = 'confirmed' AND cancelled_at IS NULL AND completed_at IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND completed_at IS NULL)
    OR (status = 'completed' AND cancelled_at IS NULL AND completed_at IS NOT NULL)
  );

CREATE INDEX booking_requests_follow_up_expiry_idx
  ON booking_requests (follow_up_expires_at)
  WHERE follow_up_consent_status = 'active' AND follow_up_expires_at IS NOT NULL;
