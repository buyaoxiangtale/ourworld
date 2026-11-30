ALTER TABLE creation_requests DROP CONSTRAINT creation_requests_operation_check;
ALTER TABLE creation_requests ADD CONSTRAINT creation_requests_operation_check
 CHECK (operation IN ('group','post','comment','trip','report'));

CREATE INDEX reports_created_idx ON reports(created_at DESC,id DESC);
CREATE INDEX reports_status_created_idx ON reports(status,created_at DESC,id DESC);
CREATE INDEX verifications_status_created_idx ON verifications(status,created_at DESC,id DESC);
CREATE INDEX verifications_user_created_idx ON verifications(user_id,created_at DESC,id DESC);

WITH latest AS (
 SELECT DISTINCT ON (user_id) id,user_id,status
 FROM verifications ORDER BY user_id,created_at DESC,id DESC
), superseded AS (
 UPDATE verifications v SET status='rejected',reason='Superseded by a newer application',reviewed_at=now()
 FROM latest l WHERE v.user_id=l.user_id AND v.id<>l.id AND v.status='pending'
)
UPDATE users u SET provider_status=l.status
FROM latest l WHERE u.id=l.user_id AND u.provider_status<>'none' AND u.provider_status<>l.status;

CREATE UNIQUE INDEX verifications_one_pending_idx ON verifications(user_id) WHERE status='pending';
