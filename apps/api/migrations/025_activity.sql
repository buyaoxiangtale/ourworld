CREATE TABLE user_follows (
 follower_id text REFERENCES users(id) ON DELETE CASCADE,
 followed_id text REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY (follower_id, followed_id),
 CHECK (follower_id <> followed_id)
);

CREATE TABLE post_saves (
 post_id text REFERENCES posts(id) ON DELETE CASCADE,
 user_id text REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY (post_id, user_id)
);

CREATE TABLE user_activity (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 recipient_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 actor_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('like', 'save', 'follow', 'comment', 'mention')),
 post_id text REFERENCES posts(id) ON DELETE CASCADE,
 comment_id text REFERENCES comments(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 CHECK (recipient_id <> actor_id),
 CHECK ((kind = 'follow') = (post_id IS NULL)),
 CHECK (kind NOT IN ('comment', 'mention') OR comment_id IS NOT NULL)
);

CREATE INDEX user_activity_inbox_idx ON user_activity(recipient_id, id DESC);
CREATE INDEX user_activity_unread_idx ON user_activity(recipient_id, kind) WHERE read_at IS NULL;
CREATE INDEX user_activity_post_idx ON user_activity(post_id) WHERE post_id IS NOT NULL;
CREATE INDEX user_activity_comment_idx ON user_activity(comment_id) WHERE comment_id IS NOT NULL;
