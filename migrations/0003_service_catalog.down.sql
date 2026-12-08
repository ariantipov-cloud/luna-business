DROP TABLE services;

ALTER TABLE workspaces
  DROP CONSTRAINT workspaces_public_slug_format,
  DROP CONSTRAINT workspaces_public_slug_unique,
  DROP COLUMN public_slug;
