import {publishStory} from './story-review.js';
import {audit} from './audit.js';
import {createHash} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {query,transaction,type Row} from './db.js';
import {assert,parse,ApiError} from './security.js';

// Only a configured edge that overwrites the header can supply the reader's market.
const market=new AsyncLocalStorage<string>();
export function withMarket<T>(peer:string|undefined,header:unknown,run:()=>T){
 const trusted=!!peer&&peer===process.env.MODERATION_PROXY_IP;
 return market.run(trusted&&typeof header==='string'&&/^[A-Z]{2}$/.test(header)?header:'',run);
}
export function regionalVisibility(){
 const region=market.getStore();
 // Only the validated two-letter value can appear in this internal SQL fragment.
 return region?`NOT ('${region}'=ANY(p.restricted_regions))`:'cardinality(p.restricted_regions)=0';
}

export const heldMedia=`(EXISTS(SELECT 1 FROM moderation_cases media
 WHERE media.kind='media' AND media.status<>'approved' AND media.target_id=ANY(p.upload_ids))
 OR EXISTS(SELECT 1 FROM moderation_cases legacy WHERE legacy.kind='post' AND legacy.owner_id=p.user_id
  AND legacy.target_id=p.id AND legacy.status NOT IN ('approved','superseded') AND legacy.evidence ? 'legacy'))`;

export const categories=z.enum(['child_safety','threat','privacy','fraud','harassment','sexual','copyright','spam','other']);
type Kind='comment'|'profile'|'package'|'layout';
const patterns:[string,number,RegExp][]=[
 ['child_safety',0,/(?:未成年|儿童|兒童|minor|child|menor|mineur|minderjährig).{0,25}(?:裸照|裸聊|nudes?|desnud|nu[e]?s?\b|nackt)/iu],
 ['threat',0,/杀了你|殺了你|弄死你|i(?:'ll| will) kill you|te voy a matar|je vais te tuer|ich (?:werde dich töten|bringe dich um)/iu],
 ['privacy',1,/(?:发我|發我|发送|傳送|send me|envíame|envoie.moi|schick mir).{0,26}(?:护照|護照|验证码|驗證碼|passport|verification code|pasaporte|passeport|reisepass)/iu],
 ['fraud',1,/(?:先转账|先轉帳|私下转账|私下轉帳|预付定金|預付訂金|wire (?:the )?(?:money|deposit)|deposit via crypto|paga por adelantado|virement anticipé|vorkasse per).{0,45}/iu],
 ['harassment',1,/去死吧|去自杀|去自殺|go kill yourself|suicídate|va te suicider|bring dich um/iu],
 ['sexual',1,/有偿裸聊|有償裸聊|付费裸聊|付費裸聊|paid nude chat|chat sexual de pago|sexe payant|bezahlter sexchat/iu],
 ['spam',2,/(?:https?:\/\/\S+\s+){2}https?:\/\/\S+/iu],
];
export function screenText(text:string){
 const normalized=text.normalize('NFKC').replace(/\p{Cf}/gu,'').replace(/\s+/g,' ');
 for(const [category,priority,pattern] of patterns)if(pattern.test(normalized))return {category,priority};
}

class Hold extends Error{
 constructor(readonly owner:string,readonly kind:Kind,readonly key:string,readonly sample:string,
             readonly risk:{category:string;priority:number}){super('Review required');}
}
// Roll back publication and idempotency claims before recording the review.
// An approval authorizes only an identical resubmission from the same account.
export async function moderated<T>(fn:(c:PoolClient)=>Promise<T>){
 try{return await transaction(fn);}
 catch(e){
  if(!(e instanceof Hold))throw e;
  await query(`INSERT INTO moderation_cases(owner_id,kind,target_id,category,priority,evidence)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
   [e.owner,e.kind,e.key,e.risk.category,e.risk.priority,JSON.stringify({text:e.sample})]);
  throw new ApiError(422,'REVIEW_PENDING','Held for review. Check Safety in Settings before resubmitting.');
 }
}
export async function checkText(c:PoolClient,owner:string,kind:Kind,fields:string[],scope=''){
 const sample=fields.join('\n');
 const risk=screenText(sample);
 if(!risk)return;
 const key=createHash('sha256').update(JSON.stringify([scope,fields])).digest('hex');
 const {rows:[review]}=await c.query(`SELECT status FROM moderation_cases
  WHERE owner_id=$1 AND kind=$2 AND target_id=$3 AND status<>'superseded'`,[owner,kind,key]);
 if(review?.status==='approved')return;
 if(review&&['rejected','upheld'].includes(review.status))throw new ApiError(422,'REVIEW_REJECTED','Content rejected. Check Safety in Settings.');
 throw new Hold(owner,kind,key,sample,risk);
}

export async function restriction(c:PoolClient,actor:Row,kind:'post_hide'|'comment_hide'|'package_hide'|'region',target:string,owner:string,reason:string,active:boolean){
 await c.query(`UPDATE moderation_cases SET status='superseded',updated_at=now()
  WHERE kind=$1 AND target_id=$2 AND status<>'superseded'`,[kind,target]);
 if(active)await c.query(`INSERT INTO moderation_cases(kind,target_id,owner_id,category,status,reason,reviewer_id)
  VALUES($1,$2,$3,'policy','rejected',$4,$5)`,[kind,target,owner,reason,actor.id]);
}

// Files attached to a submission are reviewed in context, not a second time
// in the standalone uploads queue. Scope by owner even for shared filenames.
const standaloneCase=`(mc.kind<>'media' OR mc.status NOT IN ('pending','approved') OR NOT EXISTS (
 SELECT 1 FROM moderation_cases submission WHERE submission.owner_id=mc.owner_id
 AND submission.kind='post' AND submission.status<>'superseded'
 AND submission.evidence->'uploadIds' ? mc.target_id))`;

export async function safetyHistory(actor:Row){
 const items=await query(`SELECT id,kind,category,status,reason,updated_at AS "updatedAt",
  CASE WHEN kind IN ('post_hide','comment_hide','package_hide','region','media') THEN target_id END AS "targetId",
  left(coalesce(evidence->'story'->>'title',evidence->>'text'),100) AS sample,
  evidence ? 'story' AS "storySubmission" FROM moderation_cases mc
  WHERE owner_id=$1 AND status<>'superseded' AND ${standaloneCase}
  ORDER BY updated_at DESC,id LIMIT 100`,[actor.id]);
 const reports=await query(`SELECT id,target_type AS kind,target_id AS "targetId",category,status,decision,created_at AS "updatedAt"
  FROM reports WHERE reporter_id=$1 ORDER BY created_at DESC LIMIT 100`,[actor.id]);
 return {items,reports};
}
const explanation=z.string().trim().min(1).max(2000);
export async function appeal(actor:Row,id:string,input:unknown){
 const {reason}=parse(z.object({reason:explanation}).strict(),input);
 return transaction(async c=>{
  const result=await c.query(`UPDATE moderation_cases SET appeal=$3,status='appealed',updated_at=now()
   WHERE id=$1 AND owner_id=$2 AND status='rejected'`,[id,actor.id,reason]);
  assert(result.rowCount,409,'NOT_APPEALABLE','Decision unavailable for appeal');
  await audit(c,actor,'safety.appeal',id,'Appeal submitted');
  return {ok:true};
 });
}

export async function reviewQueue(actor:Row,cursor?:unknown){
 // Keep the database timestamp at microsecond resolution to avoid skipped records.
 const position=cursor===undefined?null:parse(
  z.tuple([z.enum(['0','1','2','3']),z.string().datetime({precision:6}),z.string().uuid()]),
  typeof cursor==='string'&&cursor.length<100?cursor.split('|'):null
 );
 const rows=await query(`SELECT id,kind,target_id AS "targetId",owner_id AS "ownerId",category,priority,evidence,status,reason,appeal,
   to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
   FROM moderation_cases mc WHERE status IN ('pending','appealed') AND ${standaloneCase} AND owner_id<>$1 AND reviewer_id IS DISTINCT FROM $1
   AND ($2::smallint IS NULL OR (priority,created_at,id)>($2::smallint,$3::timestamptz,$4::text))
   ORDER BY priority,created_at,id LIMIT 51`,[actor.id,...(position??[null,null,null])]);
 const items=rows.slice(0,50),last=items.at(-1);
 return {items,nextCursor:rows.length>50&&last?[last.priority,last.createdAt,last.id].join('|'):null};
}
export async function decide(actor:Row,id:string,input:unknown){
 const b=parse(z.object({status:z.enum(['pending','appealed']),approve:z.boolean(),reason:explanation}).strict(),input);
 return transaction(async c=>{
  const {rows:[initial]}=await c.query('SELECT kind,target_id,evidence FROM moderation_cases WHERE id=$1',[id]);
  assert(initial,404,'NOT_FOUND','Case not found');
  // Lock the content before its decision, in the same order as hide/restore.
  const table=initial.kind==='comment_hide'?'comments':['post_hide','region'].includes(initial.kind)?'posts':null;
  if(initial.kind==='post'&&initial.evidence.story&&initial.evidence.edit)
   await c.query('SELECT id FROM posts WHERE id=$1 FOR UPDATE',[initial.target_id]);
  if(table)await c.query(`SELECT id FROM ${table} WHERE id=$1 FOR UPDATE`,[initial.target_id]);
  const {rows:[row]}=await c.query('SELECT * FROM moderation_cases WHERE id=$1 FOR UPDATE',[id]);
  assert(row&&row.status===b.status,409,'STALE_REVIEW','Decision has changed');
  assert(actor.id!==row.owner_id&&actor.id!==row.reviewer_id,403,'INDEPENDENT_REVIEW','A different moderator must decide this case');
  if(row.kind==='media'){
   const available=await c.query(`SELECT 1 FROM moderation_cases mc WHERE id=$1 AND ${standaloneCase}`,[id]);
   assert(available.rowCount,409,'STALE_REVIEW','Review this file with its story');
  }
  if(b.approve&&row.kind==='post'&&row.evidence.story)await publishStory(c,row,actor.id,b.reason);
  if(b.approve&&table){
   const field=row.kind==='region'?"restricted_regions='{}'":'hidden=false';
   await c.query(`UPDATE ${table} SET ${field} WHERE id=$1 AND deleted_at IS NULL`,[row.target_id]);
  }
  const next=b.approve?'approved':b.status==='pending'?'rejected':'upheld';
  await c.query('UPDATE moderation_cases SET status=$2,reason=$3,reviewer_id=$4,updated_at=now() WHERE id=$1',[id,next,b.reason,actor.id]);
  await audit(c,actor,'safety.'+next,id,b.reason);
  return {ok:true};
 });
}
export async function restrictRegions(actor:Row,id:string,input:unknown){
 const b=parse(z.object({regions:z.array(z.string().regex(/^[A-Z]{2}$/)).max(100),reason:explanation}).strict(),input);
 const regions=[...new Set(b.regions)].sort();
 return transaction(async c=>{
  const {rows:[post]}=await c.query('UPDATE posts SET restricted_regions=$2 WHERE id=$1 AND deleted_at IS NULL RETURNING user_id',[id,regions]);
  assert(post,404,'NOT_FOUND','Post not found');
  await restriction(c,actor,'region',id,post.user_id,b.reason,regions.length>0);
  await audit(c,actor,'post.regions',id,JSON.stringify({regions,reason:b.reason}));
  return {ok:true};
 });
}
