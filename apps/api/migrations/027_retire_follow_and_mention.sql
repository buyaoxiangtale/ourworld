DROP TABLE user_follows;

DELETE FROM user_activity WHERE kind IN ('follow', 'mention');

ALTER TABLE user_activity
 DROP CONSTRAINT user_activity_kind_check,
 DROP CONSTRAINT user_activity_check1,
 DROP CONSTRAINT user_activity_check2,
 ALTER COLUMN post_id SET NOT NULL,
 ADD CONSTRAINT user_activity_kind_check CHECK (kind IN ('like', 'save', 'comment')),
 ADD CONSTRAINT user_activity_comment_target_check CHECK (kind <> 'comment' OR comment_id IS NOT NULL);
