import type {PoolClient} from 'pg';
import type {Row} from './db.js';
import {assert} from './security.js';

type Story={cityId:string;title:string;body:string;images:string[];videoFileId?:string|null};
type Risk={category:string;priority:number};

// A draft lives only in the review record. Every public read (including search,
// translations and profile statistics) continues to use the last published row.
export async function submitStory(c:PoolClient,owner:string,id:string,edit:boolean,input:Story,risk?:Risk){
 const story={...input,videoFileId:input.videoFileId??null};
 const {rows:[city]}=await c.query(`SELECT name,story_upload_ids($2::jsonb,$3) AS uploads
  FROM places WHERE id=$1 AND kind='city' FOR SHARE`,[story.cityId,JSON.stringify(story.images),story.videoFileId]);
 assert(city,400,'INVALID_CITY','Choose a city');
 let legacy=false;
 if(edit){
  const {rows:[prior]}=await c.query(`SELECT id,status,evidence ? 'legacy' AS legacy,evidence->'story'=$3::jsonb AS identical FROM moderation_cases
   WHERE owner_id=$1 AND kind='post' AND target_id=$2 AND status<>'superseded' FOR UPDATE`,[owner,id,JSON.stringify(story)]);
  if(prior?.identical&&['pending','appealed'].includes(prior.status))return {id,reviewId:prior.id,reviewStatus:prior.status};
  legacy=prior?.legacy&&prior.status!=='approved';
  if(prior)await c.query("UPDATE moderation_cases SET status='superseded',updated_at=now() WHERE id=$1",[prior.id]);
 }
 await lockAttachments(c,owner,city.uploads);
 const evidence={story,edit,...(legacy&&{legacy:true}),cityName:city.name,uploadIds:city.uploads};
 const {rows:[review]}=await c.query(`INSERT INTO moderation_cases(owner_id,kind,target_id,category,priority,evidence)
  VALUES($1,'post',$2,$3,$4,$5) RETURNING id,status`,[owner,id,risk?.category??'other',risk?.priority??2,JSON.stringify(evidence)]);
 return {id,reviewId:review.id,reviewStatus:review.status};
}

async function lockAttachments(c:PoolClient,owner:string,ids:string[]){
 if(!ids.length)return;
 const {rows}=await c.query(`SELECT status FROM moderation_cases WHERE owner_id=$1 AND kind='media'
   AND target_id=ANY($2::text[]) ORDER BY target_id FOR UPDATE`,[owner,ids]);
 assert(rows.every(row=>row.status==='approved'||row.status==='pending'),422,'REVIEW_REJECTED','Replace rejected media before submitting.');
}

// Called under the decision lock. Approve new attachments and publish exactly
// the reviewed revision in one transaction. Never undo an existing takedown.
export async function publishStory(c:PoolClient,row:Row,reviewer:string,reason:string){
 const {story,edit,uploadIds}=row.evidence;
 await lockAttachments(c,row.owner_id,uploadIds);
 if(uploadIds.length)await c.query(`UPDATE moderation_cases SET status='approved',reviewer_id=$3,reason=$4,updated_at=now()
  WHERE owner_id=$1 AND kind='media' AND target_id=ANY($2::text[]) AND status='pending'`,[row.owner_id,uploadIds,reviewer,reason]);
 const values=[row.target_id,row.owner_id,story.cityId,story.title,story.body,JSON.stringify(story.images),story.videoFileId];
 const result=await c.query(edit?
  `UPDATE posts SET city_id=$3,title=$4,body=$5,images=$6,video_file_id=$7,edited_at=now()
   WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL AND NOT hidden`:
  `INSERT INTO posts(id,user_id,city_id,title,body,images,video_file_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,values);
 assert(result.rowCount,409,'STALE_REVIEW','Story is no longer available');
}
