ALTER TABLE reports DROP CONSTRAINT reports_target_type_check,
 ADD CONSTRAINT reports_target_type_check CHECK(target_type IN ('user','post','message','review','trip','comment','package')),
 ADD COLUMN category text NOT NULL DEFAULT 'other';
ALTER TABLE comments ADD COLUMN hidden boolean NOT NULL DEFAULT false;
ALTER TABLE posts ADD COLUMN restricted_regions text[] NOT NULL DEFAULT '{}';

CREATE TABLE moderation_cases(
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 owner_id text NOT NULL REFERENCES users(id),
 kind text NOT NULL CHECK(kind IN ('post','comment','package','profile','layout','media','post_hide','comment_hide','package_hide','region')),
 target_id text NOT NULL,
 category text NOT NULL,
 priority smallint NOT NULL DEFAULT 2 CHECK(priority BETWEEN 0 AND 3),
 evidence jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','appealed','upheld','superseded')),
 reason text, appeal text, reviewer_id text REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX moderation_current ON moderation_cases(owner_id,kind,target_id) WHERE status<>'superseded';
CREATE INDEX moderation_queue ON moderation_cases(priority,created_at,id) WHERE status IN ('pending','appealed');
CREATE INDEX moderation_owner ON moderation_cases(owner_id,updated_at DESC);
CREATE UNIQUE INDEX moderation_file ON moderation_cases(target_id) WHERE kind='media';
ALTER TABLE reports ALTER COLUMN reporter_id DROP NOT NULL;
ALTER TABLE reports ADD CONSTRAINT public_notice_target CHECK(reporter_id IS NOT NULL OR target_type IN ('post','comment','package'));
-- Link uploaded originals by immutable ID, even when a deployment changes hostname.
CREATE FUNCTION story_upload_ids(images jsonb, video text) RETURNS text[]
 LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT array_remove(array_append(ARRAY(
   SELECT substring(url FROM '/api/v1/(?:media|uploads)/([a-fA-F0-9-]{36})(?:[?#].*)?$')
   FROM jsonb_array_elements_text(images) AS url
 ),video),NULL)
$$;
ALTER TABLE posts ADD COLUMN upload_ids text[] GENERATED ALWAYS AS (story_upload_ids(images,video_file_id)) STORED;
CREATE INDEX posts_upload_ids ON posts USING gin(upload_ids) WHERE cardinality(upload_ids)>0;
