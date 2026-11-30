CREATE INDEX IF NOT EXISTS comments_visible_post_created
 ON comments(post_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;
