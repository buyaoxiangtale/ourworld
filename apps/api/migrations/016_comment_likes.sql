CREATE TABLE IF NOT EXISTS comment_likes (
 comment_id text NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY (comment_id, user_id)
);
