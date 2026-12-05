ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_type_check;

WITH latest AS (
 SELECT DISTINCT ON (user_id) user_id,kind,status,file_ids
 FROM verifications ORDER BY user_id,created_at DESC,id DESC
), identities AS (
 SELECT u.id,
  CASE
   WHEN u.id LIKE 'demo-%' OR u.id LIKE 'load-%' OR u.id LIKE 'city-local-%' THEN 'demo'
   WHEN u.provider_status<>'approved' THEN 'individual'
   WHEN v.status='approved' AND cardinality(v.file_ids)>0 AND v.kind='agency' THEN 'agency'
   WHEN v.status='approved' AND cardinality(v.file_ids)>0 AND v.kind='guide' THEN 'guide'
   ELSE 'individual'
  END AS account_type
 FROM users u LEFT JOIN latest v ON v.user_id=u.id
)
UPDATE users u
SET account_type=i.account_type,
 provider_status=CASE WHEN i.account_type='individual' AND u.provider_status='approved' THEN 'none' ELSE u.provider_status END
FROM identities i
WHERE u.id=i.id AND (u.account_type<>i.account_type OR i.account_type='individual' AND u.provider_status='approved');

ALTER TABLE users ADD CONSTRAINT users_account_type_check CHECK (account_type IN ('individual','guide','agency','demo'));
ALTER TABLE users ADD CONSTRAINT users_certified_identity_check CHECK (account_type='demo' OR (account_type IN ('guide','agency'))=(provider_status='approved'));
