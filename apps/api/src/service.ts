import { localPersonaIndex, localReply } from './city-local-personas.js';
import { DEFAULT_LAYOUT, cityLocalReplyText, DEFAULT_BIO_BACKGROUND_OPACITY, EDUCATION_LEVELS, GENDERS, MAX_PROFILE_AGE, MAX_PROFILE_HOBBIES, profileCardPhoto, profilePhotoKey, TranslationError, type PeopleFeed, type Person, type Place, type Post, type PostComment, type PostCommentsPage, type PostCommentTranslation, type Conversation, type GroupConversation, type ConversationMember, type Message, type ProfileLayout, type ProfileFootprints, type Friend, type FriendRequest, type FriendRequestState } from '@yotrip/contracts';
import {photographicLayout,upgradeSeedPhoto} from './photography.js';
import {imagePreviewUrl,storyImagePreviews} from './image-previews.js';
import { randomUUID, randomInt } from 'node:crypto';
import { z } from 'zod';
import { query, one, transaction, emit, type Row } from './db.js';
import { ApiError, assert, parse, passwordSchema, hashPassword, verifyPassword, sha256, signAccess, readAccess } from './security.js';
import { randomToken, config } from './config.js';
import { redis, mediaUrl } from './infrastructure.js';
import * as shapes from './shapes.js';
import { translateCommentText, translatePostText } from './on-demand-translations.js';
import { TRANSLATION_LOCALES, type StoryTranslation } from '@yotrip/contracts';
import { omitReviewBlocks } from './profile-layout.js';
import type { PoolClient } from 'pg';
import { decodeJwt } from 'jose';
import {noBlock,recordActivity,removeTargetActivity,retractActivity} from './activity.js';
import { accountEmail, emailCode, issueEmailCode, consumeEmailCode, limitEmailCodes, invalidateAccountEmailCodes } from './account-email-codes.js';

const text=(max=1000)=>z.string().trim().min(1).max(max);
const ids=z.array(text(100)).max(50);
const url=z.string().max(2000).refine(x=>!x||/^https?:\/\//.test(x),'Use an HTTP(S) URL');
const bioBackground=z.object({fileId:z.string().uuid(),opacity:z.number().int().min(0).max(100).default(DEFAULT_BIO_BACKGROUND_OPACITY)}).strict();
const priceRange=z.object({min:z.number().min(0).max(1000000),max:z.number().min(0).max(1000000),currency:z.enum(['USD','CNY','EUR','GBP','JPY']),unit:z.enum(['hour','half-day','day','experience'])}).strict().refine(v=>v.max>=v.min,'The upper rate cannot be below the lower rate');
const storyFields=z.object({cityId:text(100),title:text(160),body:text(15000),images:z.array(url).max(9),videoFileId:z.string().uuid().nullable().optional()});
async function validateStoryMedia(c:PoolClient,userId:string,images:string[],videoFileId:string|null|undefined){
 if(!videoFileId)return;
 assert(images.length===0,400,'MIXED_STORY_MEDIA','A story can have photos or one video');
 const video=await c.query("SELECT id FROM files WHERE id=$1 AND user_id=$2 AND purpose='story-video' AND mime='video/mp4'",[videoFileId,userId]);
 assert(video.rowCount,400,'INVALID_FILE','Choose a video you uploaded for this story');
}
const commentFields=z.object({body:text(4000)});
const translationFields=z.object({locale:z.enum(TRANSLATION_LOCALES)}).strict();
async function translationResult<T>(translate:()=>Promise<T>):Promise<T>{
 try{return await translate();}
 catch(error){
  if(!(error instanceof TranslationError))throw error;
  const status=error.issue==='quota'?429:error.issue==='timeout'?504:503;
  throw new ApiError(status,`TRANSLATION_${error.issue.toUpperCase()}`,'Translation is unavailable. Please try again.');
 }
}
const visiblePost=(viewer:string)=>`NOT p.hidden AND p.deleted_at IS NULL AND u.active AND ${noBlock(viewer,'p.user_id')}`;
const visibleComment=(viewer:string)=>`c.deleted_at IS NULL AND a.active AND ${noBlock(viewer,'c.user_id')}`;
const postColumns=(viewer:string)=>`p.*, row_to_json(u) AS author,
 (SELECT count(*)::int FROM post_likes l WHERE l.post_id=p.id) AS likes,
 (SELECT count(*)::int FROM post_saves s WHERE s.post_id=p.id) AS saves,
 EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id=p.id AND l.user_id=${viewer}) AS liked,
 EXISTS(SELECT 1 FROM post_saves s WHERE s.post_id=p.id AND s.user_id=${viewer}) AS saved`;
function storyPost(r:Row):Post {
 const images:string[]=/^(seed-post-|story-demo-)/.test(r.id)?(r.images||[]).map((value:string)=>upgradeSeedPhoto(value)):r.images;
 return {id:r.id,userId:r.user_id,author:shapes.user(r.author),cityId:r.city_id,title:r.title,body:r.body,
  images,imagePreviews:storyImagePreviews(images,config.publicBase),
  ...(r.video_file_id&&{video:{id:r.video_file_id,url:mediaUrl(r.video_file_id,'story-video')}}),
  likes:r.likes,liked:r.liked,saved:r.saved,saves:r.saves,createdAt:r.created_at.toISOString(),editedAt:r.edited_at?.toISOString()??null};
}
const commentReactions=(viewer:string)=>`
 (SELECT count(*)::int FROM comment_likes l WHERE l.comment_id=c.id) AS likes,
 EXISTS(SELECT 1 FROM comment_likes l WHERE l.comment_id=c.id AND l.user_id=${viewer}) AS liked`;
function storyComment(r:Row,author:Row):PostComment {
 return {id:r.id,body:r.body,author:shapes.user(author),createdAt:r.created_at.toISOString(),editedAt:r.edited_at?.toISOString()??null,
  likes:r.likes,liked:r.liked,...(r.parent_comment_id&&{parentId:r.parent_comment_id})};
}
const isConversationParticipant=`(v.user_a=$2 OR v.user_b=$2 OR EXISTS(
 SELECT 1 FROM conversation_members m WHERE m.conversation_id=v.id AND m.user_id=$2 AND m.left_at IS NULL
))`;
const incomingAfter=(conversation:string,viewer:string,sequence:string)=>`EXISTS (
 SELECT 1 FROM messages m WHERE m.conversation_id=${conversation} AND m.sequence>${sequence} AND m.sender_id<>${viewer}
)`;
const conversationIsListed=`l.state IS DISTINCT FROM 'removed' OR ${incomingAfter('l.conversation_id','l.user_id','l.removed_sequence')}`;
function emitDirectMessage(c:PoolClient,participantIds:string[],message:Message){
 return emit(c,participantIds,'message.created',{...message,participantIds});
}
const friendRequestRow=`SELECT f.message_id,m.sender_id,f.accepted_at FROM friend_requests f JOIN messages m ON m.id=f.message_id WHERE f.conversation_id=$1`;
function friendRequestShape(row:Row):FriendRequest {
 return {messageId:row.message_id,senderId:row.sender_id,acceptedAt:row.accepted_at?.toISOString()??null};
}
const groupContactIds=`SELECT CASE WHEN v.user_a=$1 THEN v.user_b ELSE v.user_a END AS id
 FROM conversations v
 LEFT JOIN conversation_list_preferences l ON l.conversation_id=v.id AND l.user_id=$1
 LEFT JOIN friend_requests f ON f.conversation_id=v.id AND f.accepted_at IS NOT NULL
 WHERE v.kind='direct' AND (v.user_a=$1 OR v.user_b=$1)
 AND (f.conversation_id IS NOT NULL OR ${conversationIsListed})`;
const creationRequestId=z.string().regex(/^[a-f0-9]{32}$/i).transform(id=>id.toLowerCase()).optional();
async function reserveCreation(c:PoolClient,actor:Row,operation:'group'|'post'|'comment'|'report',requestId:string|undefined,payload:unknown){
 const id=randomUUID();
 if(!requestId)return {id,created:true};
 const hash=sha256(JSON.stringify(payload));
 const key=[actor.id,operation,requestId];
 const claim=await c.query(`INSERT INTO creation_requests(user_id,operation,request_id,payload_hash,resource_id)
  VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[...key,hash,id]);
 if(claim.rowCount)return {id,created:true};
 // The unique key waits for the winning transaction, including the resource insert.
 const {rows:[previous]}=await c.query('SELECT resource_id,payload_hash FROM creation_requests WHERE user_id=$1 AND operation=$2 AND request_id=$3',key);
 assert(previous&&previous.payload_hash===hash,409,'CREATION_REQUEST_CONFLICT','This request ID was used with different content');
 return {id:previous.resource_id as string,created:false};
}
const conversationCursor=z.tuple([z.string().datetime(),text(100)]);
function readTimeCursor(cursor:unknown,resource:string):[string,string]|[null,null]{
 if(cursor===undefined)return [null,null];
 assert(typeof cursor==='string'&&/^[a-zA-Z0-9_-]{1,250}$/.test(cursor),400,'INVALID_CURSOR',`Invalid ${resource} cursor`);
 let value:unknown;
 try{value=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));}catch{throw new ApiError(400,'INVALID_CURSOR',`Invalid ${resource} cursor`);}
 const parsed=conversationCursor.safeParse(value);
 assert(parsed.success,400,'INVALID_CURSOR',`Invalid ${resource} cursor`);
 return parsed.data;
}
const moderationPageSize=200;
function moderationPage(rows:Row[]){
 const page=rows.slice(0,moderationPageSize);
 const last=page.at(-1);
 return {page,nextCursor:last&&rows.length>moderationPageSize?Buffer.from(JSON.stringify([last.cursor_time,last.id])).toString('base64url'):null};
}
const reportActions=z.enum(['resolve','dismiss','hide','suspend']);
const canSuspendReportTarget=(type:string)=>['user','post','message'].includes(type);
export class AppService {
 async authenticate(token:string):Promise<Row> {
  const session=await readAccess(token);
  const actor=await one('SELECT u.*,s.id AS session_id FROM users u JOIN sessions s ON s.user_id=u.id WHERE u.id=$1 AND s.id=$2 AND s.revoked=false AND s.expires_at>now() AND u.active=true',[session.userId,session.sessionId]);
  assert(actor,401,'UNAUTHORIZED','Session expired or account unavailable');actor.access_expires_at=decodeJwt(token).exp;return actor;
 }
 async tokens(actor:Row,c?:PoolClient):Promise<any> {
  const id=randomUUID(),refresh=`${id}.${randomToken()}`;
  const sql='INSERT INTO sessions(id,user_id,refresh_hash,expires_at) VALUES($1,$2,$3,now()+interval \'30 days\')';
  if(c) await c.query(sql,[id,actor.id,sha256(refresh)]);else await query(sql,[id,actor.id,sha256(refresh)]);
  return {accessToken:await signAccess(actor.id,id),refreshToken:refresh,user:shapes.user(actor,true)};
 }
 async requestRegistrationCode(input:unknown){
  const {email}=parse(z.object({email:accountEmail}).strict(),input);
  await limitEmailCodes('register',email);
  if(!await one('SELECT 1 FROM users WHERE email=$1',[email]))await issueEmailCode('register',email);
  return {ok:true};
 }
 async register(input:unknown):Promise<any> {
  const b=parse(z.object({email:accountEmail,password:passwordSchema,name:text(80),code:emailCode}),input);
  const hash=await hashPassword(b.password);
  let session;
  try {
   session=await transaction(async c=>{
    if(!await consumeEmailCode(c,'register',b.email,b.code))return null;
    const {rows:[actor]}=await c.query('INSERT INTO users(email,password_hash,name,verified,email_verified_at) VALUES($1,$2,$3,true,now()) RETURNING *',[b.email,hash,b.name]);
    await c.query('INSERT INTO profile_drafts(user_id,layout) VALUES($1,$2)',[actor.id,JSON.stringify(DEFAULT_LAYOUT)]);
    return this.tokens(actor,c);
   });
  }catch(error:any){
   if(error.code==='23505')throw new ApiError(409,'EMAIL_EXISTS','An account with this email already exists');
   throw error;
  }
  assert(session,400,'INVALID_EMAIL_CODE','The email code is invalid or expired');
  return session;
 }
 async login(input:unknown):Promise<any> {
  const b=parse(z.object({email:accountEmail,password:z.string().max(128)}),input);
  const actor=await one('SELECT * FROM users WHERE email=$1',[b.email]);
  const valid=await verifyPassword(b.password,actor?.password_hash||'scrypt:unknown:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000');
  assert(actor?.active&&valid,401,'INVALID_CREDENTIALS','Email or password is incorrect');
  return transaction(async c=>{
   const {rows:[current]}=await c.query('SELECT * FROM users WHERE id=$1 AND active AND password_hash=$2 FOR UPDATE',[actor.id,actor.password_hash]);
   assert(current,401,'INVALID_CREDENTIALS','Email or password is incorrect');
   return this.tokens(current,c);
  });
 }
 private async verifyEmail(c:PoolClient,actor:Row){
  const {rows:[user]}=await c.query('UPDATE users SET verified=true,email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1 RETURNING *',[actor.id]);
  return {ok:true,user:shapes.user(user,true)};
 }
 async requestAccountCode(actor:Row,purpose:'verify'|'close'){
  const email=parse(accountEmail,actor.email);
  await limitEmailCodes(purpose,email);
  await issueEmailCode(purpose,email,actor.id);
  return {ok:true};
 }
 async verifyAccountEmail(actor:Row,input:unknown){
  const {code}=parse(z.object({code:emailCode}).strict(),input);
  const result=await transaction(async c=>{
   const {rows:[user]}=await c.query('SELECT * FROM users WHERE id=$1 AND active FOR UPDATE',[actor.id]);
   if(!user||!await consumeEmailCode(c,'verify',user.email.toLowerCase(),code,user.id))return null;
   return this.verifyEmail(c,user);
  });
  assert(result,400,'INVALID_EMAIL_CODE','The email code is invalid or expired');
  return result;
 }
 async forgot(input:unknown):Promise<any> {
  const {email}=parse(z.object({email:accountEmail}),input);
  await limitEmailCodes('reset',email);
  const actor=await one('SELECT id FROM users WHERE email=$1 AND active',[email]);
  if(actor)await issueEmailCode('reset',email,actor.id);
  return {ok:true};
 }
 private async revokeAccountSessions(c:PoolClient,userId:string){
  await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1 AND NOT revoked',[userId]);
  await emit(c,[userId],'session.revoked',{all:true});
 }
 async reset(input:unknown):Promise<any> {
  const b=parse(z.object({email:accountEmail,code:emailCode,password:passwordSchema}).strict(),input);
  const hash=await hashPassword(b.password);
  const updated=await transaction(async c=>{
   const {rows:[actor]}=await c.query('SELECT * FROM users WHERE email=$1 AND active FOR UPDATE',[b.email]);
   if(!actor||!await consumeEmailCode(c,'reset',b.email,b.code,actor.id))return false;
   await c.query('UPDATE users SET password_hash=$2,verified=true,email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1',[actor.id,hash]);
   await invalidateAccountEmailCodes(c,actor.email.toLowerCase(),actor.id);
   await this.revokeAccountSessions(c,actor.id);
   return true;
  });
  assert(updated,400,'INVALID_EMAIL_CODE','The email code is invalid or expired');
  return {ok:true};
 }
 async closeAccount(actor:Row,input:unknown){
  const {code}=parse(z.object({code:emailCode}).strict(),input);
  const closed=await transaction(async c=>{
   const {rows:[user]}=await c.query('SELECT * FROM users WHERE id=$1 AND active FOR UPDATE',[actor.id]);
   if(!user||!await consumeEmailCode(c,'close',user.email.toLowerCase(),code,user.id))return false;
   await c.query(`UPDATE users SET email='retired:'||id,password_hash='',name='已注销用户',avatar='',bio='',signature='',bio_background=NULL,
    tags='[]',social_links='[]',city_ids='{}',languages='{}',gender=NULL,age=NULL,school=NULL,education_level=NULL,price_range=NULL,quote='',
    verified=false,email_verified_at=NULL,provider_status='none',account_type='individual',active=false WHERE id=$1`,[user.id]);
   await invalidateAccountEmailCodes(c,user.email.toLowerCase(),user.id);
   await c.query("UPDATE packages SET status='archived' WHERE user_id=$1 AND status<>'archived'",[user.id]);
   await c.query("UPDATE verifications SET status='rejected',reason='Account closed',reviewed_at=now() WHERE user_id=$1 AND status='pending'",[user.id]);
   await c.query("UPDATE layout_jobs SET status='cancelled',updated_at=now() WHERE user_id=$1 AND status IN ('queued','running','validating')",[user.id]);
   await c.query('DELETE FROM profile_publications WHERE user_id=$1',[user.id]);
   await this.revokeAccountSessions(c,user.id);
   return true;
  });
  assert(closed,400,'INVALID_EMAIL_CODE','The email code is invalid or expired');
  return {ok:true};
 }
 async refresh(input:unknown):Promise<any> {
  const b=parse(z.object({refreshToken:text(300)}),input);
  return transaction(async c=>{
   const session=(await c.query('SELECT s.*,u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.refresh_hash=$1 FOR UPDATE OF s',[sha256(b.refreshToken)])).rows[0];
   assert(session&&!session.revoked&&session.active&&new Date(session.expires_at)>new Date(),401,'UNAUTHORIZED','Refresh session is invalid');
   const next=`${session.id}.${randomToken()}`;await c.query('UPDATE sessions SET refresh_hash=$2 WHERE id=$1',[session.id,sha256(next)]);
   const actor=(await c.query('SELECT * FROM users WHERE id=$1',[session.user_id])).rows[0];
   return {accessToken:await signAccess(actor.id,session.id),refreshToken:next,user:shapes.user(actor,true)};
  });
 }
 async logout(input:unknown):Promise<any> { const b=parse(z.object({refreshToken:text(300)}),input);await transaction(async c=>{const r=(await c.query('UPDATE sessions SET revoked=true WHERE refresh_hash=$1 RETURNING id,user_id',[sha256(b.refreshToken)])).rows[0];if(r)await emit(c,[r.user_id],'session.revoked',{sessionId:r.id});});return {ok:true}; }
 async editMe(actor:Row,input:unknown):Promise<any> {
  // Older clients send the retired field with other profile changes.
  const {experienceYears:_legacyExperienceYears,...b}=parse(z.object({name:text(80).optional(),bio:z.string().max(5000).optional(),signature:z.string().trim().max(100).optional(),gender:z.enum(GENDERS).nullable().optional(),age:z.number().int().min(1).max(MAX_PROFILE_AGE).nullable().optional(),bioBackground:bioBackground.nullable().optional(),tags:z.array(text(40)).max(20).optional(),cityIds:ids.optional(),quote:z.string().max(100).optional(),avatar:url.optional(),socialLinks:z.array(z.object({label:text(50),url:url.refine(Boolean)})).max(10).optional(),priceRange:priceRange.nullable().optional(),experienceYears:z.number().int().min(0).max(90).nullable().optional(),languages:z.array(text(30)).max(12).optional(),school:z.string().trim().max(120).nullable().optional(),educationLevel:z.enum(EDUCATION_LEVELS).nullable().optional()}).strict(),input);
  if(b.cityIds) await this.validCities(b.cityIds);
  const u=await transaction(async c=>{
   const {rows:[saved]}=await c.query('SELECT * FROM users WHERE id=$1 AND active FOR UPDATE',[actor.id]);
   assert(saved,401,'UNAUTHORIZED','Account is unavailable');
   if(b.tags&&b.tags.length>MAX_PROFILE_HOBBIES){
    // Older clients can resend an unchanged list while updating other profile fields.
    const previous=saved.tags as string[];
    assert(b.tags.length===previous.length&&b.tags.every((tag,index)=>tag===previous[index]),
     400,'TOO_MANY_HOBBIES',`Choose up to ${MAX_PROFILE_HOBBIES} hobbies`);
   }
   if(b.quote!==undefined||b.priceRange!==undefined)
    assert(shapes.canOfferServices(saved),403,'VERIFICATION_REQUIRED','Service approval is required to edit professional details');
   const current={name:saved.name,bio:saved.bio,signature:saved.signature,gender:saved.gender??null,age:saved.age??null,tags:saved.tags,cityIds:saved.city_ids,quote:saved.quote,avatar:saved.avatar,socialLinks:saved.social_links,priceRange:saved.price_range??null,languages:saved.languages||[],school:saved.school??null,educationLevel:saved.education_level??null,...b};
   if(b.bioBackground){
    const image=await c.query("SELECT 1 FROM files WHERE id=$1 AND user_id=$2 AND purpose='public' AND mime IN ('image/jpeg','image/png','image/webp')",[b.bioBackground.fileId,actor.id]);
    assert(image.rowCount,400,'INVALID_FILE','Choose one of your uploaded images');
   }
   const row=(await c.query(`UPDATE users SET name=$2,bio=$3,tags=$4,city_ids=$5,quote=$6,avatar=$7,social_links=$8,
    price_range=$9,languages=$10,school=$11,education_level=$12,
    bio_background=CASE WHEN $13 THEN $14::jsonb ELSE bio_background END,signature=$15,gender=$16,age=$17 WHERE id=$1 RETURNING *`,
    [actor.id,current.name,current.bio,JSON.stringify(current.tags),current.cityIds,current.quote,current.avatar,JSON.stringify(current.socialLinks),
     current.priceRange?JSON.stringify(current.priceRange):null,current.languages,current.school||null,current.educationLevel,
     b.bioBackground!==undefined,b.bioBackground?JSON.stringify(b.bioBackground):null,current.signature,current.gender,current.age])).rows[0];
   return row;
  });
  return shapes.user(u,true);
 }
 async validCities(cityIds:string[],c?:PoolClient):Promise<void> {
  if(!cityIds.length)return;
  const sql="SELECT id FROM places WHERE kind='city' AND id=ANY($1::text[])";
  const found=c?(await c.query(sql,[cityIds])).rows:await query(sql,[cityIds]);
  assert(found.length===new Set(cityIds).size,400,'INVALID_CITY','One or more cities do not exist');
 }
 async places(q:Record<string,any>):Promise<any> {
  const tokens=typeof q.q==='string'?q.q.slice(0,100).normalize('NFKC').toLowerCase().split(/[\s,]+/).filter(Boolean):[];
  const search=tokens.join(' ');
  const limit=parse(z.coerce.number().int().min(1).max(250).default(250),q.limit);
  const offset=parse(z.coerce.number().int().min(0).max(1000000).default(0),q.offset);
  const kind=['country','city','attraction'].includes(q.kind)?q.kind:null;
  const parentId=typeof q.parentId==='string'?q.parentId:null;
  const rows=await query(search?`
   SELECT p.*
   FROM places p
   LEFT JOIN places parent ON parent.id=p.parent_id
   CROSS JOIN LATERAL (
    SELECT lower(normalize(p.name->>'zh', NFKC)) AS zh,
           lower(normalize(p.name->>'en', NFKC)) AS en,
           ARRAY(SELECT lower(normalize(alias, NFKC)) FROM unnest(p.aliases) AS a(alias)) AS aliases,
           lower(normalize(concat_ws(' ',p.country,parent.name->>'zh',parent.name->>'en',array_to_string(parent.aliases,' ')), NFKC)) AS context
   ) AS terms
   WHERE ($2::text IS NULL OR p.kind=$2) AND ($3::text IS NULL OR p.parent_id=$3)
    AND NOT EXISTS (
     SELECT 1 FROM unnest($6::text[]) AS t(token)
     WHERE strpos(concat_ws(' ',terms.zh,terms.en,array_to_string(terms.aliases,' '),terms.context),token)=0
    )
   ORDER BY CASE
    WHEN $1 IN (terms.zh,terms.en) THEN 0
    WHEN $1=ANY(terms.aliases) THEN 1
    WHEN starts_with(terms.zh,$1) OR starts_with(terms.en,$1) THEN 2
    WHEN EXISTS (SELECT 1 FROM unnest(terms.aliases) AS a(alias) WHERE starts_with(alias,$1)) THEN 3
    WHEN strpos(concat_ws(' ',terms.zh,terms.en,array_to_string(terms.aliases,' ')),$1)>0 THEN 4
    ELSE 5
   END, CASE p.kind WHEN 'country' THEN 1 WHEN 'city' THEN 2 ELSE 3 END,p.name->>'en',p.id
   LIMIT $4 OFFSET $5
  `:`
   SELECT * FROM places WHERE ($1::text IS NULL OR kind=$1) AND ($2::text IS NULL OR parent_id=$2)
   ORDER BY CASE kind WHEN 'country' THEN 1 WHEN 'city' THEN 2 ELSE 3 END,name->>'en',id
   LIMIT $3 OFFSET $4
  `,search?[search,kind,parentId,limit+1,offset,tokens]:[kind,parentId,limit+1,offset]);
  return {items:rows.slice(0,limit).map(shapes.place),nextOffset:rows.length>limit?offset+limit:null};
 }
 async getPlace(id:string):Promise<Place> {const p=await one('SELECT * FROM places WHERE id=$1',[id]);assert(p,404,'NOT_FOUND','Place not found');return shapes.placeDetails(p);}
 async favorites(actor:Row):Promise<any> {return {items:(await query('SELECT p.* FROM places p JOIN favorites f ON f.city_id=p.id WHERE f.user_id=$1 ORDER BY f.created_at DESC',[actor.id])).map(shapes.place)};}
 async favorite(actor:Row,id:string,add:boolean):Promise<any> { await this.validCities([id]);if(add)await query('INSERT INTO favorites(user_id,city_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[actor.id,id]);else await query('DELETE FROM favorites WHERE user_id=$1 AND city_id=$2',[actor.id,id]);return {ok:true};}
 async feed(actor:Row|undefined,cityId:string,q:Record<string,any>):Promise<PeopleFeed> {
  const owner=actor?.id||'anonymous';let feedId=typeof q.feedId==='string'?q.feedId:undefined;let list:string[];
  const eligible=(viewer:string)=>`
   u.id NOT LIKE 'demo-%' AND u.id NOT LIKE 'load-%' AND u.id<>${viewer}
   AND ${noBlock(viewer,'u.id')}
   AND NOT EXISTS(
    SELECT 1 FROM conversations v
    LEFT JOIN conversation_list_preferences l ON l.conversation_id=v.id AND l.user_id=${viewer}
    LEFT JOIN friend_requests f ON f.conversation_id=v.id AND f.accepted_at IS NOT NULL
    WHERE v.kind='direct'
     AND v.user_a=LEAST(${viewer}::text,u.id) AND v.user_b=GREATEST(${viewer}::text,u.id)
     AND (f.conversation_id IS NOT NULL OR ${conversationIsListed})
   )`;
  assert(q.cityIds===undefined||typeof q.cityIds==='string',400,'INVALID_CITIES','cityIds must be comma-separated city identifiers');
  assert(q.coverage===undefined||q.coverage==='all'||q.coverage==='any',400,'INVALID_COVERAGE','coverage must be all or any');
  let cityIds=q.cityIds===undefined?[cityId]:[...new Set<string>((q.cityIds as string).split(',').map(x=>x.trim()).filter(Boolean))].sort();
  assert(cityIds.length>0&&cityIds.length<=20,400,'INVALID_CITIES','Choose between one and twenty cities');
  await this.validCities([cityId,...cityIds]);let coverage:'all'|'any'=q.coverage||'any';
  if(feedId) {
   const raw=await redis.get(`feed:${owner}:${cityId}:${feedId}`);assert(raw,410,'FEED_EXPIRED','This round expired. Start a new round.');const snapshot=JSON.parse(raw);
   const stored=Array.isArray(snapshot)?{ids:snapshot,cityIds:[cityId],coverage:'any'}:snapshot;
   if(q.cityIds!==undefined)assert(JSON.stringify(cityIds)===JSON.stringify(stored.cityIds),409,'FEED_FILTER_CONFLICT','Start a new round to change its cities');
   if(q.coverage!==undefined)assert(coverage===stored.coverage,409,'FEED_FILTER_CONFLICT','Start a new round to change its coverage');
   list=stored.ids;cityIds=stored.cityIds;coverage=stored.coverage;
  }
  else {
   const citiesCondition=coverage==='all'?'u.city_ids @> $1::text[]':'u.city_ids && $1::text[]';
   const found=await query(`SELECT u.id FROM users u WHERE u.active AND ${citiesCondition} AND ${eligible('$2')}`,[cityIds,owner]);
   list=found.map(x=>x.id);for(let i=list.length-1;i>0;i--){const j=randomInt(i+1);[list[i],list[j]]=[list[j],list[i]];}feedId=randomUUID();await redis.set(`feed:${owner}:${cityId}:${feedId}`,JSON.stringify({ids:list,cityIds,coverage}),'EX',7200);
  }
  let offset=q.cursor?Number(q.cursor):0;assert(Number.isSafeInteger(offset)&&offset>=0&&offset<=list.length,400,'INVALID_CURSOR','Invalid card cursor');
  const items:Person[]=[];
  while(items.length<10&&offset<list.length) {
   const batch=list.slice(offset,offset+10);
   const citiesCondition=coverage==='all'?'u.city_ids @> $2::text[]':'u.city_ids && $2::text[]';
   const rows=await query(`SELECT u.*,p.layout AS published_layout FROM users u
    LEFT JOIN profile_publications p ON p.user_id=u.id
    WHERE u.id=ANY($1::text[]) AND u.active AND ${citiesCondition} AND ${eligible('$3')}`,[batch,cityIds,owner]);
   const byId=new Map(rows.map(x=>[x.id,x]));
   for(const id of batch){
    offset++;
    const u=byId.get(id);
    if(u){
     const photo=profileCardPhoto(u.published_layout);
     const cardPhoto=photo?(imagePreviewUrl(photo,config.publicBase,'detail')??photo):undefined;
     items.push({...shapes.user(u),...(cardPhoto?{cardPhoto}:{})});
    }
    if(items.length===10)break;
   }
  }
  return {feedId,items,nextCursor:offset<list.length?String(offset):null,exhausted:offset>=list.length};
 }
 async saveFootprintCities(actor:Row,input:unknown):Promise<{cityIds:string[]}> {
  const {cityIds}=parse(z.object({cityIds:ids}).strict(),input);
  const unique=[...new Set(cityIds)];
  await transaction(async c=>{
   await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[actor.id]);
   const cities=await c.query("SELECT id FROM places WHERE kind='city' AND id=ANY($1::text[]) ORDER BY id FOR SHARE",[unique]);
   assert(cities.rowCount===unique.length,400,'INVALID_CITY','Select a valid footprint city');
   await c.query('DELETE FROM profile_footprint_cities WHERE user_id=$1',[actor.id]);
   await c.query(`INSERT INTO profile_footprint_cities(user_id,city_id,position)
    SELECT $1,city_id,position FROM unnest($2::text[]) WITH ORDINALITY AS chosen(city_id,position)`,[actor.id,unique]);
  });
  return {cityIds:unique};
 }
 private async profileFootprints(id:string,viewerId:string,photoCityIds:string[]){
  const rows=await query(`WITH visible AS (
    SELECT p.city_id,p.id,p.created_at,p.images->>0 AS cover
    FROM posts p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND ${visiblePost('$2')}
   ), stories AS (
    SELECT city_id,count(*)::int AS story_count,max(created_at) AS latest_at FROM visible GROUP BY city_id
   ), covers AS (
    SELECT DISTINCT ON (city_id) city_id,id,cover FROM visible WHERE nullif(cover,'') IS NOT NULL
    ORDER BY city_id,created_at DESC,id DESC
   ), manual AS (
    SELECT f.city_id,f.position FROM profile_footprint_cities f WHERE f.user_id=$1 AND ${noBlock('$2','f.user_id')}
   ), photo_cities AS (
    SELECT city_id,min(position) AS position FROM unnest($3::text[]) WITH ORDINALITY AS photos(city_id,position) GROUP BY city_id
   ), footprint_cities AS (
    SELECT city_id FROM stories UNION SELECT city_id FROM manual UNION SELECT city_id FROM photo_cities
   )
   SELECT city.*,country.name AS country_name,s.story_count,m.position,covers.id AS cover_story_id,covers.cover
   FROM footprint_cities f JOIN places city ON city.id=f.city_id
   LEFT JOIN stories s ON s.city_id=city.id
   LEFT JOIN manual m ON m.city_id=city.id
   LEFT JOIN photo_cities p ON p.city_id=city.id
   LEFT JOIN places country ON country.id=city.parent_id
   LEFT JOIN covers ON covers.city_id=city.id
   ORDER BY s.latest_at DESC NULLS LAST,m.position DESC NULLS LAST,p.position ASC NULLS LAST,city.id`,[id,viewerId,photoCityIds]);
  const cityRows=rows.filter(row=>row.kind==='city');
  const footprints:ProfileFootprints={photoCityBinding:true,cities:cityRows.map(row=>{
   const original=row.cover&&(/^(seed-post-|story-demo-)/.test(row.cover_story_id)?upgradeSeedPhoto(row.cover):row.cover);
   return {city:shapes.place(row),countryName:row.country_name??{zh:row.country,en:row.country},storyCount:row.story_count??0,
    ...(original?{cover:imagePreviewUrl(original,config.publicBase,'cover')??original}:{})};
  })};
  if(viewerId===id)footprints.manualCityIds=cityRows.filter(row=>row.position!=null).sort((a,b)=>a.position-b.position).map(row=>row.id);
  return {footprints,storyStats:{storyCount:rows.reduce((count,row)=>count+(row.story_count??0),0),cityCount:rows.filter(row=>row.story_count>0).length}};
 }
 async publicProfile(id:string,viewer?:Row):Promise<any> {
  const account=await one(`SELECT u.*, ${noBlock('$2','u.id')} AS footprint_photos_visible,
   v.id IS NOT NULL AS has_direct_conversation,
   v.id IS NOT NULL AND (${conversationIsListed}) AS has_visible_direct_conversation,
   publication.layout AS published_layout
   FROM users u
   LEFT JOIN profile_publications publication ON publication.user_id=u.id
   LEFT JOIN conversations v ON $2::text IS NOT NULL AND v.kind='direct'
    AND v.user_a=LEAST(u.id,$2::text) AND v.user_b=GREATEST(u.id,$2::text)
   LEFT JOIN conversation_list_preferences l ON l.conversation_id=v.id AND l.user_id=$2
   WHERE u.id=$1 AND u.active=true`,[id,viewer?.id??null]);assert(account,404,'NOT_FOUND','User not found');
  const ownProfile=viewer?.id===id;
  const approved=shapes.canOfferServices(account);
  const publishedLayout=account.published_layout as ProfileLayout|null;
  const photoCities=account.footprint_photos_visible?publishedLayout?.blocks.flatMap(block=>
   (block.refs??[]).map(ref=>block.photoCityIds?.[profilePhotoKey(ref)]).filter((city):city is string=>typeof city==='string'))??[]:[];
  const [packages,posts,places,travel]=await Promise.all([
   approved?this.packages(undefined,{userId:id}):{items:[]},
   this.posts(viewer,{userId:id}),
   account.city_ids.length?query('SELECT * FROM places WHERE id=ANY($1::text[])',[account.city_ids]):[],
   this.profileFootprints(id,viewer?.id||'',photoCities),
  ]);
  const published=photographicLayout(publishedLayout,account.id) as ProfileLayout|null;
  const layout=published?omitReviewBlocks(published):null;
  if(layout){
   const available={posts:new Set<string>(posts.items.map(item=>item.id)),packages:new Set<string>(packages.items.map((item:{id:string})=>item.id))};
   layout.blocks=layout.blocks.flatMap(block=>{
    if(!account.footprint_photos_visible)delete block.photoCityIds;
    const type=block.type;
    if(type==='packages'&&!approved)return [];
    if(!block.refs?.length||(type!=='posts'&&type!=='packages'))return [block];
    const refs=block.refs.filter(id=>available[type].has(id));
    return refs.length?[{...block,refs}]:[];
   });
  }
  const user={...shapes.user(account,false,ownProfile),bioTranslations:account.translations};
  const photoPreviews:Record<string,string>={};
  if(!ownProfile){
   const images=[user.avatar,user.bioBackground?.image,...(layout?.blocks.flatMap(block=>block.type==='gallery'?block.refs??[]:[])??[])];
   for(const image of new Set<string>(images.filter(Boolean))){
    const preview=imagePreviewUrl(image,config.publicBase,'cover');
    if(preview)photoPreviews[image]=preview;
   }
  }
  return {user,layout,packages:packages.items,posts:posts.items,
   ...(Object.keys(photoPreviews).length?{photoPreviews}:{}),
   ...(ownProfile?{savedStoriesAvailable:true}:{}),
   ...(viewer&&viewer.id!==id?{hasDirectConversation:account.has_direct_conversation===true,
    hasVisibleDirectConversation:account.has_visible_direct_conversation===true}:{}),
   ...travel,
   places:places.map(shapes.place)};
 }
 async packages(actor:Row|undefined,q:Record<string,any>):Promise<any> {
  const owner=typeof q.userId==='string'?q.userId:null;const canSeeDraft=actor&&owner===actor.id;
  const rows=await query(`SELECT p.* FROM packages p JOIN users u ON u.id=p.user_id
   WHERE u.active AND u.provider_status='approved' AND u.account_type IN ('guide','agency','demo')
    AND ($1::text IS NULL OR p.user_id=$1) AND (p.status='published' OR ($2::boolean AND p.status='draft'))
   ORDER BY p.created_at DESC LIMIT 100`,[owner,!!canSeeDraft]);return {items:rows.map(shapes.servicePackage)};
 }
 async savePackage(actor:Row,input:unknown,id?:string):Promise<any> {
  const schema=z.object({title:text(160),description:text(15000),cityIds:ids.min(1),price:text(80),currency:z.string().regex(/^[A-Z]{3}$/).default('USD'),unit:text(30).default('day'),image:url.default(''),status:z.enum(['draft','published']).default('draft')});
  return transaction(async c=>{
   const {rows:[owner]}=await c.query('SELECT account_type,provider_status FROM users WHERE id=$1 FOR UPDATE',[actor.id]);
   assert(shapes.canOfferServices(owner),403,'VERIFICATION_REQUIRED','Service approval is required to manage packages');
   const {rows:[existing]}=id?await c.query('SELECT * FROM packages WHERE id=$1 AND user_id=$2 FOR UPDATE',[id,actor.id]):{rows:[]};
   if(id)assert(existing,404,'NOT_FOUND','Package not found');
   const b=parse(schema,existing?{...shapes.servicePackage(existing),...(input as any)}:input);
   await this.validCities(b.cityIds,c);
   const values=[actor.id,b.title,b.description,b.cityIds,b.price,b.currency,b.unit,b.image,b.status];
   const {rows:[row]}=id
    ?await c.query('UPDATE packages SET title=$2,description=$3,city_ids=$4,price=$5,currency=$6,unit=$7,image=$8,status=$9 WHERE id=$10 AND user_id=$1 RETURNING *',[...values,id])
    :await c.query('INSERT INTO packages(user_id,title,description,city_ids,price,currency,unit,image,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',values);
   return shapes.servicePackage(row);
  });
 }
 async archivePackage(actor:Row,id:string):Promise<any>{
  return transaction(async c=>{
   const {rows:[owner]}=await c.query('SELECT account_type,provider_status FROM users WHERE id=$1 FOR UPDATE',[actor.id]);
   assert(shapes.canOfferServices(owner),403,'VERIFICATION_REQUIRED','Service approval is required to manage packages');
   const {rowCount}=await c.query("UPDATE packages SET status='archived' WHERE id=$1 AND user_id=$2",[id,actor.id]);
   assert(rowCount,404,'NOT_FOUND','Package not found');
   return {ok:true};
  });
 }
 async verification(actor:Row):Promise<any>{const r=await one('SELECT * FROM verifications WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[actor.id]);return r?(await this.verificationShapes([r]))[0]:null;}
 private async verificationShapes(rows:Row[]){
  const fileIds=[...new Set(rows.flatMap(r=>r.file_ids as string[]))];
  const files=fileIds.length?await query<{id:string;purpose:string}>('SELECT id,purpose FROM files WHERE id=ANY($1::text[])',[fileIds]):[];
  const fileById=new Map(files.map(f=>[f.id,{id:f.id,url:mediaUrl(f.id,f.purpose)}]));
  return rows.map(r=>({id:r.id,userId:r.user_id,kind:r.kind,name:r.name,description:r.description,fileIds:r.file_ids,
   files:[...new Set(r.file_ids as string[])].map(id=>fileById.get(id)).filter(file=>file!==undefined),
   ...(r.guide_documents?{guideDocuments:r.guide_documents}:{}),status:r.status,reason:r.reason,createdAt:r.created_at.toISOString()}));
 }
 async submitVerification(actor:Row,input:unknown):Promise<any>{
  const b=parse(z.object({kind:z.enum(['agency','guide']),name:text(100),description:text(10000),fileIds:ids.default([]),guideDocuments:z.object({licenseId:text(120),identityId:text(120).optional()}).optional(),consent:z.boolean().optional()}),input);
  const documents=b.kind==='guide'?b.guideDocuments:undefined;
  if(b.kind==='guide'){
   assert(documents,400,'DOCUMENT_REQUIRED','Guide verification needs a guide licence');
   assert(b.consent,400,'CONSENT_REQUIRED','Consent to document review is required');
   assert(documents.licenseId!==documents.identityId,400,'INVALID_FILE','Choose separate files for each document');
  }
  const fileIds=documents?[documents.licenseId,...(documents.identityId?[documents.identityId]:[])]:[...new Set(b.fileIds)];
  assert(fileIds.length,400,'DOCUMENT_REQUIRED','Qualification verification needs a document');
  const row=await transaction(async c=>{
   const {rows:[account]}=await c.query('SELECT account_type FROM users WHERE id=$1 AND active FOR UPDATE',[actor.id]);
   assert(account,401,'UNAUTHORIZED','Account is unavailable');
   assert(account.account_type!=='demo',403,'DEMO_CERTIFICATION_DISABLED','Demo accounts cannot apply for certification');
   if(fileIds.length){
    const files=await c.query("SELECT id FROM files WHERE id=ANY($1::text[]) AND user_id=$2 AND purpose='verification'",[fileIds,actor.id]);
    assert(files.rowCount===fileIds.length,400,'INVALID_FILE','Verification files must be your private uploads');
   }
   await c.query("UPDATE verifications SET status='rejected',reason='Superseded by a newer application',reviewed_at=now() WHERE user_id=$1 AND status='pending'",[actor.id]);
   await c.query("UPDATE users SET provider_status='pending' WHERE id=$1 AND account_type='individual'",[actor.id]);
   const {rows:[saved]}=await c.query('INSERT INTO verifications(user_id,kind,name,description,file_ids,created_at,guide_documents) VALUES($1,$2,$3,$4,$5,clock_timestamp(),$6) RETURNING *',[actor.id,b.kind,b.name,b.description,fileIds,documents??null]);
   return saved;
  });
  return (await this.verificationShapes([row]))[0];
 }
 async posts(actor:Row|undefined,q:Record<string,any>):Promise<{items:Post[];nextCursor:string|null}> {
  const terms=typeof q.q==='string'?q.q.slice(0,160).normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean):[];
  const args:unknown[]=[typeof q.cityId==='string'?q.cityId:null,typeof q.userId==='string'?q.userId:null,
   typeof q.cursor==='string'?q.cursor:null,actor?.id||'',typeof q.countryId==='string'?q.countryId:null];
  const joins=terms.length?'LEFT JOIN places city ON city.id=p.city_id LEFT JOIN places country ON country.id=city.parent_id':'';
  const filter=terms.length?`AND NOT EXISTS (
    SELECT 1 FROM unnest($6::text[]) AS keywords(term)
    WHERE strpos(lower(normalize(concat_ws(' ',p.title,u.name,
     city.name->>'zh',city.name->>'en',array_to_string(city.aliases,' '),city.country,
     country.name->>'zh',country.name->>'en',array_to_string(country.aliases,' ')),NFKC)),term)=0
   )`:'';
  if(terms.length)args.push(terms);
  const rows=await query(`SELECT ${postColumns('$4')} FROM posts p JOIN users u ON u.id=p.user_id ${joins}
   WHERE ${visiblePost('$4')} AND ($1::text IS NULL OR p.city_id=$1) AND ($2::text IS NULL OR p.user_id=$2)
   AND ($3::text IS NULL OR (p.created_at,p.id)<(SELECT created_at,id FROM posts WHERE id=$3))
   AND ($5::text IS NULL OR p.city_id IN (
    SELECT city.id FROM places city
    JOIN places country ON country.id=$5 AND country.kind='country'
    WHERE city.kind='city' AND (city.parent_id=country.id OR (city.parent_id IS NULL AND city.country=country.country))
   ))
   ${filter} ORDER BY p.created_at DESC,p.id DESC LIMIT 21`,args);
  const page=rows.slice(0,20);
  return {items:page.map(storyPost),nextCursor:rows.length>20?page.at(-1)!.id:null};
 }
 async savedPosts(actor:Row,cursor:unknown):Promise<{items:Post[];nextCursor:string|null}> {
  const [createdAt,id]=readTimeCursor(cursor,'saved story');
  const rows=await query(`SELECT ${postColumns('$1')},
   to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
   FROM post_saves s JOIN posts p ON p.id=s.post_id JOIN users u ON u.id=p.user_id
   WHERE s.user_id=$1 AND ${visiblePost('$1')}
   AND ($2::timestamptz IS NULL OR (p.created_at,p.id)<($2::timestamptz,$3::text))
   ORDER BY p.created_at DESC,p.id DESC LIMIT 21`,[actor.id,createdAt,id]);
  const page=rows.slice(0,20);
  const last=page.at(-1);
  const nextCursor=last&&rows.length>20?Buffer.from(JSON.stringify([last.cursor_time,last.id])).toString('base64url'):null;
  return {items:page.map(storyPost),nextCursor};
 }
 async post(actor:Row|undefined,id:string,c?:PoolClient):Promise<Post> {
  const sql=`SELECT ${postColumns('$2')} FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=$1 AND ${visiblePost('$2')}`;
  const args=[id,actor?.id||''];
  const row=c?(await c.query(sql,args)).rows[0]:await one(sql,args);
  assert(row,404,'NOT_FOUND','Post not found');
  return {...storyPost(row),translations:row.translations};
 }
 async createPost(actor:Row,input:unknown):Promise<Post> {
  const {requestId,...b}=parse(storyFields.extend({images:storyFields.shape.images.default([]),requestId:creationRequestId}),input);
  return transaction(async c=>{
   const {id,created}=await reserveCreation(c,actor,'post',requestId,b);
   if(created){
    await this.validCities([b.cityId],c);
    await validateStoryMedia(c,actor.id,b.images,b.videoFileId);
    await c.query('INSERT INTO posts(id,user_id,city_id,title,body,images,video_file_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
     [id,actor.id,b.cityId,b.title,b.body,JSON.stringify(b.images),b.videoFileId??null]);
   }
   return this.post(actor,id,c);
  });
 }
 async editPost(actor:Row,id:string,input:unknown):Promise<Post> {
  const images=z.array(url.or(z.string().regex(/^\/api\/v1\/(?:seed|assets)\/(?:city|country|avatar)\/[a-z0-9-]+\.(?:jpg|png|svg)$/))).max(9);
  const b=parse(storyFields.extend({images}).partial().strict().refine(value=>Object.keys(value).length>0,'Provide a field to edit'),input);
  if(b.cityId)await this.validCities([b.cityId]);
  return transaction(async c=>{
   const {rows:[current]}=await c.query<{images:string[];video_file_id:string|null}>(`SELECT images,video_file_id FROM posts
    WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL AND NOT hidden FOR UPDATE`,[id,actor.id]);
   assert(current,404,'NOT_FOUND','Post not found');
   const nextImages=b.images??current.images;
   const nextVideo=b.videoFileId===undefined?current.video_file_id:b.videoFileId;
   await validateStoryMedia(c,actor.id,nextImages,nextVideo);
   await c.query(`UPDATE posts SET city_id=COALESCE($3,city_id),title=COALESCE($4,title),
    body=COALESCE($5,body),images=$6,video_file_id=$7,edited_at=now()
    WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL AND NOT hidden`,
    [id,actor.id,b.cityId,b.title,b.body,JSON.stringify(nextImages),nextVideo]);
   return this.post(actor,id,c);
  });
 }
 async deletePost(actor:Row,id:string):Promise<{ok:true}> {
  await transaction(async c=>{
   const result=await c.query('UPDATE posts SET deleted_at=now() WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL',[id,actor.id]);
   if(result.rowCount){
    await this.audit(c,actor,'post.delete',id,'Deleted by the author');
    await removeTargetActivity(c,'post_id',id);
   }
   else assert((await c.query('SELECT 1 FROM posts WHERE id=$1 AND user_id=$2 AND deleted_at IS NOT NULL',[id,actor.id])).rowCount,404,'NOT_FOUND','Post not found');
  });
  return {ok:true};
 }
 private async lockVisiblePost(c:PoolClient,actor:Row,id:string):Promise<string> {
  const result=await c.query(`SELECT p.user_id FROM posts p JOIN users u ON u.id=p.user_id
   WHERE p.id=$1 AND ${visiblePost('$2')} FOR UPDATE OF p`,[id,actor.id]);
  assert(result.rowCount,404,'NOT_FOUND','Post not found');
  return result.rows[0].user_id;
 }
 async like(actor:Row,id:string,add:boolean):Promise<{ok:true;liked:boolean;likes:number}> {
  return transaction(async c=>{
   const recipient=await this.lockVisiblePost(c,actor,id);
   const change=add?await c.query('INSERT INTO post_likes(post_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,actor.id]):
    await c.query('DELETE FROM post_likes WHERE post_id=$1 AND user_id=$2',[id,actor.id]);
   if(change.rowCount)await (add?recordActivity:retractActivity)(c,recipient,actor.id,'like',{postId:id});
   const {rows:[count]}=await c.query('SELECT count(*)::int AS likes FROM post_likes WHERE post_id=$1',[id]);
   return {ok:true,liked:add,likes:count.likes};
  });
 }
 async savePost(actor:Row,id:string,saved:boolean):Promise<{saved:boolean;saves:number}> {
  return transaction(async c=>{
   const recipient=await this.lockVisiblePost(c,actor,id);
   const change=saved?await c.query('INSERT INTO post_saves(post_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,actor.id]):
    await c.query('DELETE FROM post_saves WHERE post_id=$1 AND user_id=$2',[id,actor.id]);
   if(change.rowCount)await (saved?recordActivity:retractActivity)(c,recipient,actor.id,'save',{postId:id});
   const {rows:[count]}=await c.query('SELECT count(*)::int AS saves FROM post_saves WHERE post_id=$1',[id]);
   return {saved,saves:count.saves};
  });
 }
 async comments(actor:Row|undefined,id:string,before:unknown,repliesRequested=false):Promise<PostCommentsPage> {
  assert(before===undefined||typeof before==='string'&&before.length>0&&before.length<=100,400,'INVALID_CURSOR','Invalid comments cursor');
  const visibleReplies=`FROM comments c JOIN users a ON a.id=c.user_id
    WHERE c.post_id=$1 AND ${visibleComment('$2')}`;
  const rows=await query(`SELECT replies.*, ($3::text IS NULL OR anchor.id IS NOT NULL) AS cursor_valid,
    CASE WHEN $3::text IS NULL THEN (SELECT count(*)::int ${visibleReplies}) END AS total
   FROM posts p JOIN users u ON u.id=p.user_id
   LEFT JOIN comments anchor ON anchor.id=$3 AND anchor.post_id=p.id
   LEFT JOIN LATERAL (
    SELECT c.*,row_to_json(a) AS author,${commentReactions('$2')} ${visibleReplies}
      AND ($3::text IS NULL OR (c.created_at,c.id)<(anchor.created_at,anchor.id))
    ORDER BY c.created_at DESC,c.id DESC LIMIT 201
   ) replies ON true
   WHERE p.id=$1 AND ${visiblePost('$2')} ORDER BY replies.created_at DESC,replies.id DESC`,[id,actor?.id||'',before??null]);
  assert(rows.length,404,'NOT_FOUND','Post not found');
  assert(rows[0].cursor_valid,400,'INVALID_CURSOR','Invalid comments cursor');
  const newest=rows.filter(row=>row.id!==null);
  const page=newest.slice(0,200);
  const nextCursor=newest.length>200?page.at(-1)!.id:null;
  return {items:page.reverse().map(row=>storyComment(row,row.author)),nextCursor,
   ...(before===undefined?{total:rows[0].total}:{}),...(repliesRequested?{repliesEnabled:true}:{})};
 }
 async translateComment(actor:Row|undefined,id:string,commentId:string,input:unknown):Promise<PostCommentTranslation> {
  const {locale}=parse(translationFields,input);
  const row=await one<{body:string}>(`SELECT c.body FROM comments c JOIN posts p ON p.id=c.post_id
   JOIN users u ON u.id=p.user_id JOIN users a ON a.id=c.user_id
   WHERE p.id=$1 AND c.id=$2 AND ${visiblePost('$3')} AND ${visibleComment('$3')}`,[id,commentId,actor?.id||'']);
  assert(row,404,'NOT_FOUND','Comment not found');
  const body=await translationResult(()=>translateCommentText(commentId,row.body,locale));
  return {source:row.body,body};
 }
 async translatePost(actor:Row|undefined,id:string,input:unknown):Promise<StoryTranslation>{
  const {locale}=parse(translationFields,input);
  const post=await this.post(actor,id);
  const source={title:post.title,body:post.body};
  const prepared=locale==='zh'||locale==='en'?post.translations?.[locale]:undefined;
  return prepared?{source,...prepared}:translationResult(()=>translatePostText(id,source,locale));
 }
 async comment(actor:Row,id:string,input:unknown,parentId?:string):Promise<PostComment> {
  const b=parse(commentFields.extend({requestId:creationRequestId}),input);
  return transaction(async c=>{
   const claim=await reserveCreation(c,actor,'comment',b.requestId,parentId===undefined?[id,b.body]:[id,b.body,parentId]);
   let recipient=await this.lockVisiblePost(c,actor,id);
   if(claim.created&&parentId!==undefined){
    const {rows:[parent]}=await c.query(`SELECT c.user_id FROM comments c JOIN users a ON a.id=c.user_id
     WHERE c.id=$1 AND c.post_id=$2 AND ${visibleComment('$3')}`,[parentId,id,actor.id]);
    assert(parent,404,'NOT_FOUND','Comment not found');
    recipient=parent.user_id;
   }
   const result=claim.created?
    await c.query('INSERT INTO comments(id,post_id,user_id,body,parent_comment_id) VALUES($1,$2,$3,$4,$5) RETURNING *,0 AS likes,false AS liked',
     [claim.id,id,actor.id,b.body,parentId??null]):
    await c.query(`SELECT c.*,${commentReactions('$3')} FROM comments c
      WHERE c.id=$1 AND c.post_id=$2 AND c.user_id=$3 AND c.deleted_at IS NULL`,[claim.id,id,actor.id]);
   const row=result.rows[0];
   assert(row,404,'NOT_FOUND','Comment not found');
   if(claim.created)await recordActivity(c,recipient,actor.id,'comment',{postId:id,commentId:row.id});
   return storyComment(row,actor);
  });
 }
 async likeComment(actor:Row,id:string,commentId:string,add:boolean):Promise<{ok:true;liked:boolean;likes:number}> {
  return transaction(async c=>{
   await this.lockVisiblePost(c,actor,id);
   const result=await c.query(`SELECT c.user_id FROM comments c JOIN users a ON a.id=c.user_id
    WHERE c.id=$1 AND c.post_id=$2 AND ${visibleComment('$3')}`,[commentId,id,actor.id]);
   assert(result.rowCount,404,'NOT_FOUND','Comment not found');
   const change=add?await c.query('INSERT INTO comment_likes(comment_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[commentId,actor.id]):
    await c.query('DELETE FROM comment_likes WHERE comment_id=$1 AND user_id=$2',[commentId,actor.id]);
   if(change.rowCount)await (add?recordActivity:retractActivity)(c,result.rows[0].user_id,actor.id,'like',{postId:id,commentId});
   const {rows:[count]}=await c.query('SELECT count(*)::int AS likes FROM comment_likes WHERE comment_id=$1',[commentId]);
   return {ok:true,liked:add,likes:count.likes};
  });
 }
 async deleteComment(actor:Row,id:string,commentId:string):Promise<{ok:true}> {
  await transaction(async c=>{
   await this.lockVisiblePost(c,actor,id);
   const args=[commentId,id,actor.id];
   const result=await c.query('UPDATE comments SET deleted_at=now() WHERE id=$1 AND post_id=$2 AND user_id=$3 AND deleted_at IS NULL',args);
   if(result.rowCount){
    await this.audit(c,actor,'comment.delete',commentId,'Deleted by the author');
    await removeTargetActivity(c,'comment_id',commentId);
   }
   else assert((await c.query('SELECT 1 FROM comments WHERE id=$1 AND post_id=$2 AND user_id=$3 AND deleted_at IS NOT NULL',args)).rowCount,404,'NOT_FOUND','Comment not found');
  });
  return {ok:true};
 }
 async blocked(a:string,b:string,c?:PoolClient):Promise<boolean>{const sql='SELECT 1 FROM blocks WHERE (user_id=$1 AND blocked_id=$2) OR (user_id=$2 AND blocked_id=$1)';return !!(c?(await c.query(sql,[a,b])).rowCount:(await one(sql,[a,b])));}
 async conversation(actor:Row,id:string,c?:PoolClient,lock=false):Promise<Row>{
  const sql=`SELECT v.* FROM conversations v WHERE v.id=$1 AND ${isConversationParticipant}${lock?' FOR UPDATE OF v':''}`;
  const args=[id,actor.id];
  const row=c?(await c.query(sql,args)).rows[0]:await one(sql,args);
  assert(row,404,'NOT_FOUND','Conversation not found');
  // A leave may have committed while this transaction waited for the conversation lock.
  if(c&&lock&&row.kind==='group'){
   const member=await c.query('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 AND left_at IS NULL',args);
   assert(member.rowCount,404,'NOT_FOUND','Conversation not found');
  }
  return row;
 }
 async groupContacts(actor:Row):Promise<{items:ConversationMember[]}> {
  const users=await query(`SELECT u.* FROM users u JOIN (${groupContactIds}) contacts ON contacts.id=u.id
   WHERE u.active AND ${noBlock('$1','u.id')} ORDER BY lower(u.name),u.id`,[actor.id]);
  return {items:users.map(row=>this.groupMember(row))};
 }
 private groupMember(row:Row):ConversationMember {
  const {id,name,avatar}=shapes.user(row);
  return {id,name,avatar};
 }
 async createGroup(actor:Row,input:unknown):Promise<GroupConversation>{
  const b=parse(z.object({title:text(80),memberIds:z.array(text(100)).max(50),requestId:creationRequestId}).strict(),input);
  const invited=[...new Set(b.memberIds)].filter(id=>id!==actor.id).sort();
  assert(invited.length>=2&&invited.length<=19,400,'INVALID_GROUP_SIZE','Select 2 to 19 contacts');
  const members=[actor.id,...invited];
  return transaction(async c=>{
   const {id,created}=await reserveCreation(c,actor,'group',b.requestId,[b.title,invited]);
   if(!created)return this.groupShape(await this.conversation(actor,id,c),0);
   const eligible=await c.query(`SELECT u.id FROM users u JOIN (${groupContactIds}) contacts ON contacts.id=u.id
    WHERE u.active AND u.id=ANY($2::text[])`,[actor.id,invited]);
   assert(eligible.rowCount===invited.length,400,'INVALID_GROUP_CONTACTS','Choose friends or contacts in your visible private chats');
   const blocked=await c.query('SELECT 1 FROM blocks WHERE user_id=ANY($1::text[]) AND blocked_id=ANY($1::text[]) LIMIT 1',[members]);
   assert(!blocked.rowCount,403,'GROUP_BLOCKED','Some selected members cannot join the same group');
   const {rows:[row]}=await c.query("INSERT INTO conversations(id,kind,title) VALUES($1,'group',$2) RETURNING *",[id,b.title]);
   await c.query('INSERT INTO conversation_members(conversation_id,user_id) SELECT $1,unnest($2::text[])',[row.id,members]);
   await emit(c,members,'group.created',{conversationId:row.id});
   return this.groupShape(row,0);
  });
 }
 async groupMembers(actor:Row,id:string):Promise<{items:ConversationMember[]}> {
  const row=await this.conversation(actor,id);
  assert(row.kind==='group',404,'NOT_FOUND','Group not found');
  const members=await query(`SELECT u.* FROM conversation_members m JOIN users u ON u.id=m.user_id
   WHERE m.conversation_id=$1 AND m.left_at IS NULL ORDER BY lower(u.name),u.id`,[id]);
  return {items:members.map(member=>this.groupMember(member))};
 }
 async leaveGroup(actor:Row,id:string):Promise<{ok:true}> {
  return transaction(async c=>{
   const {rows:[row]}=await c.query(`SELECT v.id,m.left_at FROM conversations v JOIN conversation_members m ON m.conversation_id=v.id
    WHERE v.id=$1 AND v.kind='group' AND m.user_id=$2 FOR UPDATE OF v,m`,[id,actor.id]);
   assert(row,404,'NOT_FOUND','Group not found');
   if(!row.left_at){
    await c.query('UPDATE conversation_members SET left_at=now() WHERE conversation_id=$1 AND user_id=$2',[id,actor.id]);
    await emit(c,[actor.id],'group.left',{conversationId:id});
    await emit(c,await this.activeGroupMemberIds(id,c),'group.members.changed',{conversationId:id});
   }
   return {ok:true};
  });
 }
 async activeGroupMemberIds(id:string,c?:PoolClient):Promise<string[]> {
  const sql='SELECT m.user_id FROM conversation_members m JOIN users u ON u.id=m.user_id WHERE m.conversation_id=$1 AND m.left_at IS NULL AND u.active';
  const rows=c?(await c.query(sql,[id])).rows:await query(sql,[id]);
  return rows.map(row=>row.user_id);
 }
 async direct(actor:Row,input:unknown):Promise<any>{
  const b=parse(z.object({userId:text(100),cityId:text(100).optional(),restoreRemoved:z.boolean().optional()}),input);assert(b.userId!==actor.id,400,'INVALID_PEER','Cannot chat with yourself');
  if(b.cityId)await this.validCities([b.cityId]);const peer=await one('SELECT * FROM users WHERE id=$1 AND active',[b.userId]);assert(peer,404,'NOT_FOUND','User not found');
  const [a,other]=[actor.id,b.userId].sort();
  const result=await transaction(async c=>{
   assert(!await this.blocked(actor.id,b.userId,c),403,'BLOCKED','This conversation is blocked');
   const inserted=(await c.query('INSERT INTO conversations(user_a,user_b,city_id) VALUES($1,$2,$3) ON CONFLICT(user_a,user_b) DO NOTHING RETURNING *',[a,other,b.cityId||null])).rows[0];
   if(inserted){await emit(c,[a,other],'conversation.created',{conversationId:inserted.id,participantIds:[a,other]});return inserted;}
   const {rows:[row]}=await c.query('SELECT * FROM conversations WHERE user_a=$1 AND user_b=$2 FOR UPDATE',[a,other]);
   if(b.restoreRemoved){
    const restored=await c.query(`UPDATE conversation_list_preferences SET state='default',removed_sequence=NULL
     WHERE conversation_id=$1 AND user_id=$2 AND state='removed'`,[row.id,actor.id]);
    if(restored.rowCount)await emit(c,[actor.id],'conversation.list-state',{conversationId:row.id,state:'default',peerId:b.userId});
    return row;
   }
   const {rowCount}=await c.query(`SELECT 1 FROM conversation_list_preferences l
    WHERE l.conversation_id=$1 AND l.user_id=$2 AND NOT (${conversationIsListed})`,[row.id,actor.id]);
   return {...row,hidden:!!rowCount};
  });
  const conversation=await this.conversationShape(actor,result);
  return result.hidden?{...conversation,listState:'removed'}:conversation;
 }
 private baseConversationShape(r:Row,unread:number){
  let preview=r.last_message;
  if(preview&&r.kind==='direct'&&r.last_sequence===2){
   const local=localPersonaIndex(r.user_a)!==null?r.user_a:r.user_b;
   preview=cityLocalReplyText(local,preview);
  }
  return {id:r.id,lastMessage:preview||undefined,lastSequence:r.last_sequence,unread,createdAt:r.created_at.toISOString(),updatedAt:r.updated_at.toISOString()};
 }
 private groupShape(r:Row,unread:number):GroupConversation{
  return {...this.baseConversationShape(r,unread),kind:'group',title:r.title};
 }
 async conversationShape(actor:Row,r:Row):Promise<Conversation|GroupConversation>{
  const unread=await one(`SELECT count(*)::int AS n FROM messages m WHERE m.conversation_id=$1 AND m.sender_id<>$2
   AND m.sequence>COALESCE((SELECT sequence FROM read_positions WHERE conversation_id=$1 AND user_id=$2),0)`,[r.id,actor.id]);
  if(r.kind==='group')return this.groupShape(r,unread?.n||0);
  const peer=(await one('SELECT * FROM users WHERE id=$1',[r.user_a===actor.id?r.user_b:r.user_a]))!;
  return {...this.baseConversationShape(r,unread?.n||0),peer:shapes.user(peer),cityId:r.city_id||undefined};
 }
 async conversations(actor:Row,includeGroups=false,cursor?:unknown){
  const [updatedAt,id]=readTimeCursor(cursor,'conversation');
  const limit=includeGroups?50:200;
  const rows=await query(`SELECT v.*,to_char(v.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,
    row_to_json(peer) AS peer, (v.last_sequence=0 AND r.user_id IS NULL) AS is_new, l.state AS list_state,
    (SELECT count(*)::int FROM messages m WHERE m.conversation_id=v.id AND m.sender_id<>$1
     AND m.sequence>COALESCE(r.sequence,0)) AS unread
   FROM conversations v
   LEFT JOIN users peer ON peer.id=CASE WHEN v.user_a=$1 THEN v.user_b ELSE v.user_a END
   LEFT JOIN read_positions r ON r.conversation_id=v.id AND r.user_id=$1
   LEFT JOIN conversation_list_preferences l ON l.conversation_id=v.id AND l.user_id=$1
   WHERE (v.user_a=$1 OR v.user_b=$1 OR ($2::boolean AND EXISTS(
    SELECT 1 FROM conversation_members m WHERE m.conversation_id=v.id AND m.user_id=$1 AND m.left_at IS NULL)))
   -- Retired accounts retain their foreign-key identity for history.
   AND (v.kind='group' OR peer.email <> ('retired:' || peer.id))
   AND (${conversationIsListed})
   AND ($3::timestamptz IS NULL OR (v.updated_at,v.id)<($3::timestamptz,$4::text))
   ORDER BY v.updated_at DESC,v.id DESC LIMIT $5`,[actor.id,includeGroups,updatedAt,id,limit+(includeGroups?1:0)]);
  const page=rows.slice(0,limit);
  const items=page.map(r=>({
   ...(r.kind==='group'?this.groupShape(r,r.unread):{...this.baseConversationShape(r,r.unread),peer:shapes.user(r.peer),cityId:r.city_id||undefined}),
   isNew:r.is_new,listState:r.list_state==='removed'?'default':r.list_state,
  }));
  if(!includeGroups)return {items,listStateSync:true};
  const last=page.at(-1);
  const nextCursor=last&&rows.length>limit?Buffer.from(JSON.stringify([last.cursor_time,last.id])).toString('base64url'):null;
  return {items,groupsEnabled:true,listStateSync:true,friendsEnabled:true,blockListEnabled:true,nextCursor};
 }
 async setConversationListState(actor:Row,id:string,input:unknown):Promise<{ok:true}> {
  const b=parse(z.discriminatedUnion('state',[
   z.object({state:z.literal('unread'),onlyIfUnset:z.boolean().optional()}).strict(),
   z.object({state:z.literal('default')}).strict(),
   z.object({state:z.literal('removed'),sequence:z.number().int().nonnegative(),onlyIfUnset:z.boolean().optional()}).strict(),
  ]),input);
  await transaction(async c=>{
   const conv=await this.conversation(actor,id,c,true);
   const removedSequence=b.state==='removed'?b.sequence:null;
   assert(removedSequence===null||removedSequence<=conv.last_sequence,400,'INVALID_SEQUENCE','List state exceeds message history');
   if(removedSequence!==null&&removedSequence<conv.last_sequence){
    const {rows:[newer]}=await c.query(`SELECT ${incomingAfter('$1','$2','$3')} AS incoming`,[id,actor.id,removedSequence]);
    if(newer.incoming)return;
   }
   const saved=await c.query(`INSERT INTO conversation_list_preferences AS l(conversation_id,user_id,state,removed_sequence)
    VALUES($1,$2,$3,$4) ON CONFLICT(conversation_id,user_id) DO UPDATE SET state=EXCLUDED.state,removed_sequence=EXCLUDED.removed_sequence
    WHERE NOT $5::boolean AND (EXCLUDED.state='removed' OR ${conversationIsListed}) AND (l.state,l.removed_sequence)
      IS DISTINCT FROM (EXCLUDED.state,EXCLUDED.removed_sequence)`,
   [id,actor.id,b.state,removedSequence,'onlyIfUnset' in b&&b.onlyIfUnset===true]);
   if(saved.rowCount){
    const peerId=conv.kind==='direct'?(conv.user_a===actor.id?conv.user_b:conv.user_a):undefined;
    await emit(c,[actor.id],'conversation.list-state',{conversationId:id,state:b.state,peerId});
   }
  });
  return {ok:true};
 }
 messageShape(r:Row):Message {let body=r.body,data={...r.data};if(r.type==='image'){const id=data.fileId||(body.match(/\/media\/([^?\/]+)/)?.[1]);if(id){body=mediaUrl(id,'chat');data={...data,fileId:id,url:body};}}
  if(r.type==='text'&&r.client_message_id?.startsWith('local-reply-'))body=cityLocalReplyText(r.sender_id,body);
  return {id:r.id,conversationId:r.conversation_id,senderId:r.sender_id,...(r.sender_name?{senderName:r.sender_name}:{}),clientMessageId:r.client_message_id,sequence:r.sequence,type:r.type,body,data,createdAt:r.created_at.toISOString()};
 }
 async friends(actor:Row):Promise<{items:Friend[]}>{
  const rows=await query(`SELECT u.*,f.message_id AS friendship_id FROM friend_requests f
   JOIN conversations v ON v.id=f.conversation_id AND v.kind='direct'
   JOIN users u ON u.id=CASE WHEN v.user_a=$1 THEN v.user_b ELSE v.user_a END
   WHERE (v.user_a=$1 OR v.user_b=$1) AND f.accepted_at IS NOT NULL AND u.active AND ${noBlock('$1','u.id')}
   ORDER BY lower(u.name),u.id`,[actor.id]);
  return {items:rows.map(row=>({...this.groupMember(row),friendshipId:row.friendship_id}))};
 }
 async removeFriend(actor:Row,friendshipId:string):Promise<{ok:true}>{
  return transaction(async c=>{
   // Serialize with requests for this private chat and scope the removal to this accepted card.
   const {rows:[conv]}=await c.query(`SELECT v.id,v.user_a,v.user_b,v.last_sequence FROM conversations v
    JOIN friend_requests f ON f.conversation_id=v.id
    WHERE f.message_id=$1 AND f.accepted_at IS NOT NULL AND v.kind='direct' AND (v.user_a=$2 OR v.user_b=$2)
    FOR UPDATE OF v`,[friendshipId,actor.id]);
   if(!conv)return {ok:true};
   const removed=await c.query(`DELETE FROM friend_requests WHERE conversation_id=$1 AND message_id=$2
    AND accepted_at IS NOT NULL`,[conv.id,friendshipId]);
   if(!removed.rowCount)return {ok:true};
   const {rows:[message]}=await c.query(`UPDATE messages SET body='挚友关系已解除 / Friendship ended',
    data=data||'{"friendshipEnded":true}'::jsonb WHERE id=$1 RETURNING *`,[friendshipId]);
   if(message.sequence===conv.last_sequence){
    await c.query("UPDATE conversations SET last_message='[friendship-ended]' WHERE id=$1",[conv.id]);
   }
   const participantIds=[conv.user_a,conv.user_b];
   await emit(c,participantIds,'friendship.changed',{conversationId:conv.id,participantIds,state:'removed',message:this.messageShape(message)});
   return {ok:true};
  });
 }
 async friendRequest(actor:Row,id:string):Promise<FriendRequestState>{
  const conv=await this.conversation(actor,id);
  assert(conv.kind==='direct',404,'NOT_FOUND','Conversation not found');
  const peer=conv.user_a===actor.id?conv.user_b:conv.user_a;
  const [request,contactable]=await Promise.all([
   one(friendRequestRow,[id]),
   one(`SELECT 1 FROM users u WHERE u.id=$2 AND u.active AND ${noBlock('$1','u.id')}`,[actor.id,peer]),
  ]);
  return {request:request?friendRequestShape(request):null,canInteract:!!actor.verified&&!!contactable,canCancelRequests:true};
 }
 async sendFriendRequest(actor:Row,id:string):Promise<FriendRequest>{
  return transaction(async c=>{
   const conv=await this.conversation(actor,id,c,true);
   assert(conv.kind==='direct',404,'NOT_FOUND','Conversation not found');
   const peer=conv.user_a===actor.id?conv.user_b:conv.user_a;
   await this.assertContactable(c,actor.id,peer);
   const {rows:[existing]}=await c.query(friendRequestRow,[id]);
   if(existing)return friendRequestShape(existing);

   const sequence=conv.last_sequence+1;
   const {rows:[message]}=await c.query(`INSERT INTO messages(conversation_id,sender_id,client_message_id,sequence,type,body)
    VALUES($1,$2,$3,$4,'friend-request','好友申请 / Friend request') RETURNING *`,[id,actor.id,`friend-request:${randomUUID()}`,sequence]);
   await c.query('INSERT INTO friend_requests(conversation_id,message_id) VALUES($1,$2)',[id,message.id]);
   await c.query("UPDATE conversations SET last_sequence=$2,last_message='[friend-request]',updated_at=now() WHERE id=$1",[id,sequence]);
   await emitDirectMessage(c,[actor.id,peer],this.messageShape(message));
   return {messageId:message.id,senderId:actor.id,acceptedAt:null};
  });
 }
 async acceptFriendRequest(actor:Row,id:string,messageId:string):Promise<FriendRequest>{
  return transaction(async c=>{
   const conv=await this.conversation(actor,id,c,true);
   assert(conv.kind==='direct',404,'NOT_FOUND','Conversation not found');
   const {rows:[request]}=await c.query(friendRequestRow,[id]);
   assert(request?.message_id===messageId,404,'NOT_FOUND','Friend request not found');
   const peer=conv.user_a===actor.id?conv.user_b:conv.user_a;
   assert(request.sender_id===peer,403,'FRIEND_REQUEST_RECIPIENT_ONLY','Only the recipient can accept this friend request');
   await this.assertContactable(c,actor.id,peer);
   if(request.accepted_at)return friendRequestShape(request);

   const {rows:[accepted]}=await c.query('UPDATE friend_requests SET accepted_at=now() WHERE conversation_id=$1 RETURNING accepted_at',[id]);
   const participantIds=[actor.id,peer];
   await emit(c,participantIds,'friendship.changed',{conversationId:id,participantIds});
   return friendRequestShape({...request,accepted_at:accepted.accepted_at});
  });
 }
 async cancelFriendRequest(actor:Row,id:string,messageId:string):Promise<Message>{
  return transaction(async c=>{
   const conv=await this.conversation(actor,id,c,true);
   assert(conv.kind==='direct',404,'NOT_FOUND','Conversation not found');
   const {rows:[message]}=await c.query(`SELECT * FROM messages WHERE conversation_id=$1 AND id=$2 AND type='friend-request'`,[id,messageId]);
   assert(message,404,'NOT_FOUND','Friend request not found');
   assert(message.sender_id===actor.id,403,'FRIEND_REQUEST_SENDER_ONLY','Only the sender can cancel this friend request');
   if(message.data.friendRequestCancelled===true)return this.messageShape(message);

   const {rows:[request]}=await c.query(friendRequestRow,[id]);
   assert(request?.message_id===messageId,404,'NOT_FOUND','Friend request not found');
   assert(!request.accepted_at,409,'FRIEND_REQUEST_ACCEPTED','This friend request has already been accepted');
   await c.query('DELETE FROM friend_requests WHERE conversation_id=$1 AND message_id=$2',[id,messageId]);
   const {rows:[cancelled]}=await c.query(`UPDATE messages SET body='好友申请已取消 / Friend request cancelled',
    data=data||'{"friendRequestCancelled":true}'::jsonb WHERE id=$1 RETURNING *`,[messageId]);
   if(message.sequence===conv.last_sequence){
    await c.query("UPDATE conversations SET last_message='[friend-request-cancelled]' WHERE id=$1",[id]);
   }
   const updated=this.messageShape(cancelled);
   await emit(c,[conv.user_a,conv.user_b],'friendship.changed',{conversationId:id,message:updated});
   return updated;
  });
 }
 async messages(actor:Row,id:string,q:Record<string,any>):Promise<any>{
  const conv=await this.conversation(actor,id);
  const after=q.after!==undefined?Number(q.after):null,before=q.before!==undefined?Number(q.before):q.cursor!==undefined?Number(q.cursor):null;
  assert((after===null||Number.isSafeInteger(after)&&after>=0&&after<=2147483647)&&(before===null||Number.isSafeInteger(before)&&before>0&&before<=2147483647),400,'INVALID_CURSOR','Invalid message cursor');
  const sender=conv.kind==='group'?',u.name AS sender_name':'';
  const join=conv.kind==='group'?'JOIN users u ON u.id=m.sender_id':'';
  const rows=await query(`SELECT m.*${sender} FROM messages m ${join} WHERE m.conversation_id=$1 AND ($2::int IS NULL OR m.sequence>$2)
   AND ($3::int IS NULL OR m.sequence<$3) ORDER BY m.sequence ${after!==null?'ASC':'DESC'} LIMIT 101`,[id,after,before]);
  const page=rows.slice(0,100);
  if(after===null)page.reverse();
  const peer=conv.kind==='group'?null:conv.user_a===actor.id?conv.user_b:conv.user_a;
  const receipt=peer&&await one('SELECT sequence FROM read_positions WHERE conversation_id=$1 AND user_id=$2',[id,peer]);
  return {items:page.map(r=>this.messageShape(r)),nextCursor:rows.length>100?String(after!==null?page.at(-1)!.sequence:page[0].sequence):null,
   ...(peer?{peerReadSequence:receipt?receipt.sequence:0}:{})};
 }
 async sendMessage(actor:Row,id:string,input:unknown):Promise<any>{
  const b=parse(z.object({clientMessageId:text(150),type:z.enum(['text','image','contact','place','package','trip']),body:z.string().max(15000),data:z.record(z.unknown()).default({})}),input);
  assert(b.body.trim()||Object.keys(b.data).length,400,'EMPTY_MESSAGE','Message is empty');assert(JSON.stringify(b.data).length<=20000,400,'MESSAGE_TOO_LARGE','Message metadata is too large');
  return transaction(async c=>{
   const conv=await this.conversation(actor,id,c,true);
   const group=conv.kind==='group';
   if(group){
    assert(b.type==='text'&&b.body.trim()&&Object.keys(b.data).length===0,400,'GROUP_TEXT_ONLY','Groups support text messages only');
   }else{
    const peer=conv.user_a===actor.id?conv.user_b:conv.user_a;
    await this.assertContactable(c,actor.id,peer);
   }
   // Older image clients inferred the file ID from the body instead of sending it in data.
   const fileId=b.type==='image'?
    (typeof b.data.fileId==='string'?b.data.fileId:b.body.match(/\/media\/([^?\/]+)/)?.[1]):undefined;
   if(fileId)b.data.fileId=fileId;
   const data=JSON.stringify(b.data);
   const {rows:[existing]}=await c.query(`SELECT m.*, m.type=$3 AND m.body=$4 AND m.data=$5::jsonb AS same_payload
    FROM messages m WHERE m.sender_id=$1 AND m.client_message_id=$2`,[actor.id,b.clientMessageId,b.type,b.body,data]);
   if(existing){
    assert(existing.conversation_id===id&&existing.same_payload,409,'MESSAGE_ID_CONFLICT','This message identifier was used with a different conversation or content');
    return this.messageShape(group?{...existing,sender_name:actor.name}:existing);
   }
   assert(b.type!=='contact',400,'CONTACT_MESSAGE_NOT_ALLOWED','Contact cards can no longer be sent');
   assert(b.type!=='trip',400,'TRIP_MESSAGE_NOT_ALLOWED','Trip cards can no longer be sent');
   if(b.type==='image')assert(fileId&&(await c.query("SELECT 1 FROM files WHERE id=$1 AND user_id=$2 AND purpose IN ('public','chat')",[fileId,actor.id])).rowCount,400,'INVALID_FILE','Image must be your upload');
   if(b.type==='package'){
    assert(shapes.canOfferServices(actor),403,'VERIFICATION_REQUIRED','Service approval is required to share packages');
    const packageId=b.data.packageId;
    assert(typeof packageId==='string'&&(await c.query("SELECT 1 FROM packages WHERE id=$1 AND user_id=$2 AND status='published'",[packageId,actor.id])).rowCount,
     400,'INVALID_PACKAGE','Choose one of your published packages');
   }
   const sequence=conv.last_sequence+1;
   const r=(await c.query('INSERT INTO messages(conversation_id,sender_id,client_message_id,sequence,type,body,data) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(sender_id,client_message_id) DO NOTHING RETURNING *',[id,actor.id,b.clientMessageId,sequence,b.type,b.body,data])).rows[0];
   assert(r,409,'MESSAGE_ID_CONFLICT','This message identifier was used in a different conversation');
   await c.query('UPDATE conversations SET last_sequence=$2,last_message=$3,updated_at=now() WHERE id=$1',[id,sequence,b.type==='text'?b.body.slice(0,200):`[${b.type}] ${b.body.slice(0,120)}`]);
   const message=this.messageShape(group?{...r,sender_name:actor.name}:r);
   if(group)await emit(c,await this.activeGroupMemberIds(id,c),'group.message.created',{conversationId:id,sequence});
   else {
    const participants=[conv.user_a,conv.user_b];
    await emitDirectMessage(c,participants,message);
    const peer=conv.user_a===actor.id?conv.user_b:conv.user_a;
    const persona=localPersonaIndex(peer);
    if(b.type==='text'&&persona!==null){
     const {rows:[city]}=await c.query("SELECT p.name FROM users u JOIN places p ON p.id=u.city_ids[1] WHERE u.id=$1 AND p.kind='city'",[peer]);
     if(city){
      const body=localReply(persona,city.name,b.body);
      const {rows:[reply]}=await c.query(`INSERT INTO messages(conversation_id,sender_id,client_message_id,sequence,type,body)
       VALUES($1,$2,$3,$4,'text',$5) RETURNING *`,[id,peer,'local-reply-'+r.id,sequence+1,body]);
      await c.query('UPDATE conversations SET last_sequence=$2,last_message=$3 WHERE id=$1',[id,reply.sequence,body.slice(0,200)]);
      await emitDirectMessage(c,participants,this.messageShape(reply));
     }
    }
   }
   return message;
  });
 }
 async read(actor:Row,id:string,input:unknown):Promise<{ok:true}>{
  const b=parse(z.object({sequence:z.number().int().nonnegative()}),input);
  await transaction(async c=>{
   const conv=await this.conversation(actor,id,c,true);
   assert(b.sequence<=conv.last_sequence,400,'INVALID_SEQUENCE','Read position exceeds message history');
   const position=await c.query(`INSERT INTO read_positions(conversation_id,user_id,sequence) VALUES($1,$2,$3)
    ON CONFLICT(conversation_id,user_id) DO UPDATE SET sequence=EXCLUDED.sequence
    WHERE read_positions.sequence<EXCLUDED.sequence`,[id,actor.id,b.sequence]);
   const data={conversationId:id,userId:actor.id,sequence:b.sequence};
   if(!position.rowCount)return;
   if(conv.kind!=='group')await emit(c,[conv.user_a,conv.user_b],'conversation.read',data);
   else await emit(c,[actor.id],'group.read',data);
  });
  return {ok:true};
 }
 private async assertContactable(c:PoolClient,userId:string,peer:string){
  assert(!await this.blocked(userId,peer,c),403,'BLOCKED','This conversation is blocked');
  assert((await c.query('SELECT 1 FROM users WHERE id=$1 AND active',[peer])).rowCount,403,'PEER_UNAVAILABLE','This account is unavailable');
 }
 async blocks(actor:Row):Promise<{items:ConversationMember[]}> {
  const rows=await query(`SELECT u.id,u.name,u.avatar,u.bio FROM blocks b
   JOIN users u ON u.id=b.blocked_id WHERE b.user_id=$1 ORDER BY lower(u.name),u.id`,[actor.id]);
  return {items:rows.map(row=>this.groupMember(row))};
 }
 async blockStatus(actor:Row,id:string){
  return {blockedByMe:!!await one('SELECT 1 FROM blocks WHERE user_id=$1 AND blocked_id=$2',[actor.id,id])};
 }
 async block(actor:Row,id:string,add:boolean):Promise<any>{
  assert(id!==actor.id,400,'INVALID_PEER','Cannot block yourself');
  await transaction(async c=>{
   assert((await c.query('SELECT id FROM users WHERE id=$1',[id])).rowCount,404,'NOT_FOUND','User not found');
   const change=add?await c.query('INSERT INTO blocks(user_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[actor.id,id]):
    await c.query('DELETE FROM blocks WHERE user_id=$1 AND blocked_id=$2',[actor.id,id]);
   if(change.rowCount){
    const viewers=[actor.id,id];
    await emit(c,viewers,'activity.changed',{});
    await emit(c,viewers,'people-feed.changed',{});
   }
  });
  return {ok:true};
 }
 async report(actor:Row,input:unknown):Promise<any>{
  const b=parse(z.object({targetType:z.enum(['user','post','message']),targetId:text(100),reason:text(4000),requestId:creationRequestId}),input);
  return transaction(async c=>{
   const claim=await reserveCreation(c,actor,'report',b.requestId,[b.targetType,b.targetId,b.reason]);
   if(!claim.created){
    const {rows:[row]}=await c.query('SELECT id,status FROM reports WHERE id=$1 AND reporter_id=$2',[claim.id,actor.id]);
    assert(row,404,'NOT_FOUND','Report not found');
    return row;
   }
   let evidence:Record<string,unknown>={};
   if(b.targetType==='message'){
    const {rows:[m]}=await c.query('SELECT * FROM messages WHERE id=$1',[b.targetId]);
    assert(m,404,'NOT_FOUND','Message not found');
    await this.conversation(actor,m.conversation_id,c,true);
    const message=this.messageShape(m);
    evidence={message:message.type==='image'?{...message,body:'',data:{fileId:message.data?.fileId}}:message};
   }else if(b.targetType==='post'){
    const {id,userId,cityId,title,body,images,createdAt,editedAt}=await this.post(actor,b.targetId,c);
    evidence={post:{id,userId,cityId,title,body,images,createdAt,editedAt}};
   }else assert((await c.query('SELECT 1 FROM users WHERE id=$1',[b.targetId])).rowCount,404,'NOT_FOUND','User not found');
   const {rows:[row]}=await c.query('INSERT INTO reports(id,reporter_id,target_type,target_id,reason,evidence) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,status',
    [claim.id,actor.id,b.targetType,b.targetId,b.reason,JSON.stringify(evidence)]);
   return row;
  });
 }
 async adminList(kind:string,q:Record<string,any>={}):Promise<any>{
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
   const items=(await this.verificationShapes(page)).map((item,index)=>({...item,email:page[index].email,userName:page[index].user_name}));
   return {items,nextCursor};
  }
  if(kind==='places')return {items:(await query('SELECT * FROM places ORDER BY kind,id LIMIT 500')).map(shapes.place)};
  if(kind==='posts'){const rows=await query('SELECT p.*,row_to_json(u) AS author FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 200');return {items:rows.map(r=>({id:r.id,userId:r.user_id,cityId:r.city_id,title:r.title,body:r.body,images:r.images,hidden:r.hidden||!!r.deleted_at,deletedAt:r.deleted_at?.toISOString()??null,author:shapes.user(r.author),createdAt:r.created_at.toISOString()}))};}
  if(kind==='reports'){
   const status=parse(z.enum(['open','resolved','dismissed']).optional(),q.status);
   const [time,id]=readTimeCursor(q.cursor,'report');
   const rows=await query(`SELECT r.id,r.reporter_id AS "reporterId",r.target_type AS "targetType",r.target_id AS "targetId",
    r.reason,r.evidence,r.status,r.resolution,r.decision,r.created_at AS "createdAt",COALESCE(m.type='image',false) AS "hasMedia",
    to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM reports r LEFT JOIN messages m ON r.target_type='message' AND r.target_id=m.id
    WHERE ($1::text IS NULL OR r.status=$1) AND ($2::timestamptz IS NULL OR (r.created_at,r.id)<($2::timestamptz,$3::text))
    ORDER BY r.created_at DESC,r.id DESC LIMIT $4`,[status??null,time,id,moderationPageSize+1]);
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
 async audit(c:PoolClient,actor:Row,action:string,id:string,reason:string):Promise<void>{await c.query('INSERT INTO audit(actor_id,action,target_id,reason) VALUES($1,$2,$3,$4)',[actor.id,action,id,reason]);}
 async savePlace(actor:Row,input:unknown,id?:string):Promise<any>{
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
   await this.audit(c,actor,existing?'place.update':'place.create',placeId,`${b.kind}: ${b.name.en}`);return shapes.place(row);
  });
 }
 async decideVerification(actor:Row,id:string,input:unknown):Promise<any>{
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
   await this.audit(c,actor,`verification.${b.status}`,id,b.reason);
  });
  return {ok:true};
 }
 private async changeUserStatus(c:PoolClient,actor:Row,id:string,action:'suspend'|'restore',reason:string){
  assert(id!==actor.id,400,'INVALID_ACTION','Cannot moderate your own administrator account');
  const result=await c.query("UPDATE users SET active=$2 WHERE id=$1 AND email<>('retired:' || id) RETURNING id",[id,action==='restore']);
  assert(result.rowCount,404,'NOT_FOUND','User not found');
  if(action==='suspend'){
   await c.query('UPDATE sessions SET revoked=true WHERE user_id=$1',[id]);
   await emit(c,[id],'session.revoked',{all:true});
  }
  await this.audit(c,actor,`user.${action}`,id,reason);
 }
 async adminUser(actor:Row,id:string,input:unknown):Promise<{ok:true}>{
  const b=parse(z.object({action:z.enum(['suspend','restore']),reason:text(2000)}),input);
  await transaction(c=>this.changeUserStatus(c,actor,id,b.action,b.reason));
  return {ok:true};
 }
 private async changePostVisibility(c:PoolClient,actor:Row,id:string,action:'hide'|'restore',reason:string){
  const result=await c.query('UPDATE posts SET hidden=$2 WHERE id=$1 AND deleted_at IS NULL RETURNING id',[id,action==='hide']);
  assert(result.rowCount,404,'NOT_FOUND','Post not found');
  await this.audit(c,actor,`post.${action}`,id,reason);
  const {rows}=await c.query('SELECT DISTINCT recipient_id FROM user_activity WHERE post_id=$1',[id]);
  if(rows.length)await emit(c,rows.map(row=>row.recipient_id),'activity.changed',{});
 }
 async adminPost(actor:Row,id:string,input:unknown):Promise<{ok:true}>{
  const b=parse(z.object({action:z.enum(['hide','restore']),reason:text(2000)}),input);
  await transaction(c=>this.changePostVisibility(c,actor,id,b.action,b.reason));
  return {ok:true};
 }
 async resolveReport(actor:Row,id:string,input:unknown):Promise<{ok:true}>{
  const b=parse(z.object({action:reportActions,reason:text(2000)}).strict(),input);
  await transaction(async c=>{
   const {rows:[report]}=await c.query('SELECT target_type,target_id,decision,resolution FROM reports WHERE id=$1 FOR UPDATE',[id]);
   assert(report,404,'NOT_FOUND','Report not found');
   const resolution=`${b.action}: ${b.reason}`;
   if(report.decision){
    assert(report.decision===b.action&&report.resolution===resolution,409,'REPORT_ALREADY_RESOLVED','This report already has a decision');
    return;
   }
   if(b.action==='hide'){
    assert(report.target_type==='post',400,'INVALID_REPORT_ACTION','This target cannot be hidden');
    const {rows:[target]}=await c.query('SELECT deleted_at FROM posts WHERE id=$1 FOR UPDATE',[report.target_id]);
    assert(target,404,'NOT_FOUND','Post not found');
    if(!target.deleted_at)await this.changePostVisibility(c,actor,report.target_id,'hide',b.reason);
   }else if(b.action==='suspend'){
    assert(canSuspendReportTarget(report.target_type),400,'INVALID_REPORT_ACTION','No single account can be suspended for this target');
    let targetId=report.target_id;
    if(report.target_type!=='user'){
     const sql=report.target_type==='post'?'SELECT user_id FROM posts WHERE id=$1':
       'SELECT sender_id AS user_id FROM messages WHERE id=$1';
     const {rows:[target]}=await c.query(sql,[report.target_id]);
     assert(target,404,'NOT_FOUND','Report target not found');
     targetId=target.user_id;
    }
    await this.changeUserStatus(c,actor,targetId,'suspend',b.reason);
   }
   await c.query("UPDATE reports SET status='resolved',decision=$2,resolution=$3 WHERE id=$1",[id,b.action,resolution]);
   await this.audit(c,actor,`report.${b.action}`,id,b.reason);
  });
  return {ok:true};
 }
}
