CREATE TABLE conversation_list_preferences (
  conversation_id text NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('default', 'unread', 'removed')),
  removed_sequence integer,
  PRIMARY KEY (conversation_id, user_id),
  CHECK (CASE WHEN state = 'removed' THEN removed_sequence IS NOT NULL AND removed_sequence >= 0 ELSE removed_sequence IS NULL END)
);
