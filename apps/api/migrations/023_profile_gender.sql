ALTER TABLE users ADD COLUMN IF NOT EXISTS gender text CHECK (gender IN ('male','female','other'));
