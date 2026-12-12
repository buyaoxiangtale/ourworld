import * as management from './admin.js';
import {withMarket,reviewQueue,safetyHistory,decide,appeal,restrictRegions} from './moderation.js';
import type { FastifyInstance, FastifyRequest, FastifyReply, HTTPMethods } from 'fastify';
import { STORY_VIDEO_MAX_BYTES, TRANSLATION_LOCALES } from '@yotrip/contracts';
import { z } from 'zod';
import { latestVerification, shareCredential } from './credentials.js';
import { getPlace, listPlaces } from './place-queries.js';
import { AppService } from './service.js';
import {activityCounts,activityPage,readActivity} from './activity.js';
import { query, one } from './db.js';
import { ApiError, assert, parse } from './security.js';
import { limit, uploadFile, readMedia, reviewFile, readReportedMedia, redis, s3 } from './infrastructure.js';
import { HeadBucketCommand } from '@aws-sdk/client-s3';
import { config } from './config.js';
import { getDraft, omitReviewBlocks, saveDraft, publishProfile, createLayoutJob, applyJob } from './profile-layout.js';
import { job as jobShape } from './shapes.js';
import type { Row } from './db.js';
import { registerSeedAssets } from './seed-assets.js';
import { registerPhotography } from './photography.js';

type Request=FastifyRequest & {actor?:Row};
const body=(r:Request):any=>r.body??{};
const params=(r:Request):Record<string,string>=>r.params as Record<string,string>;
const qs=(r:Request):Record<string,any>=>(r.query??{}) as Record<string,any>;
const actor=(r:Request):Row=>r.actor!;
const revisionSchema=z.object({revision:z.number().int().positive()});

export function registerRoutes(server:FastifyInstance,s:AppService):void {
 registerPhotography(server);
 const add=(method:HTTPMethods|HTTPMethods[],path:string,level:'none'|'optional'|'user'|'verified'|'admin',handler:(r:Request,reply:FastifyReply)=>Promise<any>|any,rate?:[number,number])=>{
  server.route({method,url:`/api/v1${path}`,handler:async (raw,reply)=>{
   if(path.startsWith('/admin/')||path==='/safety'||path.startsWith('/posts')||path.startsWith('/users/'))reply.header('Cache-Control','private, no-store');
   const r=raw as Request;const auth=r.headers.authorization;
   if(level!=='none'&&auth?.startsWith('Bearer '))r.actor=await s.authenticate(auth.slice(7));
   else if(!['none','optional'].includes(level))throw new ApiError(401,'UNAUTHORIZED','Please sign in');
   if(r.actor&&!r.actor.birth_date&&!(method==='GET'&&path==='/me')&&
      !['/me/birth-date','/me/email/code','/me/email/verify','/me/closure/code','/me/closure'].includes(path)){
    throw new ApiError(403,'BIRTH_DATE_REQUIRED','Confirm your date of birth first');
   }
   if(level==='verified'||level==='admin')assert(r.actor?.verified,403,'EMAIL_NOT_VERIFIED','Verify your email before using this feature');
   if(level==='admin')assert(r.actor?.role==='admin',403,'FORBIDDEN','Administrator access is required');
   if(rate)await limit(`${path}:${r.actor?.id||r.ip}`,rate[0],rate[1]);
   return withMarket(r.raw.socket.remoteAddress,r.headers['x-yotrip-market'],()=>handler(r,reply));
  }});
 };
 add('GET','/health','none',()=>({ok:true,service:'yotrip-api',birthDateRequired:true,contentSafety:true,storyReview:true,credentialPhotos:true,storyVideoMaxBytes:STORY_VIDEO_MAX_BYTES,translationLocales:TRANSLATION_LOCALES}));
 add('GET','/ready','none',async()=>{
  const cancel=new AbortController();
  let timeout:NodeJS.Timeout|undefined;
  try {
   await Promise.race([
    Promise.all([query('SELECT 1 FROM users LIMIT 1'),redis.ping(),s3.send(new HeadBucketCommand({Bucket:config.s3Bucket}),{abortSignal:cancel.signal})]),
    new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Dependency timeout')),3000);timeout.unref();}),
   ]);
   return {ok:true};
  }
  catch{throw new ApiError(503,'NOT_READY','One or more dependencies are unavailable');}
  finally{clearTimeout(timeout);cancel.abort();}
 });
 add('POST','/auth/register/code','none',r=>s.requestRegistrationCode(body(r)),[20,3600]);
 add('POST','/auth/register','none',r=>s.register(body(r)),[10,3600]);
 add('POST','/auth/login','none',r=>s.login(body(r)),[Number(process.env.AUTH_LOGIN_LIMIT||60),60]);
 add('POST','/auth/forgot','none',r=>s.forgot(body(r)),[10,3600]);
 add('POST','/auth/reset','none',r=>s.reset(body(r)),[20,3600]);
 add('POST','/auth/refresh','none',r=>s.refresh(body(r)),[120,60]);
 add('POST','/auth/logout','none',r=>s.logout(body(r)));
 add('GET','/me','user',r=>import('./shapes.js').then(x=>x.user(actor(r),true)));
 add('POST','/me/birth-date','user',r=>s.declareBirthDate(actor(r),body(r)),[10,3600]);
 add('POST','/me/email/code','user',r=>s.requestAccountCode(actor(r),'verify'),[10,3600]);
 add('POST','/me/email/verify','user',r=>s.verifyAccountEmail(actor(r),body(r)),[20,3600]);
 add('POST','/me/closure/code','user',r=>s.requestAccountCode(actor(r),'close'),[10,3600]);
 add('POST','/me/closure','user',r=>s.closeAccount(actor(r),body(r)),[20,3600]);
 add('GET','/me/saved-posts','user',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.stories.savedPosts(actor(r),qs(r).cursor);
 },[180,60]);
 add('GET','/activity','user',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return activityPage(actor(r).id,qs(r).category,qs(r).before);
 },[180,60]);
 add('GET','/activity/unread','user',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return activityCounts(actor(r).id);
 },[180,60]);
 add('PUT','/activity/read','user',r=>readActivity(actor(r).id,body(r)),[180,60]);
 add('GET','/me/friends','user',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.friends(actor(r));
 });
 add('DELETE','/me/friends/:friendshipId','user',r=>s.removeFriend(actor(r),params(r).friendshipId),[60,60]);
 add('PUT','/me/footprint-cities','verified',r=>s.saveFootprintCities(actor(r),body(r)),[60,60]);
 add('PATCH','/me','user',r=>s.editMe(actor(r),body(r)),[30,60]);
 add('GET','/places','optional',r=>listPlaces(qs(r)),[300,60]);
 add('GET','/places/:id','optional',r=>getPlace(params(r).id));
 add('GET','/favorites','user',r=>s.favorites(actor(r)));
 add('PUT','/favorites/:cityId','verified',r=>s.favorite(actor(r),params(r).cityId,true),[180,60]);
 add('DELETE','/favorites/:cityId','verified',r=>s.favorite(actor(r),params(r).cityId,false),[180,60]);
 add('GET','/cities/:cityId/people-feed','optional',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.feed(r.actor,params(r).cityId,qs(r));
 },[180,60]);
 add('GET','/users/:id','optional',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.publicProfile(params(r).id,r.actor);
 });
 add('GET','/profile/draft','user',r=>getDraft(actor(r).id));
 add('PUT','/profile/draft','verified',r=>{const b=parse(revisionSchema.extend({layout:z.unknown()}),body(r));return saveDraft(actor(r).id,b.revision,b.layout);},[60,60]);
 add('POST','/profile/publish','verified',r=>{const b=parse(revisionSchema,body(r));return publishProfile(actor(r).id,b.revision);},[20,60]);
 add('GET','/profile/history','user',async r=>({items:(await query('SELECT revision,layout,created_at AS "createdAt" FROM profile_history WHERE user_id=$1 ORDER BY revision DESC LIMIT 50',[actor(r).id])).map(row=>({...row,layout:omitReviewBlocks(row.layout)}))}));
 add('POST','/profile/restore','verified',async r=>{const b=parse(revisionSchema,body(r));const old=await one('SELECT layout FROM profile_history WHERE user_id=$1 AND revision=$2',[actor(r).id,b.revision]);assert(old,404,'NOT_FOUND','Published version not found');const d=await getDraft(actor(r).id);return saveDraft(actor(r).id,d.revision,old.layout);});
 add('POST','/profile/jobs','verified',r=>{const b=parse(z.object({prompt:z.string().trim().min(2).max(4000),baseRevision:z.number().int().positive()}),body(r));return createLayoutJob(actor(r),b.prompt,b.baseRevision);},[20,3600]);
 add('GET','/profile/jobs/:id','user',async r=>{const j=await one('SELECT * FROM layout_jobs WHERE id=$1 AND user_id=$2',[params(r).id,actor(r).id]);assert(j,404,'NOT_FOUND','Layout job not found');return jobShape(j);});
 add('DELETE','/profile/jobs/:id','user',async r=>{const j=await one("UPDATE layout_jobs SET status='cancelled',updated_at=now() WHERE id=$1 AND user_id=$2 AND status IN ('queued','running','validating') RETURNING *",[params(r).id,actor(r).id]);assert(j,409,'JOB_NOT_ACTIVE','Task is not active');return jobShape(j);});
 add('POST','/profile/jobs/:id/apply','verified',r=>{const b=parse(revisionSchema,body(r));return applyJob(actor(r).id,params(r).id,b.revision);});
 add('GET','/packages','optional',r=>s.packages(r.actor,qs(r)));
 add('POST','/packages','verified',r=>s.savePackage(actor(r),body(r)),[30,60]);
 add('PATCH','/packages/:id','verified',r=>s.savePackage(actor(r),body(r),params(r).id),[30,60]);
 add('DELETE','/packages/:id','verified',r=>s.archivePackage(actor(r),params(r).id));
 add('GET','/verification','user',r=>latestVerification(actor(r)));
 add('POST','/verification','verified',r=>shareCredential(actor(r),body(r)),[10,3600]);
 add('POST','/uploads','verified',async r=>{const part=await r.file();assert(part,400,'FILE_REQUIRED','Choose a file');const bytes=await part.toBuffer();const purpose=(part.fields.purpose as any)?.value||'public';return uploadFile(actor(r),bytes,part.mimetype,purpose);},[60,3600]);
 const sendMedia=(file:Awaited<ReturnType<typeof readMedia>>,reply:FastifyReply)=>{
  reply.type(file.mime).header('X-Content-Type-Options','nosniff').header('Cache-Control','private, no-store');
  if(file.mime==='application/pdf')reply.header('Content-Disposition','attachment');
  if(file.video){
   reply.code(file.video.status).header('Accept-Ranges','bytes').header('Content-Length',file.video.length);
   if(file.video.range)reply.header('Content-Range',file.video.range);
  }
  return reply.send(file.body);
 };
 const media=async(r:Request,reply:FastifyReply)=>sendMedia(await readMedia(params(r).id,r.actor,qs(r),r.headers.range),reply);
 add('GET','/media/:id','optional',media);
 add('GET','/uploads/:id','optional',media);
 add('GET','/posts','optional',r=>s.stories.posts(r.actor,qs(r)));
 add('POST','/posts','verified',r=>s.stories.createPost(actor(r),body(r)),[30,3600]);
 add('GET','/posts/:id','optional',r=>s.stories.post(r.actor,params(r).id));
 add('POST','/posts/:id/translation','optional',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.stories.translatePost(r.actor,params(r).id,body(r));
 },[20,60]);
 add('PATCH','/posts/:id','verified',r=>s.stories.editPost(actor(r),params(r).id,body(r)));
 add('DELETE','/posts/:id','verified',r=>s.stories.deletePost(actor(r),params(r).id));
 add('PUT','/posts/:id/like','verified',r=>s.stories.like(actor(r),params(r).id,true));
 add('DELETE','/posts/:id/like','verified',r=>s.stories.like(actor(r),params(r).id,false));
 add('PUT','/posts/:id/save','verified',r=>s.stories.savePost(actor(r),params(r).id,true),[120,60]);
 add('DELETE','/posts/:id/save','verified',r=>s.stories.savePost(actor(r),params(r).id,false),[120,60]);
 add('GET','/posts/:id/comments','optional',r=>s.stories.comments(r.actor,params(r).id,qs(r).before,qs(r).replies==='1'));
 add('POST','/posts/:id/comments','verified',r=>s.stories.comment(actor(r),params(r).id,body(r)),[60,3600]);
 add('POST','/posts/:id/comments/:commentId/replies','verified',r=>s.stories.comment(actor(r),params(r).id,body(r),params(r).commentId),[60,3600]);
 add('POST','/posts/:id/comments/:commentId/translation','optional',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.stories.translateComment(r.actor,params(r).id,params(r).commentId,body(r));
 },[60,60]);
 add('PUT','/posts/:id/comments/:commentId/like','verified',r=>s.stories.likeComment(actor(r),params(r).id,params(r).commentId,true));
 add('DELETE','/posts/:id/comments/:commentId/like','verified',r=>s.stories.likeComment(actor(r),params(r).id,params(r).commentId,false));
 add('DELETE','/posts/:id/comments/:commentId','verified',r=>s.stories.deleteComment(actor(r),params(r).id,params(r).commentId));
 add('POST','/conversations/direct','verified',r=>s.direct(actor(r),body(r)),[60,60]);
 add('GET','/conversations','user',r=>{
  const {includeGroups,cursor}=qs(r);
  return s.conversations(actor(r),includeGroups==='true',cursor);
 });
 add('GET','/conversations/group/contacts','verified',r=>s.groupContacts(actor(r)));
 add('POST','/conversations/group','verified',r=>s.createGroup(actor(r),body(r)),[20,3600]);
 add('GET','/conversations/:id/members','user',r=>s.groupMembers(actor(r),params(r).id));
 add('DELETE','/conversations/:id/members/me','user',r=>s.leaveGroup(actor(r),params(r).id));
 add('GET','/conversations/:id/messages','user',r=>s.messages(actor(r),params(r).id,qs(r)));
 add('POST','/conversations/:id/messages','verified',r=>s.sendMessage(actor(r),params(r).id,body(r)),[180,60]);
 add('GET','/conversations/:id/friend-request','user',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.friendRequest(actor(r),params(r).id);
 });
 add('POST','/conversations/:id/friend-request','verified',r=>s.sendFriendRequest(actor(r),params(r).id),[30,3600]);
 add('POST','/conversations/:id/friend-request/:messageId/accept','verified',r=>s.acceptFriendRequest(actor(r),params(r).id,params(r).messageId),[30,3600]);
 add('POST','/conversations/:id/friend-request/:messageId/cancel','verified',r=>s.cancelFriendRequest(actor(r),params(r).id,params(r).messageId),[30,3600]);
 add('PUT','/conversations/:id/read','user',r=>s.read(actor(r),params(r).id,body(r)),[300,60]);
 add('PUT','/conversations/:id/list-state','user',r=>s.setConversationListState(actor(r),params(r).id,body(r)),[180,60]);
 add('GET','/safety','user',r=>safetyHistory(actor(r)));
 add('POST','/safety/:id/appeal','user',r=>appeal(actor(r),params(r).id,body(r)),[10,3600]);
 add('GET','/admin/safety','admin',r=>reviewQueue(actor(r),qs(r).cursor));
 add('GET','/admin/safety/:id/file','admin',async(r,reply)=>sendMedia(await reviewFile(params(r).id,actor(r),qs(r).fileId),reply));
 add('POST','/admin/safety/:id/decision','admin',r=>decide(actor(r),params(r).id,body(r)));
 add('POST','/admin/posts/:id/regions','admin',r=>restrictRegions(actor(r),params(r).id,body(r)));
 add('POST','/notices','none',r=>s.publicNotice(body(r)),[10,3600]);
 add('POST','/reports','verified',r=>s.report(actor(r),body(r)),[20,3600]);
 add('GET','/blocks','user',(r,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return s.blocks(actor(r));
 });
 add('GET','/blocks/:userId','user',r=>s.blockStatus(actor(r),params(r).userId));
 add('PUT','/blocks/:userId','user',r=>s.block(actor(r),params(r).userId,true));
 add('DELETE','/blocks/:userId','user',r=>s.block(actor(r),params(r).userId,false));
 for(const kind of ['overview','users','verifications','reports','posts','places','audit'])add('GET',`/admin/${kind}`,'admin',r=>management.adminList(kind,qs(r)));
 add('POST','/admin/places','admin',r=>management.savePlace(actor(r),body(r)),[120,60]);
 add('PATCH','/admin/places/:id','admin',r=>management.savePlace(actor(r),body(r),params(r).id),[120,60]);
 add('POST','/admin/verifications/:id/decision','admin',r=>management.decideVerification(actor(r),params(r).id,body(r)));
 add('GET','/admin/reports/:id/media','admin',async(r,reply)=>sendMedia(await readReportedMedia(params(r).id),reply));
 add('POST','/admin/reports/:id/resolve','admin',r=>management.resolveReport(actor(r),params(r).id,body(r)));
 add('POST','/admin/users/:id/action','admin',r=>management.adminUser(actor(r),params(r).id,body(r)));
 add('POST','/admin/posts/:id/action','admin',r=>management.adminPost(actor(r),params(r).id,body(r)));
 registerSeedAssets(server);
}
