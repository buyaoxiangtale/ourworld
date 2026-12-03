ALTER TABLE users ADD COLUMN translations jsonb NOT NULL DEFAULT '{}',
                  ADD COLUMN translation_progress jsonb NOT NULL DEFAULT '{}',
                  ADD COLUMN translate_after timestamptz DEFAULT now();
ALTER TABLE posts ADD COLUMN translations jsonb NOT NULL DEFAULT '{}',
                  ADD COLUMN translation_progress jsonb NOT NULL DEFAULT '{}',
                  ADD COLUMN translate_after timestamptz DEFAULT now();

-- Import already authored pairs once, only for the provisioned two-line biographies.
-- Keep the previous rendition readable while the worker refreshes it from the single original.
WITH pairs AS (
  SELECT u.id, p.country = 'China' AND p.id <> 'city-hong-kong' AS mainland,
         regexp_replace(split_part(u.bio,E'\n',1), '^演示账号(，非真实用户)?。', '') AS zh,
         regexp_replace(split_part(u.bio,E'\n',2), '^(Demo account|Fictional demo local) in ', 'I live in ') AS en
  FROM users u JOIN places p ON u.city_ids = ARRAY[p.id] AND p.kind='city'
  WHERE u.id ~ '^city-local-[a-f0-9]{32}-[1-5]$' AND u.email=u.id AND u.active
    AND u.bio ~ E'^演示账号[^\n]+\n(Demo account|Fictional demo local) in [^\n]+$'
)
UPDATE users u SET bio=CASE WHEN pairs.mainland THEN pairs.zh ELSE pairs.en END,
  translations=jsonb_build_object('zh',pairs.zh,'en',pairs.en), translate_after=now()
FROM pairs WHERE pairs.id=u.id;

CREATE FUNCTION invalidate_content_translation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.translations := '{}'::jsonb;
  NEW.translation_progress := '{}'::jsonb;
  NEW.translate_after := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_bio_translation BEFORE UPDATE OF bio ON users
FOR EACH ROW WHEN (OLD.bio IS DISTINCT FROM NEW.bio) EXECUTE FUNCTION invalidate_content_translation();
CREATE TRIGGER invalidate_story_translation BEFORE UPDATE OF title,body ON posts
FOR EACH ROW WHEN ((OLD.title,OLD.body) IS DISTINCT FROM (NEW.title,NEW.body)) EXECUTE FUNCTION invalidate_content_translation();

CREATE INDEX due_bio_translation ON users(translate_after)
WHERE translate_after IS NOT NULL AND active AND bio <> '';
CREATE INDEX due_story_translation ON posts(translate_after)
WHERE translate_after IS NOT NULL AND NOT hidden AND deleted_at IS NULL;
