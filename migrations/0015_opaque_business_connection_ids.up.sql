ALTER TABLE business_connections
  DROP CONSTRAINT business_connections_connection_id_check;
ALTER TABLE processed_updates
  DROP CONSTRAINT processed_updates_connection_id_check;

ALTER TABLE business_connections
  ADD CONSTRAINT business_connections_connection_id_opaque_check
  CHECK (char_length(connection_id) BETWEEN 1 AND 256 AND connection_id !~ '[[:cntrl:]]');
ALTER TABLE processed_updates
  ADD CONSTRAINT processed_updates_connection_id_opaque_check
  CHECK (char_length(connection_id) BETWEEN 1 AND 256 AND connection_id !~ '[[:cntrl:]]');
