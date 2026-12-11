SET LOCAL lock_timeout = '5s';
LOCK TABLE email_tokens IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM email_tokens WHERE NOT consumed AND expires_at > now()) THEN
    RAISE EXCEPTION 'Email links are still valid. Retry the migration after they expire.';
  END IF;
END;
$$;

DROP TABLE email_tokens;
