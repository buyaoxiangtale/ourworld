import type {PoolClient} from 'pg';
import {z} from 'zod';
import {
 TRANSLATION_LOCALES, TranslationError, type Post, type PostComment,
 type PostCommentsPage, type PostCommentTranslation, type StoryTranslation,
} from '@yotrip/contracts';
import {noBlock,recordActivity,removeTargetActivity,retractActivity} from './activity.js';
import {audit} from './audit.js';
import {config} from './config.js';
import {creationRequestId,reserveCreation} from './creation-requests.js';
import {one,query,transaction,type Row} from './db.js';
import {storyImagePreviews} from './image-previews.js';
import {mediaUrl} from './infrastructure.js';
import {checkText,heldMedia,moderated,regionalVisibility,screenText} from './moderation.js';
import {translateCommentText,translatePostText} from './on-demand-translations.js';
import {cataloguePhoto,checkUploads} from './photo-uploads.js';
import {upgradeSeedPhoto} from './photography.js';
import {readTimeCursor,text,url} from './request-fields.js';
import {ApiError,assert,parse} from './security.js';
import * as shapes from './shapes.js';
import {submitStory} from './story-review.js';

const storyFields=z.object({cityId:text(100),title:text(160),body:text(15000),images:z.array(url).max(9),videoFileId:z.string().uuid().nullable().optional()});
async function validateStoryMedia(c:PoolClient,userId:string,images:string[],videoFileId:string|null|undefined){
 if(!videoFileId)return checkUploads(c,userId,images);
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

export const visiblePost=(viewer:string)=>`NOT p.hidden AND (p.user_id=${viewer} OR NOT ${heldMedia}) AND ${regionalVisibility()} AND p.deleted_at IS NULL AND u.active AND ${noBlock(viewer,'p.user_id')}`;
export const visibleComment=(viewer:string)=>`NOT c.hidden AND c.deleted_at IS NULL AND a.active AND ${noBlock(viewer,'c.user_id')}`;

const postColumns=(viewer:string)=>`p.*, ${heldMedia} AS media_held, row_to_json(u) AS author,
 (SELECT count(*)::int FROM post_likes l WHERE l.post_id=p.id) AS likes,
 (SELECT count(*)::int FROM post_saves s WHERE s.post_id=p.id) AS saves,
 EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id=p.id AND l.user_id=${viewer}) AS liked,
 EXISTS(SELECT 1 FROM post_saves s WHERE s.post_id=p.id AND s.user_id=${viewer}) AS saved`;
function storyPost(r:Row):Post {
 const images:string[]=/^(seed-post-|story-demo-)/.test(r.id)?(r.images||[]).map((value:string)=>upgradeSeedPhoto(value)):r.images;
 return {id:r.id,userId:r.user_id,author:shapes.user(r.author),cityId:r.city_id,title:r.title,body:r.body,
  ...(r.media_held&&{mediaHeld:true}),images,imagePreviews:storyImagePreviews(images,config.publicBase),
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

export class StoryService {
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
 async createPost(actor:Row,input:unknown) {
  const {requestId,...b}=parse(storyFields.extend({images:storyFields.shape.images.default([]),requestId:creationRequestId}),input);
  return transaction(async c=>{
   const {id,created}=await reserveCreation(c,actor,'post',requestId,b);
   if(!created){
    const {rows:[review]}=await c.query(`SELECT id,status FROM moderation_cases WHERE owner_id=$1 AND kind='post'
     AND target_id=$2 AND evidence->>'edit'='false'`,[actor.id,id]);
    assert(review,409,'CREATION_REQUEST_CONFLICT','This request has already been processed');
    return {id,reviewId:review.id,reviewStatus:review.status};
   }
   await validateStoryMedia(c,actor.id,b.images,b.videoFileId);
   return submitStory(c,actor.id,id,false,b,screenText([b.title,b.body].join('\n')));
  });
 }
 async editPost(actor:Row,id:string,input:unknown) {
  const images=z.array(url.or(z.string().regex(cataloguePhoto))).max(9);
  const b=parse(storyFields.extend({images}).partial().strict().refine(value=>Object.keys(value).length>0,'Provide a field to edit'),input);
  return transaction(async c=>{
   const {rows:[current]}=await c.query(`SELECT city_id,title,body,images,video_file_id FROM posts
    WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL AND NOT hidden FOR UPDATE`,[id,actor.id]);
   assert(current,404,'NOT_FOUND','Post not found');
   const story={cityId:b.cityId??current.city_id,title:b.title??current.title,body:b.body??current.body,
    images:b.images??current.images,videoFileId:b.videoFileId===undefined?current.video_file_id:b.videoFileId};
   await validateStoryMedia(c,actor.id,story.images,story.videoFileId);
   return submitStory(c,actor.id,id,true,story,screenText([story.title,story.body].join('\n')));
  });
 }
 async deletePost(actor:Row,id:string):Promise<{ok:true}> {
  await transaction(async c=>{
   await c.query('SELECT id FROM posts WHERE id=$1 AND user_id=$2 FOR UPDATE',[id,actor.id]);
   const withdrawn=await c.query(`UPDATE moderation_cases SET status='superseded',updated_at=now() WHERE owner_id=$2
    AND kind='post' AND target_id=$1 AND evidence ? 'story' AND status IN ('pending','rejected','appealed')`,[id,actor.id]);
   const result=await c.query('UPDATE posts SET deleted_at=now() WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL',[id,actor.id]);
   if(result.rowCount||withdrawn.rowCount){
    await audit(c,actor,'post.delete',id,'Deleted by the author');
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
  return moderated(async c=>{
   const claim=await reserveCreation(c,actor,'comment',b.requestId,parentId===undefined?[id,b.body]:[id,b.body,parentId]);
   let recipient=await this.lockVisiblePost(c,actor,id);
   if(claim.created&&parentId!==undefined){
    const {rows:[parent]}=await c.query(`SELECT c.user_id FROM comments c JOIN users a ON a.id=c.user_id
     WHERE c.id=$1 AND c.post_id=$2 AND ${visibleComment('$3')}`,[parentId,id,actor.id]);
    assert(parent,404,'NOT_FOUND','Comment not found');
    recipient=parent.user_id;
   }
   if(claim.created)await checkText(c,actor.id,'comment',[b.body],JSON.stringify([id,parentId]));
   const result=claim.created?
    await c.query('INSERT INTO comments(id,post_id,user_id,body,parent_comment_id) VALUES($1,$2,$3,$4,$5) RETURNING *,0 AS likes,false AS liked',
     [claim.id,id,actor.id,b.body,parentId??null]):
    await c.query(`SELECT c.*,${commentReactions('$3')} FROM comments c
      WHERE c.id=$1 AND c.post_id=$2 AND c.user_id=$3 AND NOT c.hidden AND c.deleted_at IS NULL`,[claim.id,id,actor.id]);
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
    await audit(c,actor,'comment.delete',commentId,'Deleted by the author');
    await removeTargetActivity(c,'comment_id',commentId);
   }
   else assert((await c.query('SELECT 1 FROM comments WHERE id=$1 AND post_id=$2 AND user_id=$3 AND deleted_at IS NOT NULL',args)).rowCount,404,'NOT_FOUND','Comment not found');
  });
  return {ok:true};
 }
}
