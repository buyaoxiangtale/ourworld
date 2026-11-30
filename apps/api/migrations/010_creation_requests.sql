CREATE TABLE creation_requests (
 user_id text NOT NULL REFERENCES users(id),
 operation text NOT NULL CHECK (operation IN ('group','post','comment')),
 request_id text NOT NULL,
 payload_hash text NOT NULL,
 resource_id text NOT NULL,
 PRIMARY KEY(user_id,operation,request_id)
);
