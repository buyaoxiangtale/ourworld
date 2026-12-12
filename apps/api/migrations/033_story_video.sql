SET LOCAL lock_timeout = '5s';

ALTER TABLE files DROP CONSTRAINT files_purpose_check,
 ADD CONSTRAINT files_purpose_check CHECK (purpose IN ('public','chat','verification','story-video'));

ALTER TABLE posts ADD COLUMN video_file_id text REFERENCES files(id),
 ADD CONSTRAINT posts_one_media_kind CHECK (video_file_id IS NULL OR images = '[]'::jsonb);

CREATE INDEX posts_video_file_id_idx ON posts(video_file_id) WHERE video_file_id IS NOT NULL;
