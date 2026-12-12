import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {audit} from './audit.js';
import {verificationShapes} from './credentials.js';
import {emit,one,query,transaction,type Row} from './db.js';
import {restriction} from './moderation.js';
import {readTimeCursor,text,url} from './request-fields.js';
import {ApiError,assert,parse} from './security.js';
import * as shapes from './shapes.js';

const moderationPageSize=200;
function moderationPage(rows:Row[]){
 const page=rows.slice(0,moderationPageSize);
 const last=page.at(-1);
 return {page,nextCursor:last&&rows.length>moderationPageSize?Buffer.from(JSON.stringify([last.cursor_time,last.id])).toString('base64url'):null};
}
const reportActions=z.enum(['resolve','dismiss','hide','suspend']);
const canSuspendReportTarget=(type:string)=>['user','post','message','comment','package'].includes(type);

export async function adminList(kind:string,q:Record<string,any>={}):Promise<any>{
 if(kind==='overview'){const r=await one("SELECT (SELECT count(*)::int FROM users) AS users,(SELECT count(*)::int FROM users WHERE account_type IN ('guide','agency')) AS providers,(SELECT count(*)::int FROM verifications WHERE status='pending') AS pendingVerifications,(SELECT count(*)::int FROM reports WHERE status='open') AS openReports,(SELECT count(*)::int FROM messages) AS messages,(SELECT count(*)::int FROM posts WHERE hidden=false AND deleted_at IS NULL) AS posts");return r;}
 if(kind==='users')return {items:(await query('SELECT * FROM users ORDER BY created_at DESC LIMIT 300')).map(r=>({...shapes.user(r,true),active:r.active}))};
 if(kind==='verifications'){
  const type=parse(z.enum(['professional','experience','agency','guide']).optional(),q.kind);
  const status=parse(z.enum(['pending','approved','rejected']).optional(),q.status);
  const [time,id]=readTimeCursor(q.cursor,'verification');
  const rows=await query(`SELECT v.*,u.email,u.name AS user_name,
   to_char(v.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
   FROM verifications v JOIN users u ON u.id=v.user_id
   WHERE ($1::text IS NULL OR v.kind=$1) AND ($2::text IS NULL OR v.status=$2)
     AND ($3::timestamptz IS NULL OR (v.created_at,v.id)<($3::timestamptz,$4::text))
   ORDER BY v.created_at DESC,v.id DESC LIMIT $5`,[type??null,status??null,time,id,moderationPageSize+1]);
  const {page,nextCursor}=moderationPage(rows);
  const items=(await verificationShapes(page)).map((item,index)=>({...item,email:page[index].email,userName:page[index].user_name}));
  return {items,nextCursor};
 }
 if(kind==='places')return {items:(await query('SELECT * FROM places ORDER BY kind,id LIMIT 500')).map(shapes.place)};
 if(kind==='posts'){const rows=await query('SELECT p.*,row_to_json(u) AS author FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 200');return {items:rows.map(r=>({id:r.id,userId:r.user_id,cityId:r.city_id,title:r.title,body:r.body,images:r.images,regions:r.restricted_regions,hidden:r.hidden||!!r.deleted_at,deletedAt:r.deleted_at?.toISOString()??null,author:shapes.user(r.author),createdAt:r.created_at.toISOString()}))};}
 if(kind==='reports'){
  const status=parse(z.enum(['open','resolved','dismissed']).optional(),q.status);
  const [time,id]=readTimeCursor(q.cursor,'report');
  const rows=await query(`SELECT r.id,r.reporter_id AS "reporterId",r.target_type AS "targetType",r.target_id AS "targetId",
   r.category,r.reason,r.evidence,r.status,r.resolution,r.decision,r.created_at AS "createdAt",COALESCE(m.type='image',false) AS "hasMedia",
   to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
   FROM reports r LEFT JOIN messages m ON r.target_type='message' AND r.target_id=m.id
   WHERE ($1::text IS NULL OR r.status=$1) AND ($2::timestamptz IS NULL OR (r.created_at,r.id)<($2::timestamptz,$3::text))
   AND (NOT $5::boolean OR r.category IN ('child_safety','threat','privacy'))
   ORDER BY r.created_at DESC,r.id DESC LIMIT $4`,[status??null,time,id,moderationPageSize+1,q.urgent==='1']);
  const {page,nextCursor}=moderationPage(rows);
  const items=page.map(({cursor_time,evidence,...row})=>{
   const message=evidence?.message;
   if(message?.type==='image')evidence={...evidence,message:{...message,body:'',data:{fileId:message.data?.fileId}}};
   return {...row,evidence};
  });
  return {items,nextCursor};
 }
 if(kind==='audit')return {items:await query('SELECT id,actor_id AS "actorId",action,target_id AS "targetId",reason,created_at AS "createdAt" FROM audit ORDER BY created_at DESC LIMIT 300')};
 throw new ApiError(404,'NOT_FOUND','Management resource not found');
}

export async function savePlace(actor:Row,input:unknown,id?:string):Promise<any>{
 const localized=z.object({zh:text(200),en:text(200)}).strict();
 const schema=z.object({id:text(100).optional(),kind:z.enum(['country','city','attraction']),parentId:text(100).nullable().optional(),country:text(200).optional(),name:localized,lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180),description:z.object({zh:z.string().max(10000),en:z.string().max(10000)}).strict(),image:url.or(z.string().regex(/^\/api\/v1\/(?:seed|media|uploads)\//)).default(''),aliases:z.array(text(150)).max(40).default([])}).strict();
 return transaction(async c=>{
  const existing=id?(await c.query('SELECT * FROM places WHERE id=$1 FOR UPDATE',[id])).rows[0]:undefined;
  if(id)assert(existing,404,'NOT_FOUND','Place not found');
  const b=existing?parse(schema,{...shapes.place(existing),...parse(schema.partial().strict(),input)}):parse(schema,input);
  const placeId=id||b.id||randomUUID();assert(!id||!b.id||b.id===id,400,'INVALID_ID','A place identifier cannot be changed');
  if(existing)assert(existing.kind===b.kind,409,'PLACE_KIND_IMMUTABLE','Create a new place rather than changing the kind of a referenced place');
  assert(b.parentId!==placeId,400,'INVALID_PARENT','A place cannot be its own parent');
  let country:string;
  if(b.kind==='country'){assert(!b.parentId,400,'INVALID_PARENT','A country cannot have a parent');country=b.name.en;}
  else {assert(b.parentId,400,'INVALID_PARENT','A city or attraction needs a parent');const parent=(await c.query('SELECT * FROM places WHERE id=$1',[b.parentId])).rows[0];assert(parent&&parent.kind===(b.kind==='city'?'country':'city'),400,'INVALID_PARENT',b.kind==='city'?'A city must belong to a country':'An attraction must belong to a city');country=parent.country;}
  const values=[placeId,b.kind,b.parentId||null,country,JSON.stringify(b.name),b.lat,b.lng,JSON.stringify(b.description),b.image,[...new Set(b.aliases)]];
  const row=existing?(await c.query('UPDATE places SET kind=$2,parent_id=$3,country=$4,name=$5,lat=$6,lng=$7,description=$8,image=$9,aliases=$10 WHERE id=$1 RETURNING *',values)).rows[0]:(await c.query('INSERT INTO places(id,kind,parent_id,country,name,lat,lng,description,image,aliases) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',values)).rows[0];
  if(existing&&existing.country!==country)await c.query('WITH RECURSIVE descendants AS (SELECT id FROM places WHERE parent_id=$1 UNION ALL SELECT p.id FROM places p JOIN descendants d ON p.parent_id=d.id) UPDATE places SET country=$2 WHERE id IN(SELECT id FROM descendants)',[placeId,country]);
  await audit(c,actor,existing?'place.update':'place.create',placeId,`${b.kind}: ${b.name.en}`);return shapes.place(row);
 });
}

export async function decideVerification(actor:Row,id:string,input:unknown):Promise<any>{
 const b=parse(z.object({status:z.enum(['approved','rejected']),reason:z.string().max(2000).default('')}),input);
 await transaction(async c=>{
  const {rows:[application]}=await c.query('SELECT user_id,kind,file_ids FROM verifications WHERE id=$1',[id]);
  assert(application,404,'NOT_FOUND','Application not found');
  // Serialize decisions and submissions for this account.
  const {rows:[account]}=await c.query('SELECT account_type,active FROM users WHERE id=$1 FOR UPDATE',[application.user_id]);
  assert(account.active||b.status==='rejected',409,'ACCOUNT_UNAVAILABLE','The account is unavailable for approval');
  assert(account.account_type!=='demo'||b.status==='rejected',403,'DEMO_CERTIFICATION_DISABLED','Demo accounts cannot receive certification');
  const result=await c.query("UPDATE verifications SET status=$2,reason=$3,reviewed_at=now() WHERE id=$1 AND status='pending'",[id,b.status,b.reason]);
  assert(result.rowCount,409,'NOT_PENDING','Application is no longer pending');
  if(b.status==='approved'&&(application.kind==='agency'||application.kind==='guide')&&application.file_ids.length){
   const identity=application.kind==='agency'?'agency':'guide';
   await c.query("UPDATE users SET account_type=$2,provider_status='approved' WHERE id=$1",[application.user_id,identity]);
  }else{
   const status=b.status==='rejected'?'rejected':'none';
   await c.query("UPDATE users SET provider_status=$2 WHERE id=$1 AND account_type='individual'",[application.user_id,status]);
  }
  await audit(c,actor,`verification.${b.status}`,id,b.reason);
 });
 return {ok:true};
}

async function changeUserStatus(c:PoolClient,actor:Row,id:string,action:'suspend'|'restore',reason:string){
 assert(id!==actor.id,400,'INVALID_ACTION','Cannot moderate your own administrator account');
 const result=await c.query("UPDATE users SET active=$2 WHERE id=$1 AND email<>('retired:' || id) RETURNING id",[id,action==='restore']);
 assert(result.rowCount,404,'NOT_FOUND','User not found');
 if(action==='suspend'){
  await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1',[id]);
  await emit(c,[id],'session.revoked',{all:true});
 }
 await audit(c,actor,`user.${action}`,id,reason);
}

export async function adminUser(actor:Row,id:string,input:unknown):Promise<{ok:true}>{
 const b=parse(z.object({action:z.enum(['suspend','restore']),reason:text(2000)}),input);
 await transaction(c=>changeUserStatus(c,actor,id,b.action,b.reason));
 return {ok:true};
}

async function changePostVisibility(c:PoolClient,actor:Row,id:string,action:'hide'|'restore',reason:string){
 const result=await c.query('UPDATE posts SET hidden=$2 WHERE id=$1 AND deleted_at IS NULL RETURNING id,user_id',[id,action==='hide']);
 assert(result.rowCount,404,'NOT_FOUND','Post not found');
 await restriction(c,actor,'post_hide',id,result.rows[0].user_id,reason,action==='hide');
 await audit(c,actor,`post.${action}`,id,reason);
 const {rows}=await c.query('SELECT DISTINCT recipient_id FROM user_activity WHERE post_id=$1',[id]);
 if(rows.length)await emit(c,rows.map(row=>row.recipient_id),'activity.changed',{});
}

export async function adminPost(actor:Row,id:string,input:unknown):Promise<{ok:true}>{
 const b=parse(z.object({action:z.enum(['hide','restore']),reason:text(2000)}),input);
 await transaction(c=>changePostVisibility(c,actor,id,b.action,b.reason));
 return {ok:true};
}

export async function resolveReport(actor:Row,id:string,input:unknown):Promise<{ok:true}>{
 const b=parse(z.object({action:reportActions,reason:text(2000)}).strict(),input);
 await transaction(async c=>{
  const {rows:[report]}=await c.query('SELECT target_type,target_id,decision,resolution FROM reports WHERE id=$1 FOR UPDATE',[id]);
  assert(report,404,'NOT_FOUND','Report not found');
  const resolution=`${b.action}: ${b.reason}`;
  if(report.decision){
   assert(report.decision===b.action&&report.resolution===resolution,409,'REPORT_ALREADY_RESOLVED','This report already has a decision');
   return;
  }
  if(b.action==='hide'&&report.target_type==='comment'){
   const {rows:[item]}=await c.query('UPDATE comments SET hidden=true WHERE id=$1 AND deleted_at IS NULL AND NOT hidden RETURNING user_id',[report.target_id]);
   if(item){
    await restriction(c,actor,'comment_hide',report.target_id,item.user_id,b.reason,true);
    await audit(c,actor,'comment.hide',report.target_id,b.reason);
   }
  }else if(b.action==='hide'&&report.target_type==='package'){
   const {rows:[item]}=await c.query("UPDATE packages SET status='draft' WHERE id=$1 AND status='published' RETURNING user_id",[report.target_id]);
   if(item)await restriction(c,actor,'package_hide',report.target_id,item.user_id,b.reason,true);
   await audit(c,actor,'package.hide',report.target_id,b.reason);
  }else if(b.action==='hide'){
   assert(report.target_type==='post',400,'INVALID_REPORT_ACTION','This target cannot be hidden');
   const {rows:[target]}=await c.query('SELECT deleted_at FROM posts WHERE id=$1 FOR UPDATE',[report.target_id]);
   assert(target,404,'NOT_FOUND','Post not found');
   if(!target.deleted_at)await changePostVisibility(c,actor,report.target_id,'hide',b.reason);
  }else if(b.action==='suspend'){
   assert(canSuspendReportTarget(report.target_type),400,'INVALID_REPORT_ACTION','No single account can be suspended for this target');
   let targetId=report.target_id;
   if(report.target_type!=='user'){
    const sql=report.target_type==='comment'?'SELECT user_id FROM comments WHERE id=$1':
      report.target_type==='package'?'SELECT user_id FROM packages WHERE id=$1':report.target_type==='post'?'SELECT user_id FROM posts WHERE id=$1':
      'SELECT sender_id AS user_id FROM messages WHERE id=$1';
    const {rows:[target]}=await c.query(sql,[report.target_id]);
    assert(target,404,'NOT_FOUND','Report target not found');
    targetId=target.user_id;
   }
   await changeUserStatus(c,actor,targetId,'suspend',b.reason);
  }
  await c.query("UPDATE reports SET status='resolved',decision=$2,resolution=$3 WHERE id=$1",[id,b.action,resolution]);
  await audit(c,actor,`report.${b.action}`,id,b.reason);
 });
 return {ok:true};
}
