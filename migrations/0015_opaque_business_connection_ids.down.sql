ALTER TABLE business_connections
  ADD CONSTRAINT business_connections_connection_id_check
  CHECK (connection_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$');
ALTER TABLE processed_updates
  ADD CONSTRAINT processed_updates_connection_id_check
  CHECK (connection_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$');

ALTER TABLE business_connections
  DROP CONSTRAINT business_connections_connection_id_opaque_check;
ALTER TABLE processed_updates
  DROP CONSTRAINT processed_updates_connection_id_opaque_check;
