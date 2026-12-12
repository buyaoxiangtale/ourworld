import {audit} from './audit.js';
import {regionalVisibility} from './moderation.js';
import sharp from 'sharp';
import {noBlock} from './activity.js';
import { Redis } from 'ioredis';
import { UPLOAD_MAX_BYTES } from '@yotrip/contracts';
import { Queue } from 'bullmq';
import { S3Client, HeadBucketCommand, CreateBucketCommand, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { config, publicMediaUrl, requireSecret } from './config.js';
import { assert } from './security.js';
import { one, pool, transaction, type Row } from './db.js';
import {makeImagePreview, imagePreviewSize, type ImagePreviewSize} from './image-previews.js';
import {isMp4Video,videoBytes} from './story-video.js';

export const redis = new Redis(config.redisUrl,{lazyConnect:true,maxRetriesPerRequest:1,retryStrategy:times=>Math.min(times*250,3000)});
redis.on('error',()=>{});
export const queueConnection = new Redis(config.redisUrl,{maxRetriesPerRequest:null,lazyConnect:true});
queueConnection.on('error',()=>{});
export const MAIL_QUEUE_NAME=`${config.stateNamespace}-mail`;
export const LAYOUT_QUEUE_NAME=`${config.stateNamespace}-layout`;
export const mailTasks = new Queue(MAIL_QUEUE_NAME,{connection:queueConnection});
export const layoutTasks = new Queue(LAYOUT_QUEUE_NAME,{connection:queueConnection});
export const s3 = new S3Client({endpoint:config.s3Endpoint,region:process.env.S3_REGION||'us-east-1',forcePathStyle:true,credentials:{accessKeyId:config.s3Access,secretAccessKey:config.s3Secret}});

export async function initStorage():Promise<void> {
 try { await s3.send(new HeadBucketCommand({Bucket:config.s3Bucket})); }
 catch { try { await s3.send(new CreateBucketCommand({Bucket:config.s3Bucket})); } catch(error:any) { if(!['BucketAlreadyExists','BucketAlreadyOwnedByYou'].includes(error.name)) throw error; } }
}

export async function limit(key:string,max:number,seconds:number):Promise<void> {
 // Fail closed on Redis failure: per-instance counters would allow abusive requests to bypass shared limits.
 const count=await redis.eval("local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n",1,`limit:${key}`,seconds) as number;
 assert(count<=max,429,'RATE_LIMITED','Too many requests. Please try again later.');
}

export function mediaUrl(id:string,purpose='public'):string {
 const base=publicMediaUrl(id);
 if(purpose==='public'||purpose==='verification'||purpose==='credential'||purpose==='story-video') return base;
 const expires=Math.floor(Date.now()/1000)+900;
 const sig=createHmac('sha256',requireSecret()).update(`${id}:${expires}`).digest('base64url');
 return `${base}?expires=${expires}&sig=${sig}`;
}
export function validMediaSignature(id:string,expires:unknown,sig:unknown):boolean {
 if(typeof expires!=='string'||typeof sig!=='string'||!/^\d+$/.test(expires)||Number(expires)<Date.now()/1000||Number(expires)>Date.now()/1000+901) return false;
 const expected=Buffer.from(createHmac('sha256',requireSecret()).update(`${id}:${expires}`).digest('base64url'));
 const actual=Buffer.from(sig);return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
export async function uploadFile(actor:Row,bytes:Buffer,mime:string,purpose:string):Promise<{id:string;url:string;reviewPending?:boolean}> {
 assert(['public','chat','credential','story-video'].includes(purpose),400,'INVALID_PURPOSE','Invalid upload purpose');
 assert(bytes.length>0&&bytes.length<=UPLOAD_MAX_BYTES,400,'INVALID_FILE','File must be between 1 byte and 10 MB');
 if(purpose==='story-video'){
  assert(mime==='video/mp4'&&isMp4Video(bytes),400,'INVALID_VIDEO','Choose an MP4 video');
 }else{
  const isImage =
   (mime==='image/jpeg' && bytes[0]===0xff && bytes[1]===0xd8) ||
   (mime==='image/png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
   (mime==='image/webp' && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP');
  assert(isImage,400,'INVALID_FILE','Choose a JPEG, PNG or WebP image');
 }
 if(purpose==='credential'){
  // Decode only the image, discard location metadata and any extra frames.
  const image=await sharp(bytes,{limitInputPixels:64_000_000}).rotate()
   .resize(3200,3200,{fit:'inside',withoutEnlargement:true}).webp({quality:91}).toBuffer().catch(()=>null);
  assert(image&&image.length<=UPLOAD_MAX_BYTES,400,'INVALID_FILE','Choose a valid credential photo');
  bytes=image;
  mime='image/webp';
 }
 const id=randomUUID(),key=`${purpose}/${actor.id}/${id}`;
 await s3.send(new PutObjectCommand({Bucket:config.s3Bucket,Key:key,Body:bytes,ContentType:mime}));
 const reviewPending=purpose!=='chat';
 await transaction(async c=>{
  await c.query('INSERT INTO files(id,user_id,storage_key,mime,size,purpose) VALUES($1,$2,$3,$4,$5,$6)',[id,actor.id,key,mime,bytes.length,purpose]);
  if(reviewPending)await c.query(`INSERT INTO moderation_cases(owner_id,kind,target_id,category,evidence)
   VALUES($1,'media',$2,$3,$4)`,[actor.id,id,purpose,JSON.stringify({mime,size:bytes.length})]);
 });
 return {id,url:mediaUrl(id,purpose),...(reviewPending&&{reviewPending})};
}
type MediaResponse={body:any;mime:string;private:boolean;preview?:boolean;video?:{status:200|206|416;length:number;range?:string}};
export async function readMedia(id:string,actor:Row|undefined,q:Record<string,unknown>,range?:string):Promise<MediaResponse> {
 const file=await one(`SELECT f.* FROM files f JOIN users u ON u.id=f.user_id
  WHERE f.id=$1 AND (f.purpose NOT IN ('public','story-video') OR (u.active AND NOT EXISTS (
   SELECT 1 FROM posts p WHERE p.user_id=f.user_id AND (p.hidden OR NOT (${regionalVisibility()}) OR
     (p.deleted_at IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM posts live WHERE live.user_id=f.user_id AND live.deleted_at IS NULL
        AND cardinality(live.upload_ids)>0 AND live.upload_ids @> ARRAY[f.id])))
    AND cardinality(p.upload_ids)>0 AND p.upload_ids @> ARRAY[f.id]
  )))
  AND NOT EXISTS(SELECT 1 FROM moderation_cases mc WHERE mc.kind='media' AND mc.target_id=f.id AND mc.status<>'approved')
  AND (f.purpose<>'story-video' OR (u.active AND EXISTS (
   SELECT 1 FROM posts p WHERE p.video_file_id=f.id AND NOT p.hidden AND ${regionalVisibility()} AND p.deleted_at IS NULL
  )))`,[id]);assert(file,404,'NOT_FOUND','File not found');
 if(file.purpose==='story-video'){
  const bytes=videoBytes(range,file.size);
  if(bytes===null)return {body:null,mime:file.mime,private:true,video:{status:416,length:0,range:`bytes */${file.size}`}};
  const object=await s3.send(new GetObjectCommand({Bucket:config.s3Bucket,Key:file.storage_key,
   ...(bytes&&{Range:`bytes=${bytes.start}-${bytes.end}`})}));
  return {body:object.Body,mime:file.mime,private:true,video:{status:bytes?206:200,length:object.ContentLength??file.size,range:object.ContentRange}};
 }
 if(file.purpose==='credential'){
  assert(actor,401,'UNAUTHORIZED','Sign in to view credentials');
  const shared=await one(`SELECT 1 FROM users u WHERE u.id=$1 AND u.active AND u.credential_photo_id=$2
   AND u.provider_status='approved' AND u.account_type IN ('guide','agency') AND ${noBlock('$3','u.id')}`,
   [file.user_id,file.id,actor.id]);
  assert(shared,404,'NOT_FOUND','Credential photo unavailable');
  return streamMedia(file,true);
 }
 const privileged=actor&&(actor.id===file.user_id||(actor.role==='admin'&&file.purpose==='verification'));
 assert(file.purpose==='public'||privileged||(file.purpose==='chat'&&validMediaSignature(id,q.expires,q.sig)),403,'FORBIDDEN','Private file access denied');
 return streamMedia(file,file.purpose!=='public',imagePreviewSize(q.preview));
}
export async function reviewFile(id:string,actor:Row,fileId?:unknown){
 assert(fileId===undefined||typeof fileId==='string',400,'INVALID_FILE','Invalid attachment');
 const file=await one(`SELECT f.* FROM moderation_cases mc JOIN files f ON f.user_id=mc.owner_id
  AND f.id=coalesce($3::text,mc.target_id)
  WHERE mc.id=$1 AND mc.status IN ('pending','appealed') AND mc.owner_id<>$2 AND mc.reviewer_id IS DISTINCT FROM $2
  AND ((mc.kind='media' AND $3 IS NULL AND f.purpose IN ('public','credential','story-video'))
    OR (mc.kind='post' AND mc.evidence->'uploadIds' ? f.id AND f.purpose IN ('public','story-video')))`,[id,actor.id,fileId]);
 assert(file,404,'NOT_FOUND','Review media unavailable');
 await audit(pool,actor,'safety.view',id,'Review media accessed: '+file.id);
 return streamMedia(file,true);
}
export async function readReportedMedia(reportId:string){
 const file=await one(`SELECT f.* FROM reports r JOIN messages m ON r.target_type='message' AND r.target_id=m.id
  JOIN files f ON f.id=COALESCE(m.data->>'fileId',substring(m.body FROM '/media/([^?/]+)'))
   AND f.user_id=m.sender_id AND f.purpose IN ('chat','public')
  WHERE r.id=$1 AND m.type='image'`,[reportId]);
 assert(file,404,'NOT_FOUND','Report image not found');
 return streamMedia(file,true);
}
async function streamMedia(file:Row,isPrivate:boolean,preview?:ImagePreviewSize){
 const load=()=>s3.send(new GetObjectCommand({Bucket:config.s3Bucket,Key:file.storage_key}));
 if(!isPrivate&&preview&&file.mime.startsWith('image/')){
  const output=await makeImagePreview(`upload:${file.id}`,preview,file.mime,async()=>{
   const {Body}=await load();
   assert(Body,404,'NOT_FOUND','File not found');
   return Buffer.from(await Body.transformToByteArray());
  });
  if(output)return {...output,private:false,preview:true};
 }
 const object=await load();
 return {body:object.Body,mime:file.mime,private:isPrivate};
}
export async function sendMail(to:string,subject:string,text:string):Promise<void> {
 await mailTasks.add('mail',{to,subject,text},{attempts:4,backoff:{type:'exponential',delay:1500},removeOnComplete:true,removeOnFail:true});
}
