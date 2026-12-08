DROP TABLE booking_requests;

ALTER TABLE services
  DROP CONSTRAINT services_workspace_service_id_unique,
  DROP CONSTRAINT services_public_service_id_format,
  DROP CONSTRAINT services_public_service_id_unique,
  DROP COLUMN public_service_id;
