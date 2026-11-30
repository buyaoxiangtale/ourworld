ALTER TABLE conversations
 ADD COLUMN kind text NOT NULL DEFAULT 'direct',
 ADD COLUMN title text,
 ALTER COLUMN user_a DROP NOT NULL,
 ALTER COLUMN user_b DROP NOT NULL,
 ADD CONSTRAINT conversations_kind_members CHECK (
  (kind = 'direct' AND user_a IS NOT NULL AND user_b IS NOT NULL AND title IS NULL)
  OR (kind = 'group' AND user_a IS NULL AND user_b IS NULL AND city_id IS NULL
      AND title IS NOT NULL AND char_length(btrim(title)) BETWEEN 1 AND 80)
 );

CREATE TABLE conversation_members (
 conversation_id text NOT NULL REFERENCES conversations(id),
 user_id text NOT NULL REFERENCES users(id),
 joined_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz,
 PRIMARY KEY (conversation_id,user_id)
);
CREATE INDEX conversation_members_active_user ON conversation_members(user_id,conversation_id) WHERE left_at IS NULL;
