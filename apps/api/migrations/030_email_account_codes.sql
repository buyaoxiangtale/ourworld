ALTER TABLE users ADD COLUMN email_verified_at timestamptz;

CREATE TABLE account_email_codes (
 challenge_key text PRIMARY KEY,
 code_hash text NOT NULL,
 sent_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0,
 consumed boolean NOT NULL DEFAULT false
);
CREATE INDEX account_email_codes_expiry ON account_email_codes(expires_at);

DELETE FROM email_tokens WHERE consumed OR expires_at <= now();
