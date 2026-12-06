ALTER TABLE comments
 ADD COLUMN parent_comment_id text REFERENCES comments(id) ON DELETE SET NULL;

CREATE INDEX comments_parent_comment_id
 ON comments(parent_comment_id) WHERE parent_comment_id IS NOT NULL;
