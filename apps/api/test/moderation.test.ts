import * as management from '../src/admin.js';
import {readFile} from 'node:fs/promises';
import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import Fastify from 'fastify';
import {AppService} from '../src/service.js';
import {query,one,pool,type Row} from '../src/db.js';
import {registerRoutes} from '../src/routes.js';
import {ApiError} from '../src/security.js';
import {appeal,decide,reviewQueue,restrictRegions,safetyHistory,screenText,withMarket} from '../src/moderation.js';
import {layoutTasks,mailTasks,queueConnection,redis,s3,uploadFile,readMedia} from '../src/infrastructure.js';
import {activityPage} from '../src/activity.js';

const service=new AppService();
const app=Fastify();
const people:Row[]=[];
const story={cityId:'city-guangzhou',title:'Weekend',body:'A city walk',images:[]};
const approve={approve:true,status:'pending',reason:'Reviewed'};
const reject={...approve,approve:false,reason:'Policy violation'};
const missing={code:'NOT_FOUND'};
before(async()=>{
 for(const role of ['user','user','admin','admin']){
  const id='safety-'+randomUUID();
  people.push((await one(`INSERT INTO users(id,email,name,password_hash,verified,role,birth_date)
   VALUES($1,$2,'Safety fixture','disabled',true,$3,'1990-04-21') RETURNING *`,[id,id+'@example.invalid',role]))!);
 }
 service.authenticate=async id=>people[Number(id)]!;
 app.setErrorHandler((e,_,reply)=>reply.status(e instanceof ApiError?e.status:500).send({message:e instanceof Error?e.message:'Error'}));
 registerRoutes(app,service);
});
after(async()=>{
 await query('UPDATE users SET active=false WHERE id=ANY($1::text[])',[people.map(p=>p.id)]);
 await app.close();
 await mailTasks.close();await layoutTasks.close();queueConnection.disconnect();redis.disconnect();await pool.end();
});
test('rules handle Unicode and multilingual text',()=>{
 for(const input of ['先轉帳','先转\u200b账','I WILL KILL YOU','te voy a matar','je vais te tuer','ich werde dich töten'])assert.ok(screenText(input));
 assert.equal(screenText('A walk in Berlin'),undefined);
 assert.equal(screenText('https://a.example https://b.example https://c.example')?.category,'spam');
 assert.equal(screenText('go kill yourself')?.category,'harassment');
 assert.equal(screenText('有償裸聊')?.category,'sexual');
});
test('risky creation rolls back; review is scoped to exact author, text and operation',async()=>{
 const [owner,other,admin,second]=people;
 const draft={...story,body:'先转账',requestId:randomUUID().replaceAll('-','')};
 const pending={code:'REVIEW_PENDING'};
 await Promise.all([1,2].map(()=>assert.rejects(service.createPost(owner,draft),pending)));
 const cases=(await safetyHistory(owner)).items.filter(item=>item.kind==='post');
 assert.equal(cases.length,1);
 assert.equal((await service.posts(owner,{userId:owner.id})).items.some(p=>p.body===draft.body),false);
 const id=cases[0].id;
 await assert.rejects(decide(owner,id,approve),{code:'INDEPENDENT_REVIEW'});
 await decide(admin,id,reject);
 await assert.rejects(appeal(other,id,{reason:'Wrong user'}),{code:'NOT_APPEALABLE'});
 await appeal(owner,id,{reason:'Quoted scam warning'});
 await assert.rejects(decide(second,id,approve),{code:'STALE_REVIEW'});
 await assert.rejects(decide(admin,id,{...approve,status:'appealed'}),{code:'INDEPENDENT_REVIEW'});
 await decide(second,id,{...approve,status:'appealed'});
 const post=await service.createPost(owner,draft);
 assert.equal(post.id,(await service.createPost(owner,draft)).id);
 await assert.rejects(service.createPost(other,draft),pending);
 await assert.rejects(service.editPost(owner,post.id,{body:'先转账以后'}),pending);
 assert.equal((await service.post(other,post.id)).body,draft.body);
 await assert.rejects(service.editMe(owner,{bio:'I will kill you'}),pending);
 await assert.rejects(service.comment(other,post.id,{body:'send me your passport'}),pending);
});
test('comment notices, moderation, activity filtering, independent appeal and stale decisions',async()=>{
 const [owner,reader,admin,second]=people;
 const post=await service.createPost(owner,story);
 const parent=await service.comment(owner,post.id,{body:'Sounds good'});
 const comment=await service.comment(reader,post.id,{body:'Thanks'},parent.id);
 const input={targetType:'comment',targetId:comment.id,category:'harassment',reason:'Context'};
 const report=await service.publicNotice(input);
 await assert.rejects(service.publicNotice({...input,targetType:'message'}),{code:'VALIDATION_ERROR'});
 await management.resolveReport(admin,report.id,{action:'hide',reason:'Harassment'});
 assert(!(await service.comments(owner,post.id)).items.some((c:any)=>c.id===comment.id));
 assert(!(await activityPage(owner.id,'comments',undefined)).items.some(item=>item.comment?.id===comment.id));
 await assert.rejects(service.likeComment(owner,post.id,comment.id,true),missing);
 await assert.rejects(service.translateComment(owner,post.id,comment.id,{locale:'en'}),missing);
 const review=(await safetyHistory(reader)).items.find(row=>row.targetId===comment.id)!;
 await appeal(reader,review.id,{reason:'Please review'});
 await decide(second,review.id,{...approve,status:'appealed'});
 assert((await service.comments(owner,post.id)).items.some((c:any)=>c.id===comment.id));
});
test('media requires a separate moderator, hides original and preview, supports regional recovery',async t=>{
 const [owner,reader,admin]=people;
 const calls:string[]=[];
 t.mock.method(s3,'send',async (command:any)=>{calls.push(command.constructor.name);return {Body:Readable.from(['fixture'])};});
 const file=await uploadFile(owner,Buffer.from([255,216,12]),'image/jpeg','public');
 const row=(await safetyHistory(owner)).items.find(item=>item.targetId===file.id)!;
 const held=await service.createPost(owner,{...story,images:[file.url]});
 assert.equal(held.mediaHeld,true);
 await assert.rejects(service.post(reader,held.id),missing);
 await assert.rejects(readMedia(file.id,undefined,{}),missing);
 await assert.rejects(service.createPost(reader,{...story,images:[file.url]}),{code:'INVALID_UPLOAD'});
 await assert.rejects(service.createPost(owner,{...story,images:['https://example.org/file.jpg']}),{code:'INVALID_UPLOAD'});
 assert.equal(calls.length,1);
 const endpoint='/api/v1/admin/safety/'+row.id+'/file';
 assert.equal((await app.inject({url:endpoint})).statusCode,401);
 assert.equal((await app.inject({url:endpoint,headers:{authorization:'Bearer 0'}})).statusCode,403);
 assert.equal((await app.inject({url:endpoint,headers:{authorization:'Bearer 2'}})).statusCode,200);
 await decide(admin,row.id,approve);
 assert.equal((await app.inject({url:endpoint,headers:{authorization:'Bearer 2'}})).statusCode,404);
 assert.equal((await service.post(reader,held.id)).id,held.id);
 const old=process.env.MODERATION_PROXY_IP;
 process.env.MODERATION_PROXY_IP='192.0.2.3';
 try{
  await restrictRegions(admin,held.id,{regions:['DE'],reason:'Local order'});
  await assert.rejects(withMarket('192.0.2.3','DE',()=>service.post(reader,held.id)),missing);
  await assert.rejects(withMarket('192.0.2.4','FR',()=>service.post(reader,held.id)),missing);
  await assert.rejects(readMedia(file.id,reader,{}),missing);
  assert.equal((await withMarket('192.0.2.3','FR',()=>service.post(reader,held.id))).id,held.id);
  await restrictRegions(admin,held.id,{regions:[],reason:'Expired'});
 }finally{if(old===undefined)delete process.env.MODERATION_PROXY_IP;else process.env.MODERATION_PROXY_IP=old;}
 await management.adminPost(admin,held.id,{action:'hide',reason:'Hidden'});
 for(const preview of [undefined,'cover','detail'])await assert.rejects(readMedia(file.id,reader,{preview}),missing);
 await management.adminPost(admin,held.id,{action:'restore',reason:'Restored'});
 assert.equal((await readMedia(file.id,undefined,{})).mime,'image/jpeg');
});
test('a hidden story blocks even range requests to a reused video until restored',async t=>{
 const [owner,reader,admin]=people;
 t.mock.method(s3,'send',async()=>({Body:Readable.from(['fixture'])}));
 const video=await uploadFile(owner,await readFile(new URL('./fixtures/story-video.mp4',import.meta.url)),'video/mp4','story-video');
 const row=(await safetyHistory(owner)).items.find(item=>item.targetId===video.id)!;
 await decide(admin,row.id,approve);
 const first=await service.createPost(owner,{...story,videoFileId:video.id});
 await service.createPost(owner,{...story,videoFileId:video.id,title:'Another walk'});
 const read=()=>readMedia(video.id,reader,{},'bytes=0-3');
 assert.equal((await read()).video?.status,206);
 await management.adminPost(admin,first.id,{action:'hide',reason:'Privacy'});
 await assert.rejects(read(),missing);
 await management.adminPost(admin,first.id,{action:'restore',reason:'Corrected'});
 assert.equal((await read()).video?.status,206);
 await service.deletePost(owner,first.id);
 assert.equal((await read()).video?.status,206);
});
test('urgent notices and package removal keep the draft unpublished until independent review',async()=>{
 const [owner,reader,admin,second]=people;
 await query("UPDATE users SET provider_status='approved',account_type='guide' WHERE id=$1",[owner.id]);
 const draft={title:'City tour',description:'Meet at the station',cityIds:[story.cityId],price:'100',status:'published'};
 await assert.rejects(service.savePackage(owner,{...draft,description:'先转账'}),{code:'REVIEW_PENDING'});
 const item=await service.savePackage(owner,draft);
 const report=await service.publicNotice({targetId:item.id,targetType:'package',reason:'Personal data',category:'privacy'});
 const urgent=(await management.adminList('reports',{urgent:'1'})).items;
 assert(urgent.some((r:Row)=>r.id===report.id));
 assert(urgent.every((r:Row)=>['child_safety','threat','privacy'].includes(r.category)));
 await management.resolveReport(admin,report.id,{action:'hide',reason:'Personal data'});
 assert(!(await service.packages(reader,{userId:owner.id})).items.some((r:Row)=>r.id===item.id));
 await assert.rejects(service.savePackage(owner,draft,item.id),{code:'REVIEW_REJECTED'});
 const review=(await safetyHistory(owner)).items.find(r=>r.targetId===item.id)!;
 await appeal(owner,review.id,{reason:'Please check'});
 assert(!(await reviewQueue(admin)).items.some(r=>r.id===review.id));
 await decide(second,review.id,{...approve,status:'appealed'});
 assert.equal((await service.savePackage(owner,draft,item.id)).status,'published');
});
test('review queues remain reachable across identical timestamps and exclude own submissions',async()=>{
 const [owner,,admin]=people;
 await query(`INSERT INTO moderation_cases(owner_id,kind,target_id,category,priority)
  SELECT $1,'comment','batch-'||i,'threat',0 FROM generate_series(1,55) i`,[owner.id]);
 const first=await reviewQueue(admin);
 assert.equal(first.items.length,50);
 const next=await reviewQueue(admin,first.nextCursor);
 const ids=new Set([...first.items,...next.items].filter(r=>r.ownerId===owner.id&&r.targetId.startsWith('batch-')).map(r=>r.id));
 assert.equal(ids.size,55);
 await assert.rejects(reviewQueue(admin,'bad'),{code:'VALIDATION_ERROR'});
});
