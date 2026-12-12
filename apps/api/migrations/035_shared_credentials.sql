-- A separate purpose prevents legacy private review files (including IDs) from being published.
ALTER TABLE files DROP CONSTRAINT files_purpose_check;
ALTER TABLE files ADD CONSTRAINT files_purpose_check
 CHECK (purpose IN ('public','chat','verification','story-video','credential'));
ALTER TABLE users ADD COLUMN credential_photo_id text REFERENCES files(id) ON DELETE SET NULL;
