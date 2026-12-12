-- The legacy publisher wrote stories before their media were cleared. Give
-- still-held stories a review of their own, even if they share a file.
INSERT INTO moderation_cases(owner_id,kind,target_id,category,priority,evidence)
SELECT p.user_id,'post',p.id,'other',2,jsonb_build_object(
 'legacy',true,'edit',true,'cityName',city.name,'uploadIds',p.upload_ids,
 'story',jsonb_build_object('cityId',p.city_id,'title',p.title,'body',p.body,
                            'images',p.images,'videoFileId',p.video_file_id))
FROM posts p JOIN places city ON city.id=p.city_id
WHERE p.deleted_at IS NULL AND cardinality(p.upload_ids)>0 AND EXISTS (
 SELECT 1 FROM moderation_cases media WHERE media.kind='media'
 AND media.target_id=ANY(p.upload_ids) AND media.status<>'approved'
)
ON CONFLICT DO NOTHING;
