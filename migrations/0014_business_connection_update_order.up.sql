ALTER TABLE business_connections
  ADD COLUMN last_update_id BIGINT
    CHECK (last_update_id IS NULL OR last_update_id >= 0);
