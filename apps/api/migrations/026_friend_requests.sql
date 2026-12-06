ALTER TABLE messages DROP CONSTRAINT messages_type_check;
ALTER TABLE messages ADD CONSTRAINT messages_type_check
 CHECK (type IN ('text', 'image', 'contact', 'place', 'package', 'trip', 'friend-request'));

CREATE TABLE friend_requests (
 conversation_id text PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
 message_id text NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
 accepted_at timestamptz
);
