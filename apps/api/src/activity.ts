import {heldMedia,regionalVisibility} from './moderation.js';
import {ACTIVITY_CATEGORIES,type ActivityCounts,type ActivityItem,type ActivityKind,type Page} from '@yotrip/contracts';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {emit,query,transaction} from './db.js';
import {parse} from './security.js';

export const noBlock=(viewer:string,author:string)=>`NOT EXISTS (
 SELECT 1 FROM blocks b WHERE (b.user_id=${viewer} AND b.blocked_id=${author})
 OR (b.blocked_id=${viewer} AND b.user_id=${author})
)`;
const kinds={reactions:['like','save'],comments:['comment']} satisfies Record<keyof ActivityCounts,ActivityKind[]>;
const activityId=z.string().regex(/^[1-9][0-9]{0,17}$/);
const visibleActivity=()=>`FROM user_activity n
 JOIN users a ON a.id=n.actor_id AND a.active
 JOIN posts p ON p.id=n.post_id
 JOIN users u ON u.id=p.user_id AND u.active
 LEFT JOIN comments c ON c.id=n.comment_id
 WHERE n.recipient_id=$1 AND ${noBlock('$1','a.id')}
 AND NOT p.hidden AND NOT ${heldMedia} AND ${regionalVisibility()} AND p.deleted_at IS NULL AND ${noBlock('$1','u.id')}
 AND (n.comment_id IS NULL OR (NOT c.hidden AND c.deleted_at IS NULL))`;

export async function activityPage(recipient:string,category:unknown,before:unknown):Promise<Page<ActivityItem>>{
 const selected=parse(z.enum(ACTIVITY_CATEGORIES),category);
 const cursor=parse(activityId.optional(),before);
 const rows=await query(`SELECT n.*,a.name,a.avatar,p.title,p.images->>0 AS image,c.body,c.parent_comment_id
  ${visibleActivity()} AND n.kind=ANY($2::text[]) AND ($3::bigint IS NULL OR n.id<$3)
  ORDER BY n.id DESC LIMIT 31`,[recipient,kinds[selected],cursor??null]);
 const items=rows.slice(0,30).map(row=>({id:row.id,kind:row.kind,actor:{id:row.actor_id,name:row.name,avatar:row.avatar},
  createdAt:row.created_at.toISOString(),unread:!row.read_at,
  ...(row.post_id&&{post:{id:row.post_id,title:row.title,image:row.image||undefined}}),
  ...(row.comment_id&&{comment:{id:row.comment_id,body:row.body,...(row.parent_comment_id&&{parentId:row.parent_comment_id})}})}));
 return {items,nextCursor:rows.length>30?items.at(-1)!.id:null};
}

export async function activityCounts(recipient:string):Promise<ActivityCounts>{
 const rows=await query(`SELECT n.kind,count(*)::int AS total ${visibleActivity()}
  AND n.read_at IS NULL GROUP BY n.kind`,[recipient]);
 const counts=new Map(rows.map(row=>[row.kind,row.total]));
 const unread=(category:keyof ActivityCounts)=>kinds[category].reduce((total,kind)=>total+(counts.get(kind)??0),0);
 return {reactions:unread('reactions'),comments:unread('comments')};
}

export async function readActivity(recipient:string,input:unknown){
 const {ids}=parse(z.object({ids:z.array(activityId).min(1).max(100)}),input);
 await transaction(async c=>{
  const changed=await c.query(`UPDATE user_activity SET read_at=now()
   WHERE recipient_id=$1 AND id=ANY($2::bigint[]) AND read_at IS NULL`,[recipient,ids]);
  if(changed.rowCount)await emit(c,[recipient],'activity.changed',{});
 });
 return {ok:true};
}

type ActivityTarget={postId:string;commentId?:string};
export async function recordActivity(c:PoolClient,recipient:string,actor:string,kind:ActivityKind,target:ActivityTarget){
 if(recipient===actor)return;
 await c.query('INSERT INTO user_activity(recipient_id,actor_id,kind,post_id,comment_id) VALUES($1,$2,$3,$4,$5)',
  [recipient,actor,kind,target.postId,target.commentId??null]);
 await emit(c,[recipient],'activity.changed',{});
}

export async function retractActivity(c:PoolClient,recipient:string,actor:string,kind:ActivityKind,target:ActivityTarget){
 const removed=await c.query(`DELETE FROM user_activity WHERE recipient_id=$1 AND actor_id=$2 AND kind=$3
  AND post_id=$4 AND comment_id IS NOT DISTINCT FROM $5`,[recipient,actor,kind,target.postId,target.commentId??null]);
 if(removed.rowCount)await emit(c,[recipient],'activity.changed',{});
}

export async function removeTargetActivity(c:PoolClient,column:'post_id'|'comment_id',id:string){
 const {rows}=await c.query(`DELETE FROM user_activity WHERE ${column}=$1 RETURNING recipient_id`,[id]);
 if(rows.length)await emit(c,[...new Set(rows.map(row=>row.recipient_id))],'activity.changed',{});
}
