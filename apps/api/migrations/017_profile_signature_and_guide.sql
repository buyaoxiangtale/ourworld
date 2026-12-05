ALTER TABLE users ADD COLUMN IF NOT EXISTS signature text NOT NULL DEFAULT '';
ALTER TABLE verifications ADD COLUMN IF NOT EXISTS guide_documents jsonb;
ALTER TABLE verifications DROP CONSTRAINT IF EXISTS verifications_kind_check;
ALTER TABLE verifications ADD CONSTRAINT verifications_kind_check CHECK(kind IN ('professional','experience','agency','guide'));
