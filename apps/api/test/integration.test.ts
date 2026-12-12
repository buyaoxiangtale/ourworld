import { test,before,after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import sharp from 'sharp';
import { buildApp } from '../src/main.js';
import { AppService } from '../src/service.js';
import { pool,query,one } from '../src/db.js';
import { redis,mailTasks,layoutTasks,queueConnection,initStorage,mediaUrl,uploadFile } from '../src/infrastructure.js';
import { hashPassword } from '../src/security.js';
import { ageAt, DEFAULT_LAYOUT } from '@yotrip/contracts';
import { config } from '../src/config.js';
import { prepareNextTranslation } from '../src/content-translations.js';
import { publishProfile } from '../src/profile-layout.js';

let instance:any;let tokenA:string,tokenB:string,tokenC:string,tokenAdmin:string,tokenUnverified:string;
const prefix=`test-${randomUUID()}`;const a=`${prefix}-a`,b=`${prefix}-b`,c=`${prefix}-c`,admin=`${prefix}-admin`,unverified=`${prefix}-unverified`;
const all=[a,b,c,admin,unverified];let conversationId='';const testPlaces:string[]=[];
const testIp=`198.18.${randomInt(256)}.${randomInt(256)}`;
async function request(method:string,url:string,token?:string,payload?:any):Promise<any>{return instance.server.inject({method,url:`/api/v1${url}`,remoteAddress:testIp,headers:token?{authorization:`Bearer ${token}`}:{},...(payload!==undefined?{payload}:{})});}
async function groupContactIds(token:string):Promise<string[]>{
 const response=await request('GET','/conversations/group/contacts',token);
 assert.equal(response.statusCode,200,response.body);
 return response.json().items.map((person:any)=>person.id);
}
before(async()=>{
 await redis.connect().catch((e:any)=>{if(!e.message.includes('already'))throw e;});await initStorage();
 instance=await buildApp();const service=new AppService();const hash=await hashPassword('Integration password 2026!');const tokens=[];
 for(const id of all){const row=(await query('INSERT INTO users(id,email,password_hash,name,verified,role,provider_status,account_type,city_ids,birth_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,\'1998-02-14\') RETURNING *',[id,`${id}@yotrip.test`,hash,id,id!==unverified,id===admin?'admin':'user',id===b?'approved':'none',id===b?'guide':'individual',['city-paris']]))[0];tokens.push((await service.tokens(row)).accessToken);await query('INSERT INTO profile_drafts(user_id,layout) VALUES($1,$2)',[id,JSON.stringify(DEFAULT_LAYOUT)]);}
 [tokenA,tokenB,tokenC,tokenAdmin,tokenUnverified]=tokens;
 await query('INSERT INTO profile_publications(user_id,revision,layout) VALUES($1,1,$2)',[a,JSON.stringify(DEFAULT_LAYOUT)]);
});
after(async()=>{
 await query('UPDATE users SET active=false WHERE id=ANY($1::text[])',[all]);await query('UPDATE sessions SET revoked=true WHERE user_id=ANY($1::text[])',[all]);
 for(const kind of ['attraction','city','country'])await query('DELETE FROM places WHERE id=ANY($1::text[]) AND kind=$2',[testPlaces,kind]);
 if(instance)await instance.close();await mailTasks.close();await layoutTasks.close();await queueConnection.quit();await redis.quit();await pool.end();
});

test('authentication and verification gates protect write operations',async()=>{
 assert.equal((await request('GET','/conversations')).statusCode,401);
 assert.equal((await request('POST','/conversations/direct',tokenUnverified,{userId:b})).statusCode,403);
 assert.equal((await request('GET','/admin/users',tokenA)).statusCode,403);
 const me=await request('GET','/me',tokenA);assert.equal(me.statusCode,200);assert.equal(me.json().password_hash,undefined);
});
async function approveStory(submission:Awaited<ReturnType<typeof request>>){
 assert.equal(submission.statusCode,200,submission.body);
 const {id,reviewId,reviewStatus}=submission.json();
 assert.equal(reviewStatus,'pending');
 const decision=await request('POST','/admin/safety/'+reviewId+'/decision',tokenAdmin,{status:'pending',approve:true,reason:'Reviewed entire story'});
 assert.equal(decision.statusCode,200,decision.body);
 return request('GET','/posts/'+id);
}
async function approveMedia(fileId:string){
 const review=await one("SELECT id FROM moderation_cases WHERE kind='media' AND target_id=$1 AND status='pending'",[fileId]);
 assert(review,'public media must be queued');
 const result=await request('POST','/admin/safety/'+review.id+'/decision',tokenAdmin,{status:'pending',approve:true,reason:'Reviewed fixture'});
 assert.equal(result.statusCode,200,result.body);
}
test('story video uploads and range playback enforce ownership and exclusive media',async()=>{
 const video=await readFile(new URL('./fixtures/story-video.mp4',import.meta.url));
 const boundary='yotrip-test-video';
 const upload=async(purpose:string,bytes:Buffer)=>instance.server.inject({method:'POST',url:'/api/v1/uploads',
  headers:{authorization:`Bearer ${tokenA}`,'content-type':`multipart/form-data; boundary=${boundary}`},
  payload:Buffer.concat([
   Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\n${purpose}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="clip.mp4"\r\nContent-Type: video/mp4\r\n\r\n`),
   bytes,Buffer.from(`\r\n--${boundary}--\r\n`),
  ]),
 });
 assert.equal((await upload('public',video)).statusCode,400);
 assert.equal((await upload('story-video',video.subarray(0,24))).statusCode,400);
 const uploaded=await upload('story-video',video);
 assert.equal(uploaded.statusCode,200,uploaded.body);
 const {id:videoFileId,url}=uploaded.json();
 const media=new URL(url).pathname;
 assert.equal((await instance.server.inject({url:media})).statusCode,404);

 const story={cityId:'city-paris',title:'A short video',body:'From the train window.',videoFileId};
 const images=[(await uploadFile({id:a},await sharp({create:{width:8,height:8,channels:3,background:'white'}}).png().toBuffer(),'image/png','public')).url];
 assert.equal((await request('POST','/posts',tokenB,story)).statusCode,400);
 assert.equal((await request('POST','/posts',tokenA,{...story,images})).json().code,'MIXED_STORY_MEDIA');
 const created=await approveStory(await request('POST','/posts',tokenA,story));
 assert.equal(created.statusCode,200,created.body);
 const post=`/posts/${created.json().id}`;
 assert.deepEqual((await request('GET',post)).json().video,{id:videoFileId,url});
 assert.deepEqual(created.json().images,[]);
 const range=await instance.server.inject({url:media,headers:{range:'bytes=0-1'}});
 assert.equal(range.statusCode,206);
 assert.equal(range.headers['content-type'],'video/mp4');
 assert.equal(range.headers['content-range'],`bytes 0-1/${video.length}`);
 assert.deepEqual(range.rawPayload,video.subarray(0,2));
 const invalid=await instance.server.inject({url:media,headers:{range:`bytes=${video.length}-`}});
 assert.equal(invalid.statusCode,416);
 assert.equal(invalid.headers['content-range'],`bytes */${video.length}`);
 assert.equal((await request('PATCH',post,tokenA,{images})).json().code,'MIXED_STORY_MEDIA');
 const edited=await approveStory(await request('PATCH',post,tokenA,{images,videoFileId:null}));
 assert.equal(edited.statusCode,200,edited.body);
 assert.deepEqual(edited.json().images,images);
 assert.equal(edited.json().video,undefined);
 assert.equal((await instance.server.inject({url:media})).statusCode,404);
 assert.equal((await request('PATCH',post,tokenA,{videoFileId})).json().code,'MIXED_STORY_MEDIA');
 assert.equal((await approveStory(await request('PATCH',post,tokenA,{images:[],videoFileId}))).statusCode,200);
 assert.equal((await request('DELETE',post,tokenA)).statusCode,200);
 assert.equal((await instance.server.inject({url:media})).statusCode,404);
});
test('discovery cards use only the published puzzle photo and preserve the avatar',async()=>{
 const cityId=`${prefix}-card-city`;
 await query("INSERT INTO places(id,kind,country,name,lat,lng) VALUES($1,'city','France',$2,48.8,2.3)",
  [cityId,JSON.stringify({zh:'卡片测试城市',en:'Card fixture city'})]);
 testPlaces.push(cityId);
 const account=(await one('SELECT avatar,city_ids FROM users WHERE id=$1',[a]))!;
 await query('UPDATE users SET city_ids=$2 WHERE id=$1',[a,[cityId]]);
 const photos=[randomUUID(),randomUUID()];
 for(const id of photos)await query("INSERT INTO files(id,user_id,storage_key,mime,size,purpose) VALUES($1,$2,$3,'image/jpeg',1,'public')",[id,a,`test/card-photo-${id}`]);
 const draft=(await request('GET','/profile/draft',tokenA)).json();
 let revision=draft.revision;
 const puzzle={id:'life-puzzle',type:'gallery',span:2,size:'expanded',refs:photos.map(id=>mediaUrl(id)),content:'[{},{"showOnCard":true}]'};
 const save=async(layout:unknown)=>{
  const result=await request('PUT','/profile/draft',tokenA,{revision,layout});
  assert.equal(result.statusCode,200,result.body);
  revision=result.json().revision;
 };
 const publish=async()=>{
  const result=await request('POST','/profile/publish',tokenA,{revision});
  assert.equal(result.statusCode,200,result.body);
 };
 const feedPath=`/cities/${cityId}/people-feed`;
 const first=await request('GET',feedPath,tokenC);
 assert.equal(first.statusCode,200,first.body);
 const card=async()=>{
  const page=await request('GET',`${feedPath}?feedId=${first.json().feedId}&cursor=0`,tokenC);
  assert.equal(page.statusCode,200,page.body);
  const [person]=page.json().items;
  assert.equal(person.id,a);
  return person;
 };
 try{
  await save({...draft.layout,blocks:[...draft.layout.blocks,puzzle]});
  assert.equal((await card()).cardPhoto,undefined);
  await publish();
  const published=await card();
  assert.equal(published.cardPhoto,`/api/v1/media/${photos[1]}?preview=detail`);
  assert.equal(published.avatar,account.avatar);
  await save(draft.layout);
  assert.equal((await card()).cardPhoto,published.cardPhoto);
  await publish();
  assert.equal((await card()).cardPhoto,undefined);
 }finally{
  await query('UPDATE users SET city_ids=$2 WHERE id=$1',[a,account.city_ids]);
 }
});
test('school and education can be saved, read publicly, cleared and validated independently',async()=>{
 const saved=await request('PATCH','/me',tokenC,{school:'  复旦大学  ',educationLevel:'bachelor'});assert.equal(saved.statusCode,200);assert.equal(saved.json().school,'复旦大学');assert.equal(saved.json().educationLevel,'bachelor');
 const publicProfile=await request('GET',`/users/${c}`);assert.equal(publicProfile.statusCode,200);assert.equal(publicProfile.json().user.school,'复旦大学');assert.equal(publicProfile.json().user.educationLevel,'bachelor');
 const invalid=await request('PATCH','/me',tokenC,{educationLevel:'made-up-degree'});assert.equal(invalid.statusCode,400);
 const tooLong=await request('PATCH','/me',tokenC,{school:'学'.repeat(121)});assert.equal(tooLong.statusCode,400);
 const retained=await request('GET','/me',tokenC);assert.equal(retained.json().school,'复旦大学');assert.equal(retained.json().educationLevel,'bachelor');
 const cleared=await request('PATCH','/me',tokenC,{school:null,educationLevel:null});assert.equal(cleared.statusCode,200);assert.equal(cleared.json().school,undefined);assert.equal(cleared.json().educationLevel,undefined);
});

test('profile hobby edits are limited to five and preserve existing selections',async()=>{
 const tags=['摄影','咖啡','阅读','城市漫步','建筑','音乐'];
 const save=(payload:object)=>request('PATCH','/me',tokenC,payload);
 const previous=(await request('GET','/me',tokenC)).json();
 try{
  assert.equal((await save({tags})).statusCode,400);
  await query('UPDATE users SET tags=$2 WHERE id=$1',[c,JSON.stringify(tags)]);
  const unchanged=await save({tags,signature:'Ready for a city walk'});
  assert.equal(unchanged.statusCode,200,unchanged.body);
  assert.deepEqual(unchanged.json().tags,tags);
  assert.equal(unchanged.json().signature,'Ready for a city walk');
  assert.equal((await save({tags:[...tags.slice(0,5),'电影']})).statusCode,400);
  const reduced=await save({tags:tags.slice(0,5)});
  assert.equal(reduced.statusCode,200,reduced.body);
  assert.deepEqual(reduced.json().tags,tags.slice(0,5));
 }finally{
  await query('UPDATE users SET tags=$2,signature=$3 WHERE id=$1',[c,JSON.stringify(previous.tags),previous.signature??'']);
 }
});

test('gender is optional, public when set, and can be cleared independently',async()=>{
 const profile=()=>request('GET',`/users/${a}`);
 assert.equal((await profile()).json().user.gender,undefined);
 for(const gender of ['female','male','other']){
  const response=await request('PATCH','/me',tokenA,{gender});
  assert.equal(response.statusCode,200,response.body);
  assert.equal(response.json().gender,gender);
  assert.equal((await profile()).json().user.gender,gender);
 }
 assert.equal((await request('PATCH','/me',tokenA,{gender:'invalid'})).statusCode,400);
 const retained=await request('PATCH','/me',tokenA,{cityIds:['city-paris']});
 assert.equal(retained.json().gender,'other');
 const cleared=await request('PATCH','/me',tokenA,{gender:null});
 assert.equal(cleared.statusCode,200,cleared.body);
 assert.equal(cleared.json().gender,undefined);
 assert.deepEqual(cleared.json().cityIds,['city-paris']);
 assert.equal((await profile()).json().user.gender,undefined);
});

test('age is derived, private by default and cannot be overwritten by profile edits',async()=>{
 const profile=()=>request('GET',`/users/${b}`);
 const me=(await request('GET','/me',tokenB)).json();
 const years=ageAt('1998-02-14');
 assert.equal(me.age,null);
 assert.equal(me.computedAge,years);
 assert.equal(me.birthDateRequired,false);
 assert(!JSON.stringify(me).includes('1998-02-14'));
 const guest=(await profile()).json().user;
 assert.equal(guest.age,undefined);
 assert.equal(guest.computedAge,undefined);
 assert.equal(guest.birthDateRequired,undefined);
 for(const patch of [{age:28},{age:null},{birthDate:'1990-01-01'},{showAge:'yes'}]){
  assert.equal((await request('PATCH','/me',tokenB,patch)).statusCode,400);
 }
 const saved=await request('PATCH','/me',tokenB,{showAge:true});
 assert.equal(saved.json().age,years);
 assert.equal((await profile()).json().user.age,years);
 const otherField=await request('PATCH','/me',tokenB,{signature:'A walk by the river'});
 assert.equal(otherField.json().age,years);
 const cleared=await request('PATCH','/me',tokenB,{showAge:false});
 assert.equal(cleared.json().age,null);
 assert.equal(cleared.json().computedAge,years);
 assert.equal((await profile()).json().user.age,undefined);
});

test('registration enforces a valid birth date before issuing or consuming codes',async()=>{
 const email=`${prefix}-age@yotrip.test`;
 const remoteAddress=`198.19.${randomInt(256)}.${randomInt(256)}`;
 for(const birthDate of [undefined,'2024-02-30','2099-01-01','2000-1-1','0000-01-01',null,'2021-01-01']){
  for(const url of ['/auth/register/code','/auth/register']){
   const body={email,birthDate,...(url.endsWith('code')?{}:{code:'000000',name:'Guest',password:randomUUID()})};
   const result=await instance.server.inject({method:'POST',url:'/api/v1'+url,remoteAddress,payload:body});
   assert.equal(result.json().code,birthDate==='2021-01-01'?'AGE_RESTRICTED':'INVALID_BIRTH_DATE');
  }
 }
 assert.equal(await one('SELECT id FROM users WHERE email=$1',[email]),undefined);
});
test('country browsing ranks cities before applying pagination without changing search',async()=>{
 const first=(await request('GET','/places?kind=city&parentId=country-france&limit=2')).json();
 assert.deepEqual(first.items.map((place:any)=>place.id),['city-paris','city-nice']);
 assert.equal(first.nextOffset,2);
 const next=(await request('GET','/places?parentId=country-france&limit=2&offset=2')).json();
 assert.deepEqual(next.items.map((place:any)=>place.id),['city-marseille','city-lyon']);
 const search=(await request('GET','/places?kind=city&parentId=country-france&q=Lyon')).json();
 assert.equal(search.items[0].id,'city-lyon');
});

test('the city catalogue paginates completely and supports bilingual and alias search',async()=>{
 const expected=(await query("SELECT id FROM places WHERE kind='city' ORDER BY name->>'en',id")).map(row=>row.id);const collected:string[]=[];let offset=0;
 do{const result=await request('GET',`/places?kind=city&limit=7&offset=${offset}`);assert.equal(result.statusCode,200);const page=result.json();assert(page.items.length<=7);assert(page.items.every((place:any)=>place.kind==='city'));collected.push(...page.items.map((place:any)=>place.id));if(page.nextOffset===null)break;assert(page.nextOffset>offset);offset=page.nextOffset;}while(true);
 assert.deepEqual(collected,expected);assert.equal(new Set(collected).size,collected.length);
 for(const search of ['巴黎','Paris','city of light']){const result=await request('GET',`/places?kind=city&q=${encodeURIComponent(search)}&limit=7`);assert.equal(result.statusCode,200);assert(result.json().items.some((place:any)=>place.id==='city-paris'));}
 for(const [search,id] of [['lon','city-london'],['Paris, France','city-paris'],['new  york','city-new-york'],['Ｌｏｎｄｏｎ','city-london']]){
  const result=await request('GET',`/places?q=${encodeURIComponent(search)}&limit=1`);
  assert.equal(result.statusCode,200);assert.equal(result.json().items[0]?.id,id);
 }
 for(const query of ['limit=0','limit=251','offset=-1','offset=abc'])assert.equal((await request('GET',`/places?kind=city&${query}`)).statusCode,400);
});

test('expanded cities support aliases, profile selection and country-filtered stories',async()=>{
 for(const [alias,id] of [['廣州','guangzhou'],['澳門','macao'],['槟城','george-town'],['Saigon','ho-chi-minh-city'],['CDMX','mexico-city']]){
  const result=await request('GET',`/places?kind=city&q=${encodeURIComponent(alias)}`);
  assert.equal(result.json().items[0]?.id,`city-${id}`,alias);
 }
 const cityId='city-george-town';
 const previous=(await request('GET','/me',tokenC)).json().cityIds;
 const saved=await request('PATCH','/me',tokenC,{cityIds:[cityId]});
 assert.deepEqual(saved.json().cityIds,[cityId]);
 try{
  const created=await approveStory(await request('POST','/posts',tokenC,{cityId,title:'Penang walk',body:'Along the waterfront.'}));
  assert.equal(created.statusCode,200,created.body);
  const id=created.json().id;
  try{
   for(const filter of ['countryId=country-malaysia','cityId=city-george-town']){
    const result=await request('GET',`/posts?${filter}&userId=${c}`,tokenC);
    assert.ok(result.json().items.some((post:any)=>post.id===id),filter);
   }
  }finally{await request('DELETE',`/posts/${id}`,tokenC);}
 }finally{await request('PATCH','/me',tokenC,{cityIds:previous});}
});

test('dedicated service-city updates preserve education and reject non-city references',async()=>{
 assert.equal((await request('PATCH','/me',tokenC,{school:'同济大学',educationLevel:'master'})).statusCode,200);
 const cities=['city-paris','city-tokyo'];const saved=await request('PATCH','/me',tokenC,{cityIds:cities});assert.equal(saved.statusCode,200);assert.deepEqual(saved.json().cityIds,cities);assert.equal(saved.json().school,'同济大学');assert.equal(saved.json().educationLevel,'master');
 const details=await request('PATCH','/me',tokenC,{school:'上海交通大学'});assert.equal(details.statusCode,200);assert.deepEqual(details.json().cityIds,cities);
 const invalid=await request('PATCH','/me',tokenC,{cityIds:['country-france']});assert.equal(invalid.statusCode,400);assert.equal(invalid.json().code,'INVALID_CITY');
 const unchanged=await request('GET','/me',tokenC);assert.deepEqual(unchanged.json().cityIds,cities);assert.equal(unchanged.json().school,'上海交通大学');
 const cleared=await request('PATCH','/me',tokenC,{cityIds:[]});assert.equal(cleared.statusCode,200);assert.deepEqual(cleared.json().cityIds,[]);assert.equal(cleared.json().educationLevel,'master');
});

test('concurrent right swipes produce a single conversation',async()=>{
 const profile=await request('GET',`/users/${b}`,tokenA);
 assert.equal(profile.statusCode,200,profile.body);
 assert.equal(profile.json().hasDirectConversation,false);
 assert.equal(profile.json().hasVisibleDirectConversation,false);
 assert.equal(profile.headers['cache-control'],'private, no-store');
 const responses=await Promise.all(Array.from({length:8},()=>request('POST','/conversations/direct',tokenA,{userId:b,cityId:'city-paris'})));
 for(const response of responses)assert.equal(response.statusCode,200,response.body);
 assert.equal(new Set(responses.map(r=>r.json().id)).size,1);conversationId=responses[0].json().id;
 const opposite=await request('POST','/conversations/direct',tokenB,{userId:a,cityId:'city-tokyo'});assert.equal(opposite.json().id,conversationId);
 assert.equal((await query('SELECT id FROM conversations WHERE user_a=LEAST($1::text,$2::text) AND user_b=GREATEST($1::text,$2::text)',[a,b])).length,1);
 assert.equal((await request('GET',`/users/${b}`,tokenA)).json().hasDirectConversation,true);
 assert.equal((await request('GET',`/users/${b}`,tokenA)).json().hasVisibleDirectConversation,true);
 assert.equal((await request('GET',`/users/${a}`,tokenB)).json().hasDirectConversation,true);
 assert.equal((await request('GET',`/users/${b}`,tokenC)).json().hasDirectConversation,false);
 assert(!Object.hasOwn((await request('GET',`/users/${b}`)).json(),'hasDirectConversation'));
 assert(!Object.hasOwn((await request('GET',`/users/${b}`)).json(),'hasVisibleDirectConversation'));
});
test('opening an empty conversation clears only the viewer’s new indicator',async()=>{
 const item=async(token:string)=>(await request('GET','/conversations?includeGroups=true',token)).json().items.find((row:any)=>row.id===conversationId);
 assert.equal((await item(tokenA)).isNew,true);
 assert.equal((await item(tokenA)).unread,0);
 assert.equal((await request('PUT',`/conversations/${conversationId}/read`,tokenA,{sequence:0})).statusCode,200);
 assert.equal((await item(tokenA)).isNew,false);
 assert.equal((await item(tokenB)).isNew,true);
});

test('message retries are idempotent, ordered, and private even from administrators',async()=>{
 const payload={clientMessageId:randomUUID(),type:'text',body:'A real persisted message'};
 const results=await Promise.all(Array.from({length:8},()=>request('POST',`/conversations/${conversationId}/messages`,tokenA,payload)));
 for(const r of results)assert.equal(r.statusCode,200,r.body);assert.equal(new Set(results.map(r=>r.json().id)).size,1);
 assert.equal((await query('SELECT id FROM messages WHERE sender_id=$1 AND client_message_id=$2',[a,payload.clientMessageId])).length,1);
 assert.equal((await request('GET',`/conversations/${conversationId}/messages`,tokenC)).statusCode,404);
 assert.equal((await request('GET',`/conversations/${conversationId}/messages`,tokenAdmin)).statusCode,404);
 const path=`/conversations/${conversationId}/messages`;
 const contact={clientMessageId:randomUUID(),type:'contact',body:'You can reach me by email',data:{label:'Email',value:'local@example.test'}};
 const rejected=await request('POST',path,tokenB,contact);
 assert.equal(rejected.statusCode,400);
 assert.equal(rejected.json().code,'CONTACT_MESSAGE_NOT_ALLOWED');
 const firstSequence=results[0].json().sequence;
 assert.equal((await one('SELECT last_sequence FROM conversations WHERE id=$1',[conversationId]))?.last_sequence,firstSequence);
 const sequence=firstSequence+1;
 const legacy=await one(`INSERT INTO messages(conversation_id,sender_id,client_message_id,sequence,type,body,data)
  VALUES($1,$2,$3,$4,'contact',$5,$6) RETURNING id`,[conversationId,b,contact.clientMessageId,sequence,contact.body,JSON.stringify(contact.data)]);
 await query('UPDATE conversations SET last_sequence=$2 WHERE id=$1',[conversationId,sequence]);
 const historical=(await request('GET',`${path}?after=${firstSequence}`,tokenA)).json().items[0];
 assert.equal(historical.type,'contact');
 assert.deepEqual(historical.data,contact.data);
 assert.equal((await request('POST',path,tokenB,contact)).json().id,legacy?.id);
 await request('PUT',`/conversations/${conversationId}/read`,tokenA,{sequence});await request('PUT',`/conversations/${conversationId}/read`,tokenA,{sequence:1});
 assert.equal((await one('SELECT sequence FROM read_positions WHERE conversation_id=$1 AND user_id=$2',[conversationId,a]))!.sequence,sequence);
});
test('retired peers disappear from both chat lists while active peers, groups and history remain',async()=>{
 const peerId=prefix+'-retired';
 await query("INSERT INTO users(id,email,name,password_hash,verified) VALUES($1,$2,'已注销 · Deleted account','disabled',true)",[peerId,peerId+'@example.test']);
 all.push(peerId);
 const open=async(userId:string)=>{
  const result=await request('POST','/conversations/direct',tokenA,{userId});
  assert.equal(result.statusCode,200);return result.json().id;
 };
 const old=await open(peerId),live=await open(b);
 await open(c);
 const group=await request('POST','/conversations/group',tokenA,{title:'Chat list regression',memberIds:[peerId,c]});
 assert.equal(group.statusCode,200);
 const path='/conversations/'+old+'/messages';
 const sent=await request('POST',path,tokenA,{type:'text',body:'Historical message',clientMessageId:randomUUID()});
 assert.equal(sent.statusCode,200);
 const list=async(suffix:string)=>{
  const result=await request('GET','/conversations'+suffix,tokenA);
  assert.equal(result.statusCode,200);return result.json().items.map((row:any)=>row.id);
 };
 assert((await list('')).includes(old),'a display name cannot mark an active user as retired');
 await query("UPDATE users SET active=false,email='retired:'||id WHERE id=$1",[peerId]);
 for(const suffix of ['','?includeGroups=true']){
  const ids=await list(suffix);assert(!ids.includes(old));assert(ids.includes(live));
  assert.equal(ids.includes(group.json().id),!!suffix);
 }
 const contacts=await request('GET','/conversations/group/contacts',tokenA);
 assert.equal(contacts.statusCode,200);assert(!contacts.json().items.some((row:any)=>row.id===peerId));
 const history=await request('GET',path,tokenA);assert.equal(history.statusCode,200);
 assert(history.json().items.some((row:any)=>row.id===sent.json().id));
});

test('city demo text replies survive retries and respect blocks',async()=>{
 const peer='city-local-'+randomUUID().replaceAll('-','')+'-3';
 await query("INSERT INTO users(id,email,name,password_hash,city_ids) VALUES($1,$1,'Fictional local','disabled',ARRAY['city-paris'])",[peer]);
 all.push(peer);
 const created=await request('POST','/conversations/direct',tokenA,{userId:peer,cityId:'city-paris'});
 assert.equal(created.statusCode,200);
 const path='/conversations/'+created.json().id+'/messages';
 const payload={clientMessageId:randomUUID(),type:'text',body:'在巴黎哪里适合拍照？'};
 const sent=await Promise.all([request('POST',path,tokenA,payload),request('POST',path,tokenA,payload)]);
 assert.ok(sent.every(r=>r.statusCode===200));
 assert.equal(sent[0].json().id,sent[1].json().id);
 const history=(await request('GET',path,tokenA)).json().items;
 assert.deepEqual(history.map((m:any)=>[m.senderId,m.sequence]),[[a,1],[peer,2]]);
 assert.match(history[1].body,/^在巴黎，/);
 assert.equal((await request('PUT','/blocks/'+peer,tokenA)).statusCode,200);
 assert.equal((await request('POST',path,tokenA,{...payload,clientMessageId:randomUUID()})).statusCode,403);
});

test('blocking prevents new conversations and messages in both directions',async()=>{
 assert.equal((await request('PUT',`/blocks/${a}`,tokenB)).statusCode,200);
 assert.equal((await request('GET','/blocks')).statusCode,401);
 const blockList=await request('GET','/blocks',tokenB);
 assert.equal(blockList.statusCode,200);
 assert.equal(blockList.headers['cache-control'],'private, no-store');
 assert.deepEqual(blockList.json().items.map(({id,name}:any)=>({id,name})),[{id:a,name:a}]);
 assert(blockList.json().items.every((item:any)=>Object.keys(item).every(key=>['id','name','avatar'].includes(key))));
 assert(!(await request('GET','/blocks',tokenA)).json().items.some((item:any)=>item.id===b));
 assert.deepEqual((await request('GET',`/blocks/${a}`,tokenB)).json(),{blockedByMe:true});
 assert.deepEqual((await request('GET',`/blocks/${b}`,tokenA)).json(),{blockedByMe:false});
 assert.equal((await request('POST','/conversations/direct',tokenA,{userId:b})).statusCode,403);
 assert.equal((await request('POST',`/conversations/${conversationId}/messages`,tokenB,{clientMessageId:randomUUID(),type:'text',body:'Blocked'})).statusCode,403);
 assert.equal((await request('DELETE',`/blocks/${a}`,tokenB)).statusCode,200);
 assert.deepEqual((await request('GET',`/blocks/${a}`,tokenB)).json(),{blockedByMe:false});
 assert.deepEqual((await request('GET','/blocks',tokenB)).json(),{items:[]});
});
test('private drafts never leak and stale candidates cannot overwrite edits',async()=>{
 const first=(await request('GET','/profile/draft',tokenA)).json();const forest={...DEFAULT_LAYOUT,theme:'forest'};
 const save=await request('PUT','/profile/draft',tokenA,{revision:first.revision,layout:forest});assert.equal(save.statusCode,200,save.body);
 assert.equal((await request('GET',`/users/${a}`)).json().layout.theme,'nocturne');
 assert.equal((await request('POST','/profile/publish',tokenA,{revision:first.revision})).statusCode,409);
 const publish=await request('POST','/profile/publish',tokenA,{revision:save.json().revision});assert.equal(publish.statusCode,200,publish.body);
 assert.equal((await request('GET',`/users/${a}`)).json().layout.theme,'forest');
 const jobId=randomUUID();await query("INSERT INTO layout_jobs(id,user_id,status,base_revision,base_layout,prompt,layout) VALUES($1,$2,'ready',$3,$4,'test candidate',$5)",[jobId,a,save.json().revision,JSON.stringify(forest),JSON.stringify({...DEFAULT_LAYOUT,theme:'ocean'})]);
 const next=await request('PUT','/profile/draft',tokenA,{revision:save.json().revision,layout:DEFAULT_LAYOUT});
 assert.equal((await request('POST',`/profile/jobs/${jobId}/apply`,tokenA,{revision:next.json().revision})).statusCode,409);
 assert.equal((await request('GET','/profile/draft',tokenA)).json().layout.theme,'nocturne');
 assert.equal((await request('GET',`/profile/jobs/${jobId}`,tokenB)).statusCode,404);
});
test('independent travel prompt cards save, publish and reject stale revisions',async()=>{
 const before=await request('GET','/profile/draft',tokenC);assert.equal(before.statusCode,200);const draft=before.json();
 const prompts=[{question:'我最爱的城市角落',answer:'清晨安静的河岸。'}];
 const layout={...draft.layout,blocks:[...draft.layout.blocks.filter((b:any)=>b.type!=='prompts'),{id:'card-prompts',type:'prompts',span:2,size:'compact',prompts}]};
 const saved=await request('PUT','/profile/draft',tokenC,{revision:draft.revision,layout});assert.equal(saved.statusCode,200);const revision=saved.json().revision;
 const published=await request('POST','/profile/publish',tokenC,{revision});assert.equal(published.statusCode,200);
 const profile=await request('GET',`/users/${c}`,tokenC);assert.equal(profile.statusCode,200);assert.deepEqual(profile.json().layout.blocks.find((b:any)=>b.type==='prompts').prompts,prompts);
 const stale=await request('PUT','/profile/draft',tokenC,{revision:draft.revision,layout});assert.equal(stale.statusCode,409);assert.equal(stale.json().code,'REVISION_CONFLICT');
 const unchanged=await request('GET',`/users/${c}`,tokenC);assert.deepEqual(unchanged.json().layout.blocks.find((b:any)=>b.type==='prompts').prompts,prompts);
});

test('bio and photo stories save independently and publish only owned public photos',async()=>{
 const before=(await request('GET','/me',tokenC)).json();
 const biography='喜欢城市漫步，愿意分享照片背后的故事。';
 const updated=await request('PATCH','/me',tokenC,{bio:biography});assert.equal(updated.statusCode,200,updated.body);
 assert.equal(updated.json().name,before.name);assert.deepEqual(updated.json().tags,before.tags);
 const photo=randomUUID(),foreign=randomUUID(),privatePhoto=randomUUID();
 for(const [id,owner,purpose]of [[photo,c,'public'],[foreign,a,'public'],[privatePhoto,c,'verification']])await query("INSERT INTO files(id,user_id,storage_key,mime,size,purpose) VALUES($1,$2,'test/photo-story','image/jpeg',1,$3)",[id,owner,purpose]);
 const draft=(await request('GET','/profile/draft',tokenC)).json();
 const caption={id:'photo-caption',type:'gallery',span:2,size:'expanded',title:'这张照片背后的故事',content:'清晨，沿着安静的河岸散步。',refs:[mediaUrl(photo)]};
 const second={...caption,id:'photo-caption-second-story',title:'旅行中最难忘的一刻',content:'另一段独立保存的照片故事。'};
 const layout={...draft.layout,blocks:[...draft.layout.blocks,caption,second]};
 const saved=await request('PUT','/profile/draft',tokenC,{revision:draft.revision,layout});assert.equal(saved.statusCode,200,saved.body);
 assert.equal((await request('POST','/profile/publish',tokenC,{revision:saved.json().revision})).statusCode,200);
 const published=(await request('GET',`/users/${c}`)).json();assert.equal(published.user.bio,biography);
 assert.deepEqual(published.layout.blocks.find((block:any)=>block.id==='photo-caption'),caption);
 assert.deepEqual(published.layout.blocks.find((block:any)=>block.id===second.id),second);
 assert.deepEqual(published.photoPreviews,{[mediaUrl(photo)]:`/api/v1/media/${photo}?preview=cover`});
 for(const id of [foreign,privatePhoto]){
  const invalid={...layout,blocks:[{...caption,refs:[mediaUrl(id)]}]};
  assert.equal((await request('PUT','/profile/draft',tokenC,{revision:saved.json().revision,layout:invalid})).statusCode,400);
 }
 const editedLayout={...layout,blocks:layout.blocks.map((block:any)=>block.id===caption.id?{...block,content:'已编辑的第一条故事。'}:block)};
 const edited=await request('PUT','/profile/draft',tokenC,{revision:saved.json().revision,layout:editedLayout});assert.equal(edited.statusCode,200,edited.body);
 assert.equal((await request('POST','/profile/publish',tokenC,{revision:edited.json().revision})).statusCode,200);
 const afterEdit=(await request('GET',`/users/${c}`)).json();assert.equal(afterEdit.layout.blocks.find((block:any)=>block.id===caption.id).content,'已编辑的第一条故事。');assert.deepEqual(afterEdit.layout.blocks.find((block:any)=>block.id===second.id),second);
 const remaining={...editedLayout,blocks:editedLayout.blocks.filter((block:any)=>block.id!==caption.id)};
 const removedOne=await request('PUT','/profile/draft',tokenC,{revision:edited.json().revision,layout:remaining});assert.equal(removedOne.statusCode,200,removedOne.body);
 assert.equal((await request('POST','/profile/publish',tokenC,{revision:removedOne.json().revision})).statusCode,200);
 const afterRemove=(await request('GET',`/users/${c}`)).json();assert(!afterRemove.layout.blocks.some((block:any)=>block.id===caption.id));assert.deepEqual(afterRemove.layout.blocks.find((block:any)=>block.id===second.id),second);
 const removed=await request('PUT','/profile/draft',tokenC,{revision:removedOne.json().revision,layout:draft.layout});assert.equal(removed.statusCode,200,removed.body);
 assert.equal((await request('POST','/profile/publish',tokenC,{revision:removed.json().revision})).statusCode,200);
 const restored=(await request('GET',`/users/${c}`)).json();assert.deepEqual(restored.layout.blocks,draft.layout.blocks.filter((block:any)=>block.type!=='packages'&&block.type!=='reviews'));assert.equal(restored.user.bio,biography);
 assert.equal(restored.photoPreviews?.[mediaUrl(photo)],undefined);
});

test('gallery references cannot expose private verification files or foreign media',async()=>{
 const fileId=randomUUID();await query("INSERT INTO files(id,user_id,storage_key,mime,size,purpose) VALUES($1,$2,'test/private','image/png',1,'verification')",[fileId,a]);
 const d=(await request('GET','/profile/draft',tokenA)).json();
 const layout={...DEFAULT_LAYOUT,blocks:[{id:'private-image',type:'gallery',span:2,size:'expanded',refs:[mediaUrl(fileId)]}]};
 assert.equal((await request('PUT','/profile/draft',tokenA,{revision:d.revision,layout})).statusCode,400);
 assert.equal((await request('GET',`/media/${fileId}`)).statusCode,403);
 layout.blocks[0].refs=['https://attacker.example/image.jpg'];
 assert.equal((await request('PUT','/profile/draft',tokenA,{revision:d.revision,layout})).statusCode,400);
 layout.blocks[0].refs=[`${config.publicBase}/api/v1/media/%broken`];
 const malformed=await request('PUT','/profile/draft',tokenA,{revision:d.revision,layout});
 assert.equal(malformed.statusCode,400);
 assert.equal(malformed.json().code,'INVALID_REFERENCE');
});
test('retired trip routes cannot write while existing chat messages remain readable',async()=>{
 const path=`/conversations/${conversationId}/trips`;
 for(const [method,url,token] of [
  ['GET',path,tokenA],['POST',path,tokenA],['PATCH','/trips/retired',tokenA],
  ['POST','/trips/retired/accept',tokenA],['POST','/trips/retired/confirm-end',tokenA],
  ['POST','/trips/retired/cancel',tokenA],['POST','/trips/retired/reviews',tokenA],
  ['GET','/admin/trips',tokenAdmin],['POST','/admin/trips/retired/action',tokenAdmin],
 ] as const)assert.equal((await request(method,url,token)).statusCode,404,url);
 const {last_sequence}=await one('SELECT last_sequence FROM conversations WHERE id=$1',[conversationId]) as {last_sequence:number};
 const payload={clientMessageId:randomUUID(),type:'trip',body:'A past city walk',data:{tripId:randomUUID()}};
 const messages=`/conversations/${conversationId}/messages`;
 const rejected=await request('POST',messages,tokenA,payload);
 assert.equal(rejected.statusCode,400);
 assert.equal(rejected.json().code,'TRIP_MESSAGE_NOT_ALLOWED');
 const legacy=await one(`INSERT INTO messages(conversation_id,sender_id,client_message_id,sequence,type,body,data)
  VALUES($1,$2,$3,$4,'trip',$5,$6) RETURNING id`,[conversationId,a,payload.clientMessageId,last_sequence+1,payload.body,JSON.stringify(payload.data)]);
 await query('UPDATE conversations SET last_sequence=$2 WHERE id=$1',[conversationId,last_sequence+1]);
 const history=(await request('GET',messages,tokenB)).json().items;
 assert(history.some((item:any)=>item.id===legacy?.id&&item.type==='trip'&&item.body===payload.body));
 assert.equal((await request('POST',messages,tokenA,payload)).json().id,legacy?.id);
});
test('only participants can report private message evidence',async()=>{
 const message=(await request('GET',`/conversations/${conversationId}/messages`,tokenA)).json().items[0];
 assert.equal((await request('POST','/reports',tokenC,{targetType:'message',targetId:message.id,reason:'Not my message'})).statusCode,404);
 assert.equal((await request('POST','/reports',tokenA,{targetType:'message',targetId:message.id,reason:'Please investigate this message'})).statusCode,200);
 const reports=(await request('GET','/admin/reports',tokenAdmin)).json();assert(reports.items.some((r:any)=>r.evidence?.message?.id===message.id));
});
test('random snapshots omit legacy test accounts and do not repeat people across pages',async()=>{
 const first=await request('GET','/cities/city-paris/people-feed',tokenA);assert.equal(first.statusCode,200,first.body);const page=first.json();assert(page.items.length>0);
 const ids=page.items.map((x:any)=>x.id);
 if(page.nextCursor!==null){
  const next=await request('GET',`/cities/city-paris/people-feed?feedId=${page.feedId}&cursor=${page.nextCursor}`,tokenA);assert.equal(next.statusCode,200,next.body);
  ids.push(...next.json().items.map((x:any)=>x.id));
 }else assert.equal(page.exhausted,true);
 assert(!ids.includes(b),'an existing direct peer is excluded');
 assert(ids.every((id:string)=>!/^(demo-|load-)/.test(id)));
 assert.equal(new Set(ids).size,ids.length);
});
test('an unconfigured model explicitly fails instead of generating a simulated layout',async()=>{
 if(config.llmKey)return;const d=(await request('GET','/profile/draft',tokenC)).json();const r=await request('POST','/profile/jobs',tokenC,{prompt:'Put photos first',baseRevision:d.revision});assert.equal(r.statusCode,503);assert.equal(r.json().code,'MODEL_NOT_CONFIGURED');
});
async function emailedCode(email:string,purpose:string){
 const mails=await mailTasks.getJobs(['waiting','active','completed','delayed'],0,200);
 const mail=mails.find(job=>job.data.to===email&&job.data.subject.includes(purpose));
 const code=mail?.data.text.match(/Code: (\d{6})/)?.[1];
 assert(code,'Expected a six-digit code in the test mail queue');
 return code;
}
test('signup requires a single-use email code and password changes revoke all sessions',async()=>{
 const email=`${prefix}-registered@yotrip.test`,original='Original password 2026!',changed='Changed password 2026!';
 const fields={email,birthDate:'1998-02-14',password:original,name:'Email flow test'};
 assert.equal((await request('POST','/auth/register',undefined,fields)).statusCode,400);
 assert.equal((await request('POST','/auth/register/code',undefined,{email,birthDate:'1998-02-14'})).statusCode,200);
 const signupCode=await emailedCode(email,'Registration');
 const wrongCode=signupCode==='000000'?'000001':'000000';
 assert.equal((await request('POST','/auth/register',undefined,{...fields,code:wrongCode})).json().code,'INVALID_EMAIL_CODE');
 assert.equal((await request('POST','/auth/register/code',undefined,{email,birthDate:'1998-02-14'})).statusCode,200);
 const signup={...fields,code:signupCode};
 const attempts=await Promise.all([request('POST','/auth/register',undefined,signup),request('POST','/auth/register',undefined,signup)]);
 assert.deepEqual(attempts.map(result=>result.statusCode).sort(),[200,400]);
 const account=attempts.find(result=>result.statusCode===200).json();
 all.push(account.user.id);
 assert.equal(account.user.accountType,'individual');assert.equal(account.user.verified,true);assert.equal(account.user.emailVerified,true);
 assert.equal((await request('GET',`/users/${account.user.id}`)).json().user.emailVerified,undefined);
 assert.equal((await request('POST','/auth/verify',undefined,{token:'retired-link'})).statusCode,404);
 assert.equal((await request('POST','/auth/reset',undefined,{token:'retired-link',password:changed})).statusCode,400);
 const refreshed=await instance.server.inject({method:'POST',url:'/api/v1/auth/refresh',headers:{authorization:'Bearer deliberately-expired'},payload:{refreshToken:account.refreshToken}});
 assert.equal(refreshed.statusCode,200,refreshed.body);
 assert.equal((await request('POST','/auth/refresh',undefined,{refreshToken:account.refreshToken})).statusCode,401);
 const forgot=await request('POST','/auth/forgot',undefined,{email});
 assert.deepEqual(forgot.json(),(await request('POST','/auth/forgot',undefined,{email:`${prefix}-missing@yotrip.test`})).json());
 const resetCode=await emailedCode(email,'Password reset');
 assert.equal((await request('POST','/me/email/verify',account.accessToken,{code:resetCode})).json().code,'INVALID_EMAIL_CODE');
 assert.equal((await request('POST','/auth/reset',undefined,{email,code:resetCode,password:changed})).statusCode,200);
 assert.equal((await request('POST','/auth/reset',undefined,{email,code:resetCode,password:original})).statusCode,400);
 assert.equal((await request('GET','/me',refreshed.json().accessToken)).statusCode,401);
 assert.equal((await request('POST','/auth/refresh',undefined,{refreshToken:refreshed.json().refreshToken})).statusCode,401);
 assert.equal((await request('POST','/auth/login',undefined,{email,password:original})).statusCode,401);
 assert.equal((await request('POST','/auth/login',undefined,{email,password:changed})).statusCode,200);
});
test('old accounts can verify their email and close it without losing counterpart chat history',async()=>{
 const email=`${prefix}-close@yotrip.test`,password='Fixture password 2026!',id=`${prefix}-close`;
 all.push(id);
 await query('INSERT INTO users(id,email,password_hash,name,verified) VALUES($1,$2,$3,$4,true)',[id,email,await hashPassword(password),'Closure test']);
 const login=(await request('POST','/auth/login',undefined,{email,password})).json();
 assert.equal(login.user.emailVerified,false);
 assert.equal(login.user.birthDateRequired,true);
 assert.equal((await request('GET','/conversations',login.accessToken)).json().code,'BIRTH_DATE_REQUIRED');
 const declare=(birthDate:string)=>request('POST','/me/birth-date',login.accessToken,{birthDate});
 assert.equal((await declare('2020-12-31')).json().code,'AGE_RESTRICTED');
 const attempts=await Promise.all([declare('1990-12-31'),declare('1991-01-01')]);
 assert.deepEqual(attempts.map(r=>r.statusCode).sort(),[200,409]);
 assert.equal((await request('GET','/me',login.accessToken)).json().birthDateRequired,false);
 assert.equal((await request('POST','/me/email/code',login.accessToken)).statusCode,200);
 const verification=await emailedCode(email,'Email verification');
 assert.equal((await request('POST','/me/email/verify',login.accessToken,{code:verification})).json().user.emailVerified,true);
 const credential=await credentialFixture(id);
 const granted=await request('POST','/verification',login.accessToken,{kind:'agency',photoId:credential.id,sharePhoto:true});
 assert.equal(granted.statusCode,200);
 assert.equal((await request('GET','/media/'+credential.id,tokenB)).statusCode,200);
 const application=await one("INSERT INTO verifications(user_id,kind,name,description) VALUES($1,'agency','Legacy','Pending') RETURNING id",[id]);
 const job=await one('INSERT INTO layout_jobs(user_id,base_revision,base_layout,prompt) VALUES($1,1,$2,$3) RETURNING id',[id,JSON.stringify(DEFAULT_LAYOUT),'Pending closure fixture']);
 const publication=await request('POST','/profile/publish',login.accessToken,{revision:1});
 assert.equal(publication.statusCode,200,publication.body);
 const direct=(await request('POST','/conversations/direct',tokenA,{userId:id})).json();
 const historyPath=`/conversations/${direct.id}/messages`;
 assert.equal((await request('POST',historyPath,tokenA,{type:'text',clientMessageId:randomUUID(),body:'History sample'})).statusCode,200);
 assert.equal((await request('POST','/me/closure',login.accessToken,{code:verification})).statusCode,400);
 assert.equal((await request('POST','/me/closure/code',login.accessToken)).statusCode,200);
 const closure=await emailedCode(email,'Account closure');
 assert.equal((await request('POST','/me/closure',login.accessToken,{code:closure})).statusCode,200);
 assert.equal((await request('GET','/me',login.accessToken)).statusCode,401);
 assert.equal((await one('SELECT birth_date FROM users WHERE id=$1',[id]))?.birth_date,null);
 assert.equal((await request('GET',`/users/${id}`)).statusCode,404);
 assert.equal(await one('SELECT revision FROM profile_publications WHERE user_id=$1',[id]),undefined);
 await assert.rejects(publishProfile(id,1),{status:401,code:'UNAUTHORIZED'});
 assert.equal((await one('SELECT status FROM layout_jobs WHERE id=$1',[job?.id]))?.status,'cancelled');
 assert.equal((await request('POST','/auth/login',undefined,{email,password})).statusCode,401);
 assert.equal((await request('POST',`/admin/users/${id}/action`,tokenAdmin,{action:'restore',reason:'Retry closed account'})).statusCode,404);
 assert.equal((await request('GET','/media/'+credential.id,tokenB)).statusCode,404);
 const applicationState=await one('SELECT status,reviewed_at FROM verifications WHERE id=$1',[application!.id]);
 assert.equal(applicationState?.status,'rejected');
 assert.ok(applicationState?.reviewed_at);
 assert.equal((await request('POST',`/admin/verifications/${application!.id}/decision`,tokenAdmin,{status:'approved'})).json().code,'ACCOUNT_UNAVAILABLE');
 assert.equal((await request('GET',historyPath,tokenA)).json().items[0].body,'History sample');
});
test('email challenges lock after five failed attempts',async()=>{
 const email=`${prefix}-limited@yotrip.test`;
 assert.equal((await request('POST','/auth/register/code',undefined,{email,birthDate:'1998-02-14'})).statusCode,200);
 const code=await emailedCode(email,'Registration');
 const fields={email,birthDate:'1998-02-14',password:'Test fixture 2026!',name:'Code attempt test'};
 for(let index=0;index<5;index++){
  const wrong=code==='000000'?'000001':'000000';
  assert.equal((await request('POST','/auth/register',undefined,{...fields,code:wrong})).statusCode,400);
 }
 assert.equal((await request('POST','/auth/register',undefined,{...fields,code})).statusCode,400);
});
async function credentialFixture(id:string){
 const image=await sharp({create:{width:25,height:18,channels:3,background:'white'}}).png().toBuffer();
 const file=await uploadFile({id},image,'image/png','credential');
 await approveMedia(file.id);
 return file;
}
test('one shared photo immediately certifies a guide while legacy review files remain private',async()=>{
 assert.equal((await request('GET','/health')).json().credentialPhotos,true);
 const png=await sharp({create:{width:30,height:20,channels:3,background:'white'}}).png().toBuffer();
 const upload=async(purpose:string)=>{
  const boundary=`yotrip-${randomUUID()}`;
  const payload=Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\n${purpose}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="pixel.png"\r\nContent-Type: image/png\r\n\r\n`),png,Buffer.from(`\r\n--${boundary}--\r\n`)]);
  const response=await instance.server.inject({method:'POST',url:'/api/v1/uploads',headers:{authorization:`Bearer ${tokenA}`,'content-type':`multipart/form-data; boundary=${boundary}`},payload});assert.equal(response.statusCode,200,response.body);return response.json();
 };
 await assert.rejects(uploadFile({id:a},png,'image/png','verification'),{code:'INVALID_PURPOSE'});
 // Recreate a pre-upgrade file without allowing clients to upload new review material.
 const privateFile=await upload('chat');
 await query("UPDATE files SET purpose='verification' WHERE id=$1",[privateFile.id]);
 const privatePath=`/media/${privateFile.id}`;
 assert.equal(new URL(mediaUrl(privateFile.id,'verification')).search,'');
 assert.equal((await request('GET',privatePath)).statusCode,403);
 assert.equal((await request('GET',privatePath+'?preview=cover')).statusCode,403);
 assert.equal((await request('GET',privatePath,tokenB)).statusCode,403);
 const reviewedFile=await request('GET',privatePath,tokenAdmin);
 assert.equal(reviewedFile.statusCode,200);
 assert.equal(reviewedFile.headers['cache-control'],'private, no-store');
 assert.equal((await request('GET',privatePath,tokenA)).statusCode,200);
 const privatePreview=await request('GET',privatePath+'?preview=cover',tokenA);
 assert.equal(privatePreview.headers['cache-control'],'private, no-store');
 assert.deepEqual(privatePreview.rawPayload,png);
 const photo=await upload('credential');
 await approveMedia(photo.id);
 const path='/media/'+photo.id;
 const candidate={kind:'guide',photoId:photo.id,sharePhoto:true};
 assert.equal((await request('GET',path,tokenB)).statusCode,404);
 assert.equal((await request('POST','/verification',tokenA,{...candidate,sharePhoto:false})).statusCode,400);
 assert.equal((await request('POST','/verification',tokenB,candidate)).statusCode,400);
 assert.equal((await request('POST','/verification',tokenA,{...candidate,photoId:privateFile.id})).statusCode,400);
 assert.equal((await request('POST','/verification',tokenA,{...candidate,fileIds:[privateFile.id]})).statusCode,400);
 await assert.rejects(uploadFile({id:a},Buffer.from('%PDF-old'),'application/pdf','credential'),{code:'INVALID_FILE'});
 await assert.rejects(uploadFile({id:a},Buffer.from([255,216,1]),'image/jpeg','credential'),{code:'INVALID_FILE'});
 const submitted=await request('POST','/verification',tokenA,candidate);
 assert.equal(submitted.statusCode,200,submitted.body);
 assert.equal(submitted.json().status,'approved');
 assert.equal((await request('POST','/admin/verifications/'+submitted.json().id+'/decision',tokenAdmin,{status:'approved'})).statusCode,409);
 assert.equal((await request('GET',path)).statusCode,401);
 for(const token of [tokenA,tokenB]){
  assert.equal((await request('GET','/users/'+a,token)).json().user.credentialPhotoId,photo.id);
  const result=await request('GET',path,token);
  assert.equal(result.statusCode,200);assert.equal(result.headers['cache-control'],'private, no-store');
  assert.equal((await sharp(result.rawPayload).metadata()).format,'webp');
 }
 await query('INSERT INTO blocks(user_id,blocked_id) VALUES($1,$2)',[a,b]);
 try{
  assert.equal((await request('GET',path,tokenB)).statusCode,404);
  assert.equal((await request('GET','/users/'+a,tokenB)).json().user.credentialPhotoId,undefined);
 }finally{await query('DELETE FROM blocks WHERE user_id=$1 AND blocked_id=$2',[a,b]);}
 assert.equal((await request('GET',privatePath,tokenB)).statusCode,403);
 const published=(await request('GET','/users/'+a)).json();
 assert.equal(published.user.guideVerified,true);
 assert.equal(published.user.credentialPhotoId,undefined);
 assert.equal(published.user.accountType,'guide');
 assert.equal(JSON.stringify(published).includes(privateFile.id),false);
 const chatFile=await upload('chat');assert(chatFile.url.includes('sig='));
 const address=new URL(chatFile.url);
 const signed=await request('GET',`/media/${chatFile.id}${address.search}`);
 assert.equal(signed.statusCode,200);
 assert.equal(signed.headers['cache-control'],'private, no-store');
 assert.equal((await request('POST',`/conversations/${conversationId}/messages`,tokenA,{clientMessageId:randomUUID(),type:'image',body:privateFile.url,data:{fileId:privateFile.id}})).statusCode,400);
 const publicFile=await upload('public');await approveMedia(publicFile.id);assert(!publicFile.url.includes('sig='));assert.equal((await request('GET',`/media/${publicFile.id}`)).statusCode,200);
 const d=(await request('GET','/profile/draft',tokenA)).json();const layout={...DEFAULT_LAYOUT,blocks:[{id:'own-image',type:'gallery',span:2,size:'expanded',refs:[publicFile.url]}]};
 assert.equal((await request('PUT','/profile/draft',tokenA,{revision:d.revision,layout})).statusCode,200);
});
test('story covers and detail previews reduce photo transfers and retain the original',async()=>{
 const original=await readFile(new URL('../assets/photos/places/marseille.jpg',import.meta.url));
 const file=await uploadFile({id:a},original,'image/jpeg','public');
 await approveMedia(file.id);
 const external='https://images.example.test/trip.jpg';
 const denied=await request('POST','/posts',tokenA,{cityId:'city-paris',title:'Photo previews',body:'Original travel photo',images:[file.url,external]});
 assert.equal(denied.json().code,'INVALID_UPLOAD');
 const created=await approveStory(await request('POST','/posts',tokenA,{cityId:'city-paris',title:'Photo previews',body:'Original travel photo',images:[file.url]}));
 assert.equal(created.statusCode,200,created.body);
 const post=created.json();
 assert.deepEqual(post.images,[file.url]);
 const read=await request('GET',`/posts/${post.id}`);
 const {cover,details}=read.json().imagePreviews;
 assert.equal(details.length,1);
 for(const [path,maxEdge] of [[cover,480],[details[0],1080]] as const){
  const preview=await request('GET',path.replace(/^\/api\/v1/,''));
  assert.equal(preview.statusCode,200);
  assert.equal(preview.headers['content-type'],'image/webp');
  assert.equal(preview.headers['cache-control'],'private, no-store');
  assert(preview.rawPayload.length<original.length/2);
  const {width,height}=await sharp(preview.rawPayload).metadata();
  assert.equal(Math.max(width!,height!),maxEdge);
 }
 assert.deepEqual((await request('GET',`/media/${file.id}`)).rawPayload,original);
 const seed=await request('GET','/seed/city/marseille.jpg?preview=cover');
 assert.equal(seed.headers['content-type'],'image/webp');
});
const countryId=`${prefix}-country`,cityA=`${prefix}-city-a`,cityB=`${prefix}-city-b`,attractionId=`${prefix}-attraction`;
test('administrators maintain localized place hierarchies with coordinates and audit records',async()=>{
 const country={id:countryId,kind:'country',name:{zh:'测试国家',en:'Test Country'},lat:20,lng:30,description:{zh:'',en:''},aliases:['测试别称','Country Alias']};
 assert.equal((await request('POST','/admin/places',tokenA,country)).statusCode,403);
 const created=await request('POST','/admin/places',tokenAdmin,country);assert.equal(created.statusCode,200,created.body);testPlaces.push(countryId);
 assert.equal(created.json().country,'Test Country');
 const city={kind:'city',parentId:countryId,name:{zh:'测试城市',en:'Test City'},lat:21,lng:31,description:{zh:'测试介绍',en:'Test description'},aliases:['城市别名','Walking City']};
 const first=await request('POST','/admin/places',tokenAdmin,{...city,id:cityA});assert.equal(first.statusCode,200,first.body);testPlaces.push(cityA);
 const second=await request('POST','/admin/places',tokenAdmin,{...city,id:cityB,name:{zh:'第二城市',en:'Second City'}});assert.equal(second.statusCode,200,second.body);testPlaces.push(cityB);
 assert.equal((await request('POST','/admin/places',tokenAdmin,{...city,lat:91})).statusCode,400);
 assert.equal((await request('POST','/admin/places',tokenAdmin,{...city,parentId:cityA})).statusCode,400);
 const attraction=await request('POST','/admin/places',tokenAdmin,{...city,id:attractionId,kind:'attraction',parentId:cityA,name:{zh:'测试景点',en:'Test Attraction'}});assert.equal(attraction.statusCode,200,attraction.body);testPlaces.push(attractionId);
 assert.equal((await request('PATCH',`/admin/places/${attractionId}`,tokenAdmin,{parentId:countryId})).statusCode,400);
 assert.equal((await request('PATCH',`/admin/places/${cityA}`,tokenAdmin,{kind:'country',parentId:null})).statusCode,409);
 assert.equal((await request('PATCH',`/admin/places/${countryId}`,tokenAdmin,{parentId:countryId})).statusCode,400);
 const renamed=await request('PATCH',`/admin/places/${countryId}`,tokenAdmin,{name:{zh:'新测试国家',en:'Renamed Country'}});assert.equal(renamed.statusCode,200,renamed.body);
 assert.equal((await request('GET',`/places/${cityA}`)).json().country,'Renamed Country');assert.equal((await request('GET',`/places/${attractionId}`)).json().country,'Renamed Country');
 assert.equal((await request('PATCH',`/admin/places/${cityA}`,tokenAdmin,{aliases:['漫步城市','Walking Alias']})).statusCode,200);
 assert((await request('GET','/places?q=Walking%20Alias')).json().items.some((p:any)=>p.id===cityA));
 const audit=(await request('GET','/admin/audit',tokenAdmin)).json().items;assert(audit.some((r:any)=>r.targetId===cityA&&r.action==='place.create'));assert(audit.some((r:any)=>r.targetId===cityA&&r.action==='place.update'));
});
test('multi-city coverage remains random and fixed for the whole feed round',async()=>{
 await query("UPDATE users SET provider_status='approved',account_type='guide',city_ids=$2 WHERE id=$1",[a,[cityA]]);
 await query("UPDATE users SET provider_status='approved',account_type='guide',city_ids=$2 WHERE id=$1",[b,[cityA,cityB]]);
 const saved=await request('PATCH','/me',tokenC,{cityIds:[cityB]});
 assert.equal(saved.statusCode,200,saved.body);
 assert.equal(saved.json().providerStatus,'none');
 const any=(await request('GET',`/cities/${cityA}/people-feed?cityIds=${cityB},${cityA}&coverage=any`,tokenAdmin)).json();assert.deepEqual(new Set(any.items.map((p:any)=>p.id)),new Set([a,b,c]));
 const all=(await request('GET',`/cities/${cityA}/people-feed?cityIds=${cityA},${cityB}&coverage=all`,tokenAdmin)).json();assert.deepEqual(all.items.map((p:any)=>p.id),[b]);
 const continued=await request('GET',`/cities/${cityA}/people-feed?feedId=${any.feedId}&cursor=0`,tokenAdmin);assert.equal(continued.statusCode,200,continued.body);assert.equal(continued.json().items.length,3);
 assert.equal((await request('GET',`/cities/${cityA}/people-feed?feedId=${any.feedId}&cursor=0&cityIds=${cityA}`,tokenAdmin)).statusCode,409);
 assert.equal((await request('GET',`/cities/${cityA}/people-feed?feedId=${any.feedId}&cursor=0&coverage=all`,tokenAdmin)).statusCode,409);
 const reordered=await request('GET',`/cities/${cityA}/people-feed?feedId=${any.feedId}&cursor=0&cityIds=${cityA},${cityB}&coverage=any`,tokenAdmin);assert.equal(reordered.statusCode,200,reordered.body);
 const single=(await request('GET',`/cities/${cityA}/people-feed`,tokenAdmin)).json();assert.deepEqual(new Set(single.items.map((p:any)=>p.id)),new Set([a,b]));
 const otherCity=await request('GET',`/cities/${cityB}/people-feed`,tokenAdmin);
 assert.equal(otherCity.statusCode,200,otherCity.body);
 assert.equal(otherCity.headers['cache-control'],'private, no-store');
 assert.deepEqual(new Set(otherCity.json().items.map((p:any)=>p.id)),new Set([b,c]));
 const adminCities=(await one('SELECT city_ids FROM users WHERE id=$1',[admin]))!.city_ids;
 await query('UPDATE users SET city_ids=$2 WHERE id=$1',[admin,[cityB]]);
 try{
  const localFeed=`/cities/${cityB}/people-feed`;
  const beforeBlock=(await request('GET',localFeed,tokenC)).json();
  assert.ok(beforeBlock.items.some((person:any)=>person.id===admin));
  assert.equal((await request('PUT',`/blocks/${c}`,tokenAdmin)).statusCode,200);
  for(const [token,peer,previous] of [[tokenAdmin,c,otherCity.json()],[tokenC,admin,beforeBlock]]){
   for(const path of [localFeed,`${localFeed}?feedId=${previous.feedId}&cursor=0`]){
    const result=await request('GET',path,token);
    assert.equal(result.statusCode,200,result.body);
    assert.ok(!result.json().items.some((person:any)=>person.id===peer),'a block excludes both sides on new rounds and existing pages');
   }
  }
  const event=await one("SELECT user_ids,data FROM outbox WHERE event='people-feed.changed' AND user_ids @> $1::text[] ORDER BY created_at DESC LIMIT 1",[[admin,c]]);
  assert.deepEqual(new Set(event?.user_ids),new Set([admin,c]));
  assert.deepEqual(event?.data,{},'the refresh event does not reveal the block direction');
 }finally{
  assert.equal((await request('DELETE',`/blocks/${c}`,tokenAdmin)).statusCode,200);
  await query('UPDATE users SET city_ids=$2 WHERE id=$1',[admin,adminCities]);
 }
 assert.ok((await request('GET',`/cities/${cityB}/people-feed`,tokenAdmin)).json().items.some((person:any)=>person.id===c));
 const individual=otherCity.json().items.find((person:any)=>person.id===c);
 assert.equal(individual.accountType,'individual');
 assert.equal(individual.providerStatus,'none');
 assert.deepEqual(individual.cityIds,[cityB]);
 for(const key of ['priceRange','quote','experienceYears'])assert.equal(Object.hasOwn(individual,key),false,key);
 assert.equal(individual.guideVerified,false);
 const removed=await request('PATCH','/me',tokenC,{cityIds:[]});
 assert.equal(removed.statusCode,200,removed.body);
 const refreshed=await request('GET',`/cities/${cityB}/people-feed?feedId=${otherCity.json().feedId}&cursor=0`,tokenAdmin);
 assert.equal(refreshed.statusCode,200,refreshed.body);
 assert.deepEqual(refreshed.json().items.map((p:any)=>p.id),[b]);
 await query('UPDATE users SET city_ids=$2 WHERE id=$1',[b,[cityB]]);
 assert.equal((await request('GET',`/cities/${cityA}/people-feed?feedId=${all.feedId}&cursor=0`,tokenAdmin)).json().items.length,0);
 assert.equal((await request('GET',`/cities/${cityA}/people-feed?coverage=rank`,tokenAdmin)).statusCode,400);
 assert.equal((await request('GET',`/cities/${cityA}/people-feed?cityIds=unknown-city`,tokenAdmin)).statusCode,400);

 await query('UPDATE users SET city_ids=$2 WHERE id=$1',[b,[cityA,cityB]]);
 const joined=await request('POST','/conversations/direct',tokenB,{userId:admin});
 assert.equal(joined.statusCode,200,joined.body);
 const thread=`/conversations/${joined.json().id}`;
 const cachedPath=`/cities/${cityB}/people-feed?feedId=${otherCity.json().feedId}&cursor=0`;
 assert.deepEqual((await request('GET',cachedPath,tokenAdmin)).json().items,[],'an open chat is removed from the cached round');
 const removedChat=await request('PUT',`${thread}/list-state`,tokenAdmin,{state:'removed',sequence:0});
 assert.equal(removedChat.statusCode,200,removedChat.body);
 const cached=await request('GET',cachedPath,tokenAdmin);
 assert.equal(cached.statusCode,200,cached.body);
 assert.deepEqual(cached.json().items.map((item:any)=>item.id),[b],'the removed chat allows the peer back into an existing snapshot');
 const fresh=await request('GET',`/cities/${cityA}/people-feed?cityIds=${cityA},${cityB}`,tokenAdmin);
 assert.equal(fresh.statusCode,200,fresh.body);
 assert.deepEqual(new Set(fresh.json().items.map((item:any)=>item.id)),new Set([a,b]));
 const savedRemoval=await one("SELECT state FROM conversation_list_preferences WHERE conversation_id=$1 AND user_id=$2",[joined.json().id,b]);
 assert.equal(savedRemoval,undefined,'only the viewer has removed the chat');
 const message=await request('POST',`${thread}/messages`,tokenB,{clientMessageId:randomUUID(),type:'text',body:'Hello again'});
 assert.equal(message.statusCode,200,message.body);
 assert.deepEqual((await request('GET',cachedPath,tokenAdmin)).json().items,[],'a new message makes the chat visible again');
 const removedAgain=await request('PUT',`${thread}/list-state`,tokenAdmin,{state:'removed',sequence:message.json().sequence});
 assert.equal(removedAgain.statusCode,200,removedAgain.body);
 assert.deepEqual((await request('GET',cachedPath,tokenAdmin)).json().items.map((item:any)=>item.id),[b]);
 const rejoined=await request('POST','/conversations/direct',tokenAdmin,{userId:b,cityId:cityB});
 assert.equal(rejoined.statusCode,200,rejoined.body);
 assert.equal(rejoined.json().id,joined.json().id,'joining again resolves to the same conversation');
 assert.equal(rejoined.json().listState,'removed');
 assert.deepEqual((await request('GET',cachedPath,tokenAdmin)).json().items.map((item:any)=>item.id),[b]);
 const restored=await request('POST','/conversations/direct',tokenAdmin,{userId:b,cityId:cityB,restoreRemoved:true});
 assert.equal(restored.statusCode,200,restored.body);
 assert.equal(restored.json().id,joined.json().id);
 assert.deepEqual((await request('GET',cachedPath,tokenAdmin)).json().items,[],'right-swiping the card restores the conversation and excludes the peer');
 const visibleAgain=await request('GET','/conversations?includeGroups=true',tokenAdmin);
 assert.ok(visibleAgain.json().items.some((item:any)=>item.id===joined.json().id),'the restored chat is available to search');
});

test('community author controls and block visibility agree across accounts',async()=>{
 const draft={cityId:'city-paris',title:'Community author controls',body:'Original story',images:[]};
 const published=await approveStory(await request('POST','/posts',tokenA,draft));
 assert.equal(published.statusCode,200);
 const path='/posts/'+published.json().id;
 const search=(q:string,viewer?:string)=>request('GET','/posts?'+new URLSearchParams({q,userId:a}),viewer);
 for(const term of ['AUTHOR CONTROLS',published.json().author.name,'巴黎','Paris','France']){
  const result=await search(term);
  assert.equal(result.statusCode,200);
  assert.ok(result.json().items.some((p:any)=>p.id===published.json().id),term);
 }
 for(const filter of [{cityId:'city-paris'},{countryId:'country-france'}]){
  const result=await request('GET','/posts?'+new URLSearchParams({...filter,q:'AUTHOR CONTROLS',userId:a}));
  assert.equal(result.statusCode,200,result.body);
  assert.ok(result.json().items.some((p:any)=>p.id===published.json().id));
 }
 const differentCountry=await request('GET','/posts?'+new URLSearchParams({countryId:'country-japan',q:'AUTHOR CONTROLS',userId:a}));
 assert.equal(differentCountry.statusCode,200,differentCountry.body);
 assert.deepEqual(differentCountry.json().items,[]);
 assert.ok(!(await search('Original story')).json().items.some((p:any)=>p.id===published.json().id));
 const comments=path+'/comments';
 const posted=await request('POST',comments,tokenB,{body:'Original comment'});
 assert.equal(posted.statusCode,200);
 const comment=comments+'/'+posted.json().id;
 assert.equal((await request('PATCH',path,tokenC,{title:'Another author'})).statusCode,404);
 assert.equal((await request('DELETE',comment,tokenC)).statusCode,404);
 assert.equal((await request('PUT',path+'/like',tokenB)).statusCode,200);
 assert.equal((await approveStory(await request('PATCH',path,tokenA,{body:'Edited story'}))).statusCode,200);
 assert.equal((await request('PATCH',comment,tokenB,{body:'Edited comment'})).statusCode,404);
 for(const viewer of [tokenA,tokenB,tokenC,undefined]){
  const story=(await request('GET',path,viewer)).json();
  assert.equal(story.createdAt,published.json().createdAt);
  assert.equal(story.body,'Edited story');
  assert.equal(story.likes,1);
  const page=(await request('GET',comments,viewer)).json();
  assert.equal(page.items[0].body,'Original comment');
  assert.equal(page.total,1);
 }
 await request('PUT','/blocks/'+a,tokenB);
 try{
  assert.equal((await search('Community author controls',tokenB)).json().items.length,0);
  assert.equal((await request('GET',comments,tokenB)).statusCode,404);
  assert.equal((await request('POST',comments,tokenB,{body:'Blocked'})).statusCode,404);
  assert.equal((await request('PUT',path+'/like',tokenB)).statusCode,404);
  assert.equal((await request('GET',comments,tokenC)).statusCode,200);
 }finally{await request('DELETE','/blocks/'+a,tokenB);}
 assert.equal((await request('DELETE',comment,tokenB)).statusCode,200);
 assert.equal((await request('DELETE',comment,tokenB)).statusCode,200);
 assert.deepEqual((await request('GET',comments,tokenC)).json(),{items:[],nextCursor:null,total:0});
 await query(`INSERT INTO comments(id,post_id,user_id,body)
  SELECT $1||'-reply-'||n,$1,CASE WHEN n=202 THEN $3 ELSE $2 END,'Count fixture'
  FROM generate_series(1,202) n`,[published.json().id,a,b]);
 await request('PUT','/blocks/'+b,tokenC);
 try{
  const newest=(await request('GET',comments,tokenC)).json();
  assert.equal(newest.items.length,200);
  assert.equal(newest.total,201);
  const older=(await request('GET',comments+'?'+new URLSearchParams({before:newest.nextCursor}),tokenC)).json();
  assert.equal(older.items.length,1);
  assert.equal(older.total,undefined);
 }finally{await request('DELETE','/blocks/'+b,tokenC);}
 assert.equal((await request('DELETE',path,tokenA)).statusCode,200);
 assert.equal((await request('DELETE',path,tokenA)).statusCode,200);
 assert.equal((await request('GET',path)).statusCode,404);
 assert.equal((await request('POST','/admin'+path+'/action',tokenAdmin,{action:'restore',reason:'Regression test'})).statusCode,404);
});

test('profile footprints combine all visible story pages with manually selected cities',async()=>{
 const owner=prefix+'-journal';
 all.push(owner);
 const [account]=await query('INSERT INTO users(id,email,password_hash,name,verified,city_ids,birth_date) VALUES($1,$2,$3,$4,true,$5,\'1998-02-14\') RETURNING *',
  [owner,owner+'@example.test','unused-fixture','Journal fixture',['city-beijing']]);
 const ownToken=(await new AppService().tokens(account)).accessToken;
 await query(`INSERT INTO posts(id,user_id,city_id,title,body,hidden,deleted_at,created_at)
  SELECT $1||'-story-'||n,$1,CASE WHEN n<=12 THEN 'city-paris' WHEN n<=22 THEN 'city-london' ELSE 'city-tokyo' END,
   'Travel story','Profile count fixture',n=23,CASE WHEN n=24 THEN now() END,now()-n*interval '1 minute'
  FROM generate_series(1,24) n`,[owner]);
 const path='/users/'+owner;
 const summary=(profile:any)=>profile.footprints.cities.map(({city,storyCount}:any)=>[city.id,storyCount]);
 const profile=(await request('GET',path)).json();
 assert.deepEqual(profile.storyStats,{storyCount:22,cityCount:2});
 assert.equal(profile.posts.length,20);
 assert.equal(profile.posts[0].id,owner+'-story-1');
 assert.deepEqual(summary(profile),[['city-paris',12],['city-london',10]]);
 const manualPath='/me/footprint-cities';
 assert.equal((await request('PUT',manualPath,tokenUnverified,{cityIds:[]})).statusCode,403);
 assert.equal((await request('PUT',manualPath,ownToken,{cityIds:['country-france']})).statusCode,400);
 const saved=await request('PUT',manualPath,ownToken,{cityIds:['city-tokyo','city-paris','city-tokyo','city-shanghai']});
 assert.equal(saved.statusCode,200,saved.body);
 assert.deepEqual(saved.json().cityIds,['city-tokyo','city-paris','city-shanghai']);
 const publicView=(await request('GET',path)).json();
 assert.deepEqual(summary(publicView),[['city-paris',12],['city-london',10],['city-shanghai',0],['city-tokyo',0]]);
 assert.equal(publicView.footprints.manualCityIds,undefined);
 assert.deepEqual((await request('GET',path,ownToken)).json().footprints.manualCityIds,saved.json().cityIds);
 assert.deepEqual(publicView.user.cityIds,['city-beijing']);
 assert.equal((await request('PUT','/blocks/'+owner,tokenB)).statusCode,200);
 try{
  const blocked=(await request('GET',path,tokenB)).json();
  assert.deepEqual(blocked.storyStats,{storyCount:0,cityCount:0});
  assert.deepEqual(blocked.posts,[]);
  assert.deepEqual(blocked.footprints,{cities:[],photoCityBinding:true});
 }finally{await request('DELETE','/blocks/'+owner,tokenB);}
 const post='/posts/'+owner+'-story-1';
 const cover='/api/v1/seed/city/sydney.jpg';
 const moved=await approveStory(await request('PATCH',post,ownToken,{cityId:'city-sydney',images:[cover]}));
 assert.equal(moved.statusCode,200,moved.body);
 const movedProfile=(await request('GET',path)).json();
 assert.deepEqual(summary(movedProfile)[0],['city-sydney',1]);
 assert.equal(movedProfile.footprints.cities[0].cover,cover+'?preview=cover');
 assert.equal((await request('DELETE',post,ownToken)).statusCode,200);
 assert.deepEqual(summary((await request('GET',path)).json()),[['city-paris',11],['city-london',10],['city-shanghai',0],['city-tokyo',0]]);
 assert.equal((await request('PUT',manualPath,ownToken,{cityIds:[]})).statusCode,200);
 assert.deepEqual(summary((await request('GET',path)).json()),[['city-paris',11],['city-london',10]]);
 const [photo,newPhoto]=[randomUUID(),randomUUID()];
 for(const id of [photo,newPhoto])await query("INSERT INTO files(id,user_id,storage_key,mime,size,purpose) VALUES($1,$2,'fixture/footprint-photo','image/jpeg',1,'public')",[id,owner]);
 let draft=(await request('GET','/profile/draft',ownToken)).json();
 const gallery={id:'gallery',type:'gallery',span:2,size:'compact',refs:[photo]};
 const saveGallery=async(photoCityIds:Record<string,string>,refs=[photo])=>request('PUT','/profile/draft',ownToken,{revision:draft.revision,
  layout:{...draft.layout,blocks:[{...gallery,refs,photoCityIds}]}});
 assert.equal((await saveGallery({[photo]:'country-france'})).statusCode,400);
 const photoDraft=await saveGallery({[photo]:'city-sydney'});
 assert.equal(photoDraft.statusCode,200,photoDraft.body);
 draft=photoDraft.json();
 assert.deepEqual(summary((await request('GET',path)).json()),[['city-paris',11],['city-london',10]]);
 assert.equal((await request('POST','/profile/publish',ownToken,{revision:draft.revision})).statusCode,200);
 const bound=(await request('GET',path)).json();
 assert.deepEqual(bound.layout.blocks[0].photoCityIds,{[photo]:'city-sydney'});
 assert.deepEqual(summary(bound),[['city-paris',11],['city-london',10],['city-sydney',0]]);
 assert.equal((await request('PUT','/blocks/'+owner,tokenB)).statusCode,200);
 try{
  const blocked=(await request('GET',path,tokenB)).json();
  assert.deepEqual(blocked.footprints.cities,[]);
  assert.equal(blocked.layout.blocks[0].photoCityIds,undefined);
 }finally{await request('DELETE','/blocks/'+owner,tokenB);}
 const legacyDraft=await saveGallery(draft.layout.blocks[0].photoCityIds,[newPhoto,photo]);
 assert.equal(legacyDraft.statusCode,200,legacyDraft.body);
 draft=legacyDraft.json();
 assert.deepEqual(draft.layout.blocks[0].photoCityIds,{[photo]:'city-sydney'});
 const rebound=await saveGallery({[photo]:'city-sydney',[newPhoto]:'city-london'},[newPhoto]);
 assert.equal(rebound.statusCode,200,rebound.body);
 assert.deepEqual(rebound.json().layout.blocks[0].photoCityIds,{[newPhoto]:'city-london'});
 assert.equal((await request('POST','/profile/publish',ownToken,{revision:rebound.json().revision})).statusCode,200);
 assert.deepEqual(summary((await request('GET',path)).json()),[['city-paris',11],['city-london',10]]);
});

test('groups require eligible contacts and restrict history and sends to current members',async()=>{
 const direct=await request('POST','/conversations/direct',tokenA,{userId:c,cityId:'city-paris'});
 assert.equal(direct.statusCode,200);
 const groupInput={title:'Weekend travellers',memberIds:[b,c,c]};
 assert((await groupContactIds(tokenA)).includes(c));
 const {id:directId,lastSequence}=direct.json();
 assert.equal((await request('PUT',`/conversations/${directId}/list-state`,tokenA,{state:'removed',sequence:lastSequence})).statusCode,200);
 assert(!(await groupContactIds(tokenA)).includes(c));
 assert((await groupContactIds(tokenC)).includes(a),'one participant cannot remove the other participant’s eligible contact');
 const hiddenContact=await request('POST','/conversations/group',tokenA,groupInput);
 assert.equal(hiddenContact.statusCode,400);
 assert.equal(hiddenContact.json().code,'INVALID_GROUP_CONTACTS');
 assert.equal((await request('POST','/conversations/direct',tokenA,{userId:c,restoreRemoved:true})).statusCode,200);
 assert((await groupContactIds(tokenA)).includes(c));
 assert.equal((await request('POST','/conversations/group',tokenC,{title:'Non-contacts',memberIds:[a,admin]})).statusCode,400);
 await request('PUT','/blocks/'+c,tokenB);
 try{assert.equal((await request('POST','/conversations/group',tokenA,groupInput)).statusCode,403);}
 finally{await request('DELETE','/blocks/'+c,tokenB);}
 const result=await request('POST','/conversations/group',tokenA,groupInput);
 assert.equal(result.statusCode,200);
 const group=result.json();
 const path='/conversations/'+group.id;
 assert.equal(group.kind,'group');
 assert.deepEqual(new Set((await request('GET',path+'/members',tokenB)).json().items.map((u:any)=>u.id)),new Set([a,b,c]));
 const legacy=(await request('GET','/conversations',tokenA)).json();
 assert(!legacy.items.some((item:any)=>item.id===group.id));
 assert(!Object.hasOwn(legacy,'groupsEnabled'));
 assert.equal((await request('GET','/conversations?includeGroups=true',tokenA)).json().blockListEnabled,true);
 const unread=async(token:string)=>(await request('GET','/conversations?includeGroups=true',token)).json().items.find((item:any)=>item.id===group.id)?.unread;
 const message={type:'text',body:'First group message',clientMessageId:randomUUID()};
 const sent=await request('POST',path+'/messages',tokenA,message);
 assert.equal(sent.statusCode,200);
 assert.equal((await request('POST',path+'/messages',tokenA,message)).json().id,sent.json().id);
 assert.equal(sent.json().senderName,a);
 assert.equal((await request('GET',path+'/messages',tokenB)).json().items.length,1);
 assert.equal(await unread(tokenB),1);
 assert.equal((await request('PUT',path+'/read',tokenB,{sequence:sent.json().sequence})).statusCode,200);
 assert.equal(await unread(tokenB),0);
 assert.equal(await unread(tokenC),1);
 assert.equal((await request('PUT',path+'/list-state',tokenB,{state:'removed',sequence:sent.json().sequence})).statusCode,200);
 assert.equal(await unread(tokenB),undefined);
 assert.equal(await unread(tokenC),1);
 const withRemoved=async(token:string)=>(await request('GET','/conversations?includeGroups=true&includeRemoved=true',token)).json().items.find((item:any)=>item.id===group.id);
 assert.equal(await withRemoved(tokenB),undefined,'the retired search flag cannot expose a removed group');
 assert.equal(await withRemoved(tokenAdmin),undefined,'search preserves group membership checks');
 assert.equal((await request('GET',path+'/messages',tokenB)).json().items.length,1);
 assert.equal((await request('GET',path+'/messages',tokenAdmin)).statusCode,404);
 assert.equal((await request('POST',path+'/messages',tokenAdmin,message)).statusCode,404);
 assert.equal((await request('POST',path+'/messages',tokenB,{...message,type:'image'})).statusCode,400);
 assert.equal((await request('GET',path+'/trips',tokenA)).statusCode,404);
 assert.equal((await request('DELETE',path+'/members/me',tokenC)).statusCode,200);
 assert.equal(await withRemoved(tokenC),undefined,'a former member cannot find the group through search');
 assert.equal((await request('GET',path+'/messages',tokenC)).statusCode,404);
 assert.equal((await request('PUT',path+'/read',tokenC,{sequence:1})).statusCode,404);
 assert.equal((await request('PUT',path+'/list-state',tokenC,{state:'unread'})).statusCode,404);
 assert.equal((await request('POST',path+'/messages',tokenB,{...message,body:'Group continues'})).statusCode,200);
 assert.equal(await unread(tokenB),undefined,'sending a message does not restore the sender’s own group');
 assert.equal((await request('GET',path+'/messages?after=1',tokenA)).json().items[0].senderName,b);
 assert.equal((await request('POST',path+'/messages',tokenA,{...message,clientMessageId:randomUUID(),body:'A reply from another member'})).statusCode,200);
 assert.equal(await unread(tokenB),1);
});

test('conversation list preferences are private, preserve read positions, and do not hide newer messages',async()=>{
 const result=await request('POST','/conversations/direct',tokenA,{userId:c,cityId:'city-paris'});
 assert.equal(result.statusCode,200);
 const {id}=result.json();
 const path='/conversations/'+id;
 const state=(token:string,body:unknown)=>request('PUT',path+'/list-state',token,body);
 const listed=async(token:string)=>(await request('GET','/conversations?includeGroups=true',token)).json().items.find((item:any)=>item.id===id);
 const sendMessage=(body:string)=>request('POST',path+'/messages',tokenC,{clientMessageId:randomUUID(),type:'text',body});
 const message=await sendMessage('Read and mark unread');
 assert.equal(message.statusCode,200);
 const sequence=message.json().sequence;
 assert.equal((await request('PUT',path+'/read',tokenA,{sequence})).statusCode,200);
 assert.equal((await state(tokenAdmin,{state:'unread'})).statusCode,404);
 assert.equal((await state(tokenA,{state:'unread'})).statusCode,200);
 assert.equal((await listed(tokenA)).listState,'unread');
 assert.equal((await listed(tokenA)).unread,0);
 assert.equal((await listed(tokenC)).listState,null);
 assert.equal((await request('GET',path+'/messages',tokenC)).json().peerReadSequence,sequence);
 assert.equal((await state(tokenA,{state:'default'})).statusCode,200);
 assert.equal((await state(tokenA,{state:'unread',onlyIfUnset:true})).statusCode,200);
 assert.equal((await listed(tokenA)).listState,'default');
 assert.equal((await state(tokenA,{state:'removed',sequence:sequence+1})).statusCode,400);
 assert.equal((await state(tokenA,{state:'removed',sequence})).statusCode,200);
 assert.equal(await listed(tokenA),undefined);
 const withRemoved=await request('GET','/conversations?includeGroups=true&includeRemoved=true',tokenA);
 assert.equal(withRemoved.statusCode,200,withRemoved.body);
 assert.equal(withRemoved.json().items.find((item:any)=>item.id===id),undefined,'the retired search flag cannot expose a removed chat');
 const removedProfile=(await request('GET',`/users/${c}`,tokenA)).json();
 assert.equal(removedProfile.hasDirectConversation,true,'a removed chat is still an existing conversation');
 assert.equal(removedProfile.hasVisibleDirectConversation,false,'the profile action is available only to the participant who removed the chat');
 assert.equal((await request('GET',`/users/${a}`,tokenC)).json().hasVisibleDirectConversation,true);
 assert.ok(await listed(tokenC));
 assert.equal((await request('GET',path+'/messages',tokenA)).json().items.at(-1).body,'Read and mark unread');
 const own=await request('POST',path+'/messages',tokenA,{clientMessageId:randomUUID(),type:'text',body:'A message from the person who removed the chat'});
 assert.equal(own.statusCode,200,own.body);
 assert.equal(await listed(tokenA),undefined);
 assert.equal((await state(tokenA,{state:'default'})).statusCode,200);
 assert.equal(await listed(tokenA),undefined);
 const rejoined=await request('POST','/conversations/direct',tokenA,{userId:c});
 assert.equal(rejoined.json().id,id);
 assert.equal(rejoined.json().listState,'removed');
 assert.equal(await listed(tokenA),undefined);
 assert.equal((await sendMessage('Restore the conversation')).statusCode,200);
 assert((await groupContactIds(tokenA)).includes(c),'an incoming message makes the restored chat eligible');
 assert.equal((await state(tokenA,{state:'removed',sequence})).statusCode,200);
 const restored=await listed(tokenA);
 assert.equal(restored.unread,1);
 assert.equal(restored.listState,'default');
 assert.equal((await state(tokenA,{state:'removed',sequence:restored.lastSequence})).statusCode,200);
 assert.equal(await listed(tokenA),undefined);
 const fromProfile=await request('POST','/conversations/direct',tokenA,{userId:c,restoreRemoved:true});
 assert.equal(fromProfile.statusCode,200,fromProfile.body);
 assert.equal(fromProfile.json().id,id);
 assert.equal((await listed(tokenA)).listState,'default');
 assert.equal((await request('GET',`/users/${c}`,tokenA)).json().hasVisibleDirectConversation,true);
 const history=(await request('GET',path+'/messages',tokenA)).json().items;
 assert.deepEqual(history.slice(-3).map((item:any)=>item.body),['Read and mark unread','A message from the person who removed the chat','Restore the conversation']);
});

test('profile cities and languages are public throughout service review',async()=>{
 const cityId='city-paris';
 const priceRange={min:0,max:120.25,currency:'CNY',unit:'day'};
 const settings={cityIds:[cityId],languages:['English'],priceRange,quote:'Includes transport'};
 const save=async(patch:unknown)=>{
  const response=await request('PATCH','/me',tokenC,patch);
  assert.equal(response.statusCode,200,response.body);
  return response.json();
 };
 await save({cityIds:settings.cityIds,languages:settings.languages,signature:'Walking notes'});
 await query('UPDATE users SET quote=$2,price_range=$3 WHERE id=$1',[c,settings.quote,JSON.stringify(priceRange)]);
 for(const patch of [{priceRange}, {quote:'Changed'}, {priceRange:null,name:'Rejected batch'}]){
  const denied=await request('PATCH','/me',tokenC,patch);
  assert.equal(denied.statusCode,403,denied.body);
  assert.equal(denied.json().code,'VERIFICATION_REQUIRED');
 }
 assert.equal((await request('PATCH','/me',tokenC,{priceRange:{...priceRange,min:200}})).statusCode,400);
 assert.equal((await request('GET','/me',tokenC)).json().name,c);
 const personal=await save({name:'Independent edit'});
 for(const name of ['experienceYears','priceRange','quote'])assert.equal(Object.hasOwn(personal,name),false,name);

 const conversation=(await request('POST','/conversations/direct',tokenB,{userId:c,cityId})).json();
 const service={title:'City walk',description:'A walk around the old town',cityIds:[cityId],price:'120'};
 const oldPackage=await one("INSERT INTO packages(user_id,title,description,city_ids,price,status) VALUES($1,$2,$3,$4,$5,'published') RETURNING id",[c,service.title,service.description,service.cityIds,service.price]);
 assert.ok(oldPackage);
 const packagePath='/packages/'+oldPackage.id;
 const messagePath=`/conversations/${conversation.id}/messages`;
 const packageMessage=(packageId:string)=>({clientMessageId:randomUUID(),type:'package',body:service.title,data:{packageId}});
 for(const [method,path,body] of [
  ['POST','/packages',service],['PATCH',packagePath,{price:'10'}],['DELETE',packagePath,undefined],
  ['POST',messagePath,packageMessage(oldPackage.id)],
 ] as const){
  const denied=await request(method,path,tokenC,body);
  assert.equal(denied.statusCode,403,denied.body);
  assert.equal(denied.json().code,'VERIFICATION_REQUIRED');
 }
 assert.deepEqual((await request('GET','/packages?userId='+c,tokenC)).json().items,[]);
 assert.deepEqual((await request('GET','/packages?userId='+c)).json().items,[]);
 const layout={...DEFAULT_LAYOUT,blocks:[
  {id:'service-cities',type:'cities',span:2,size:'compact',refs:[cityId]},
  {id:'received-review',type:'reviews',span:2,size:'compact',refs:[randomUUID()]},
 ]};
 await query('INSERT INTO profile_publications(user_id,revision,layout) VALUES($1,1,$2) ON CONFLICT(user_id) DO UPDATE SET layout=excluded.layout',[c,JSON.stringify(layout)]);

 const checkFields=(profile:any,serviceVisible:boolean)=>{
  assert.deepEqual(profile.cityIds,settings.cityIds);
  assert.deepEqual(profile.languages,settings.languages);
  assert.equal(Object.hasOwn(profile,'experienceYears'),false);
  for(const key of ['priceRange','quote'] as const){
   if(serviceVisible)assert.deepEqual(profile[key],settings[key]);
   else assert.equal(Object.hasOwn(profile,key),false,key);
  }
  assert.equal(Object.hasOwn(profile,'rating'),false);
 };
 const checkVisibility=async(status:string,accountType='individual')=>{
  const approved=status==='approved';
  for(const token of [undefined,tokenA,tokenC]){
   const response=await request('GET','/users/'+c,token);
   assert.equal(response.statusCode,200,response.body);
   const {user,places,layout}=response.json();
   assert.equal(Object.hasOwn(response.json(),'reviews'),false);
   assert.equal(user.providerStatus,status);
   assert.equal(user.signature,'Walking notes');
   assert.equal(user.guideVerified,accountType==='guide');
   assert.equal(Object.hasOwn(user,'email'),false);
   assert.equal(user.accountType,accountType);
   checkFields(user,approved);
   assert.deepEqual(places.map((place:any)=>place.id),[cityId]);
   assert.equal(layout.blocks.some((block:any)=>block.type==='reviews'),false);
   assert.ok(layout.blocks.some((block:any)=>block.type==='cities'));
  }
  let feed,card;
  do{
   const continuation=feed?`?feedId=${feed.feedId}&cursor=${feed.nextCursor}`:'';
   const response=await request('GET',`/cities/${cityId}/people-feed${continuation}`);
   assert.equal(response.statusCode,200,response.body);
   feed=response.json();
   card=feed.items.find((item:any)=>item.id===c);
  }while(!card&&feed.nextCursor);
  assert.ok(card,'city matching is independent of approval');
  checkFields(card,approved);
 };
 const documentId=(await credentialFixture(c)).id;
 const candidate={name:'Qualification fixture',description:'Qualification details'};
 const apply=async(kind:'guide'|'agency',photoId:string)=>{
  const response=await request('POST','/verification',tokenC,{kind,photoId,sharePhoto:true});
  assert.equal(response.statusCode,200,response.body);
  assert.equal(response.json().status,'approved');
  return response.json().id;
 };
 const decide=async(id:string,status:string)=>(await request('POST',`/admin/verifications/${id}/decision`,tokenAdmin,{status})).statusCode;
 await checkVisibility('none');
 for(const accountType of ['guide','agency','demo']){
  assert.equal((await request('PATCH','/me',tokenC,{accountType})).statusCode,400);
 }
 assert.equal((await request('POST','/verification',tokenC,{...candidate,kind:'experience'})).statusCode,400);
 assert.equal((await request('POST','/verification',tokenC,{...candidate,kind:'agency'})).statusCode,400);
 const legacy=await one("INSERT INTO verifications(user_id,kind,name,description,file_ids) VALUES($1,'professional',$2,$3,$4) RETURNING id",[c,candidate.name,candidate.description,[documentId]]);
 assert.equal(await decide(legacy!.id,'approved'),200);
 await checkVisibility('none');
 const pending=await one("INSERT INTO verifications(user_id,kind,name,description) VALUES($1,'guide','Legacy','Pending') RETURNING id",[c]);
 const guideId=await apply('guide',documentId);
 assert.equal(await decide(pending!.id,'approved'),409);
 assert.equal(await decide(guideId,'rejected'),409);
 await checkVisibility('approved','guide');
 const legacySave=await save({...settings,experienceYears:1});
 checkFields(legacySave,true);
 assert.equal(Object.hasOwn((await one('SELECT * FROM users WHERE id=$1',[c]))!,'experience_years'),false);
 const created=await request('POST','/packages',tokenC,service);
 assert.equal(created.statusCode,200,created.body);
 const draftId=created.json().id;
 assert.equal((await request('POST',messagePath,tokenC,packageMessage(draftId))).statusCode,400);
 assert.equal((await request('PATCH','/packages/'+draftId,tokenC,{status:'published'})).statusCode,200);
 assert.equal((await request('POST',messagePath,tokenC,packageMessage(draftId))).statusCode,200);
 assert.equal((await request('DELETE','/packages/'+draftId,tokenC)).statusCode,200);
 const agencyPhoto=await credentialFixture(c);
 await apply('agency',agencyPhoto.id);
 assert.equal((await request('GET','/media/'+documentId,tokenB)).statusCode,404);
 assert.equal((await request('GET','/media/'+agencyPhoto.id,tokenB)).statusCode,200);
 assert.equal((await request('GET','/me',tokenC)).json().credentialPhotoId,agencyPhoto.id);
 await checkVisibility('approved','agency');
 const demoAccount=await one("SELECT id,name,bio,avatar FROM users WHERE id='demo-local'");
 assert.ok(demoAccount);
 const demoToken=(await new AppService().tokens(demoAccount)).accessToken;
 assert.equal((await request('GET','/me',demoToken)).json().accountType,'demo');
 assert.equal((await request('GET','/users/demo-local')).json().user.guideVerified,false);
 assert.equal((await request('POST','/verification',demoToken,{kind:'agency',photoId:documentId,sharePhoto:true})).statusCode,403);
});

test('saved stories are private and paginate across a removed bookmark',async()=>{
 const path='/me/saved-posts';
 const storyId=(n:number)=>`${prefix}-saved-${n}`;
 await query(`INSERT INTO posts(id,user_id,city_id,title,body,images,created_at,hidden,deleted_at)
  SELECT $1||n,$2,'city-paris','Saved story','Story body','[]',now()+n*interval '1 microsecond',
   n=23,CASE WHEN n=24 THEN now() END
  FROM generate_series(1,24) n`,[`${prefix}-saved-`,b]);
 await query('INSERT INTO post_saves(post_id,user_id) SELECT id,$2 FROM posts WHERE id LIKE $1',[`${prefix}-saved-%`,c]);
 assert.equal((await request('GET',path)).statusCode,401);
 assert.equal((await request('GET',path+'?cursor=invalid',tokenC)).statusCode,400);
 assert.deepEqual((await request('GET',path,tokenA)).json(),{items:[],nextCursor:null});
 assert.equal((await request('GET','/users/'+c,tokenC)).json().savedStoriesAvailable,true);
 assert.equal(Object.hasOwn((await request('GET','/users/'+c,tokenA)).json(),'savedStoriesAvailable'),false);

 const first=await request('GET',path,tokenC);
 assert.equal(first.statusCode,200,first.body);
 assert.equal(first.headers['cache-control'],'private, no-store');
 const {items,nextCursor}=first.json();
 assert.deepEqual(items.map((post:any)=>post.id),Array.from({length:20},(_,index)=>storyId(22-index)));
 assert.ok(items.every((post:any)=>post.saved&&post.saves===1));
 assert.equal((await request('DELETE',`/posts/${storyId(3)}/save`,tokenC)).statusCode,200);
 const second=await request('GET',path+'?cursor='+encodeURIComponent(nextCursor),tokenC);
 assert.equal(second.statusCode,200,second.body);
 assert.deepEqual(second.json().items.map((post:any)=>post.id),[storyId(2),storyId(1)]);
 assert.equal(second.json().nextCursor,null);
 assert.equal((await request('PUT','/blocks/'+b,tokenC)).statusCode,200);
 assert.deepEqual((await request('GET',path,tokenC)).json(),{items:[],nextCursor:null});
 assert.equal((await request('DELETE','/blocks/'+b,tokenC)).statusCode,200);
});

test('the retired follow table and profile actions are absent',async()=>{
 assert.equal((await one("SELECT to_regclass('user_follows') AS relation"))?.relation,null);
 assert.equal((await request('PUT',`/users/${b}/follow`,tokenA)).statusCode,404);
 assert.equal((await request('DELETE',`/users/${b}/follow`,tokenA)).statusCode,404);
 const friends=await request('GET','/me/friends',tokenA);
 assert.equal(friends.statusCode,200,friends.body);
 assert.deepEqual(friends.json().items,[]);
 const profile=await request('GET',`/users/${b}`,tokenA);
 assert.equal(profile.statusCode,200);
 assert.equal(Object.hasOwn(profile.json(),'following'),false);
 assert.equal((await request('GET','/activity?category=followers',tokenB)).statusCode,400);
 const counts=await request('GET','/activity/unread',tokenB);
 assert.deepEqual(Object.keys(counts.json()).sort(),['comments','reactions']);
});

test('comments store @ as text and only notify the story author',async()=>{
 const post=(await approveStory(await request('POST','/posts',tokenA,{cityId:'city-paris',title:'Comment activity',body:'Walking the river'}))).json();
 const path=`/posts/${post.id}/comments`;
 const body=`See you there @${c}`;
 const requestId=randomUUID().replaceAll('-','');
 assert.equal((await request('GET',`/mentions?q=${c}`,tokenB)).statusCode,404);

 const created=await request('POST',path,tokenB,{body,requestId,mentionIds:[c]});
 assert.equal(created.statusCode,200,created.body);
 const comment=created.json();
 assert.equal(comment.body,body);
 const retried=await request('POST',path,tokenB,{body,requestId});
 assert.equal(retried.statusCode,200,retried.body);
 assert.equal(retried.json().id,comment.id);
 assert.deepEqual(await query('SELECT recipient_id,kind FROM user_activity WHERE comment_id=$1',[comment.id]),[
  {recipient_id:a,kind:'comment'},
 ]);

 await assert.rejects(query(`INSERT INTO user_activity(recipient_id,actor_id,kind,post_id,comment_id)
  VALUES($1,$2,'mention',$3,$4)`,[c,b,post.id,comment.id]),{code:'23514'});
 const inbox=await request('GET','/activity?category=comments',tokenC);
 assert.equal(inbox.statusCode,200,inbox.body);
 assert.deepEqual(inbox.json(),{items:[],nextCursor:null});
 assert.equal((await request('GET','/activity/unread',tokenC)).json().comments,0);
});

test('story comment replies are threaded, idempotent and notify the comment author',async()=>{
 const createStory=async()=>{
  const result=await approveStory(await request('POST','/posts',tokenA,{cityId:'city-paris',title:'Reply fixture',body:'Walking the river'}));
  assert.equal(result.statusCode,200,result.body);
  return `/posts/${result.json().id}/comments`;
 };
 const path=await createStory();
 const otherPath=await createStory();
 const root=(await request('POST',path,tokenB,{body:'Can you recommend a route?'})).json();
 const unrelated=(await request('POST',otherPath,tokenB,{body:'Different story'})).json();
 const replyPath=`${path}/${root.id}/replies`;
 const input={body:'Start by the river',requestId:randomUUID().replaceAll('-','')};
 assert.equal((await request('POST',`${path}/${unrelated.id}/replies`,tokenC,input)).statusCode,404);
 assert.equal((await request('POST',replyPath,tokenUnverified,input)).statusCode,403);
 const response=await request('POST',replyPath,tokenC,input);
 assert.equal(response.statusCode,200,response.body);
 const reply=response.json();
 assert.equal(reply.parentId,root.id);
 assert.equal((await request('POST',replyPath,tokenC,input)).json().id,reply.id);
 assert.equal((await request('POST',path,tokenC,input)).statusCode,409);
 const nested=await request('POST',`${path}/${reply.id}/replies`,tokenB,{body:'Thank you!'});
 assert.equal(nested.statusCode,200,nested.body);
 assert.equal(nested.json().parentId,reply.id);
 const page=(await request('GET',path+'?replies=1',tokenA)).json();
 assert.equal(page.repliesEnabled,true);
 assert.equal(page.total,3);
 assert.deepEqual(page.items.map((comment: any)=>[comment.id,comment.parentId]),[[root.id,undefined],[reply.id,root.id],[nested.json().id,reply.id]]);
 assert.deepEqual(await query('SELECT recipient_id,kind FROM user_activity WHERE comment_id=$1',[reply.id]),[
  {recipient_id:b,kind:'comment'},
 ]);
 const inbox=(await request('GET','/activity?category=comments',tokenB)).json();
 assert.deepEqual(inbox.items.find((item:any)=>item.comment?.id===reply.id).comment,{id:reply.id,body:input.body,parentId:root.id});
 assert.equal((await request('DELETE',`${path}/${root.id}`,tokenB)).statusCode,200);
 assert.equal((await request('POST',replyPath,tokenC,{body:'Reply to a deleted comment'})).statusCode,404);
 const remaining=(await request('GET',path,tokenC)).json();
 assert.equal(remaining.total,2);
 assert.equal(remaining.items[0].id,reply.id);
});

test('public comment and reply translations share successful MPS results and follow visibility',async t=>{
 const savedConfig={...config.mps};
 Object.assign(config.mps,{secretId:'test-id',secretKey:'test-key'});
 t.after(()=>Object.assign(config.mps,savedConfig));
 const calls:{text:string;target:string}[]=[];
 const replyBody='景色がきれいです。';
 let quota=true;
 t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
  assert.equal(url,'https://mps.tencentcloudapi.com/');
  assert.equal(init.method,'POST');
  const headers=new Headers(init.headers);
  assert.equal(headers.get('X-TC-Action'),'TextTranslation');
  assert.equal(headers.get('X-TC-Version'),'2019-06-12');
  assert.match(headers.get('Authorization')??'',/^TC3-HMAC-SHA256 Credential=test-id\/\d{4}-\d{2}-\d{2}\/mps\/tc3_request,.+Signature=[a-f0-9]{64}$/);
  const input=JSON.parse(String(init.body));
  const {SourceText:text,Target:target}=input;
  assert.deepEqual(input,{SourceText:text,Source:'auto',Target:target});
  calls.push({text,target});
  if(text===replyBody && quota){
   quota=false;
   return Response.json({Response:{Error:{Code:'RequestLimitExceeded',Message:'Provider quota reached'}}});
  }
  await sleep(200);
  return Response.json({Response:{TargetText:`${target}: ${text}`}});
 });
 const post=(await approveStory(await request('POST','/posts',tokenA,{cityId:'city-paris',title:'Morning light',body:'We went out for a walk.'}))).json();
 const path=`/posts/${post.id}/comments`;
 const comment=(await request('POST',path,tokenB,{body:'The trail was quiet.'})).json();
 const reply=(await request('POST',`${path}/${comment.id}/replies`,tokenC,{body:replyBody})).json();
 const translate=(id:string,locale:string,token?:string)=>request('POST',`${path}/${id}/translation`,token,{locale});
 assert.equal((await request('GET',path)).statusCode,200);
 assert.equal((await translate(comment.id,'ja')).statusCode,400);
 assert.equal((await translate('missing-comment','zh')).statusCode,404);
 assert.deepEqual((await translate(comment.id,'en')).json(),{source:comment.body,body:comment.body});
 assert.equal(calls.length,0);
 for(const result of await Promise.all([translate(comment.id,'zh'),translate(comment.id,'zh',tokenA)])){
  assert.equal(result.statusCode,200,result.body);
  assert.equal(result.headers['cache-control'],'private, no-store');
  assert.deepEqual(result.json(),{source:comment.body,body:`zh: ${comment.body}`});
 }
 assert.equal(calls.length,1);
 const failed=await translate(reply.id,'zh');
 assert.equal(failed.statusCode,429,failed.body);
 assert.equal(failed.json().code,'TRANSLATION_QUOTA');
 assert.equal((await translate(reply.id,'zh')).json().body,`zh: ${replyBody}`);
 assert.equal((await translate(reply.id,'en')).json().body,`en: ${replyBody}`);
 assert.equal((await translate(reply.id,'zh',tokenB)).json().body,`zh: ${replyBody}`);
 assert.deepEqual(calls.slice(1),['zh','zh','en'].map(target=>({text:replyBody,target})));
 const revised='The new trail was busy.';
 await query('UPDATE comments SET body=$2 WHERE id=$1',[comment.id,revised]);
 assert.deepEqual((await translate(comment.id,'zh')).json(),{source:revised,body:`zh: ${revised}`});
 await request('DELETE',`${path}/${comment.id}`,tokenB);
 assert.equal((await translate(comment.id,'zh')).statusCode,404);
 assert.equal((await translate(reply.id,'zh')).statusCode,200);
 await request('DELETE',`/posts/${post.id}`,tokenA);
 assert.equal((await translate(reply.id,'zh')).statusCode,404);
 assert.equal(calls.length,5);
});

test('story and comment translations honor each selected locale and the current original',async t=>{
 const savedConfig={...config.mps};
 Object.assign(config.mps,{secretId:'test-id',secretKey:'test-key'});
 t.after(()=>Object.assign(config.mps,savedConfig));
 const calls:{text:string;target:string}[]=[];
 let mismatch=false;
 t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
  assert.equal(url,'https://mps.tencentcloudapi.com/');
  const {SourceText:text,Target:target}=JSON.parse(String(init.body));
  calls.push({text,target});
  // Tencent can detect a mixed-script source as Traditional. Keep its converted output.
  const detected=target==='zh-TW'?'zh-TW':'zh';
  return Response.json({Response:{Source:detected,Target:mismatch?'en':target,TargetText:`${target}: ${text}`}});
 });
 const source={title:'雨后的巴黎',body:'我们坐火车去旅行。'};
 const {id}=(await approveStory(await request('POST','/posts',tokenA,{cityId:'city-paris',...source}))).json();
 const {id:commentId,body:original}=(await request('POST',`/posts/${id}/comments`,tokenB,{body:'这个地方很安静。'})).json();
 const story=(locale:string,token?:string)=>request('POST',`/posts/${id}/translation`,token,{locale});
 const comment=(locale:string,token?:string)=>request('POST',`/posts/${id}/comments/${commentId}/translation`,token,{locale});
 assert.equal((await story('pt')).statusCode,400);
 for(const locale of ['en','zh-TW','es','fr','de']){
  const expected={source,title:`${locale}: ${source.title}`,body:`${locale}: ${source.body}`};
  const [first,second]=await Promise.all([story(locale),story(locale,tokenA)]);
  for(const result of [first,second]){
   assert.equal(result.statusCode,200,result.body);
   assert.equal(result.headers['cache-control'],'private, no-store');
   assert.deepEqual(result.json(),expected);
  }
  assert.deepEqual((await comment(locale)).json(),{source:original,body:`${locale}: ${original}`});
  assert.deepEqual((await comment(locale,tokenA)).json(),{source:original,body:`${locale}: ${original}`});
  assert.equal(calls.filter(call=>call.target===locale).length,3);
 }
 const body='我們改走海邊。';
 assert.equal((await approveStory(await request('PATCH',`/posts/${id}`,tokenA,{body}))).statusCode,200);
 mismatch=true;
 assert.equal((await story('de')).statusCode,503);
 mismatch=false;
 assert.deepEqual((await story('de')).json(),{source:{...source,body},title:`de: ${source.title}`,body:`de: ${body}`});
 assert.equal(calls.filter(call=>call.target==='de'&&call.text===source.title).length,1);
 assert.equal((await request('DELETE',`/posts/${id}`,tokenA)).statusCode,200);
 assert.equal((await story('es')).statusCode,404);
 assert.equal((await comment('fr')).statusCode,404);
 const demoId=`city-journal-${prefix}`;
 const demoBody=`${source.body}\n\n演示手记 · 城市摄影: Photographer (CC BY-SA 3.0)`;
 await query("INSERT INTO posts(id,user_id,city_id,title,body) VALUES($1,$2,'city-paris',$3,$4)",[demoId,a,source.title,demoBody]);
 const demo=await request('POST',`/posts/${demoId}/translation`,tokenA,{locale:'fr'});
 assert.deepEqual(demo.json(),{source:{...source,body:demoBody},title:`fr: ${source.title}`,body:`fr: ${source.body}`});
});

test('a story edit clears the prepared copy and stops an in-flight worker publishing old text',async t=>{
 const savedConfig={...config.mps};
 Object.assign(config.mps,{secretId:'test-id',secretKey:'test-key'});
 t.after(()=>Object.assign(config.mps,savedConfig));
 const started=Promise.withResolvers<void>();
 const resume=Promise.withResolvers<void>();
 t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
  const {SourceText:text}=JSON.parse(String(init.body));
  if(text==='Original title'){
   started.resolve();
   await resume.promise;
  }
  return Response.json({Response:{TargetText:`译文 ${text}`}});
 });
 const post=(await approveStory(await request('POST','/posts',tokenA,{cityId:'city-paris',title:'First title',body:'The path was quiet.'}))).json();
 const path=`/posts/${post.id}`;
 const takeNext=async()=>{
  await query("UPDATE posts SET translate_after='1900-01-01' WHERE id=$1",[post.id]);
  return prepareNextTranslation('posts');
 };
 assert.equal(await takeNext(),'done');
 assert.deepEqual((await request('GET',path)).json().translations.zh,{title:'译文 First title',body:'译文 The path was quiet.'});
 assert.deepEqual((await approveStory(await request('PATCH',path,tokenA,{title:'Original title'}))).json().translations,{});
 const oldJob=assert.rejects(takeNext(),/Translation revision changed/);
 await Promise.race([started.promise,oldJob.then(()=>{throw new Error('Worker finished before calling MPS');})]);
 try {
  const updated=await approveStory(await request('PATCH',path,tokenA,{title:'New title',body:'The path was busy.'}));
  assert.deepEqual(updated.json().translations,{});
 } finally { resume.resolve(); }
 await oldJob;
 assert.equal(await takeNext(),'done');
 assert.deepEqual((await request('GET',path)).json().translations.zh,{title:'译文 New title',body:'译文 The path was busy.'});
 await request('DELETE',path,tokenA);
});

test('a private chat friend request only becomes mutual after the recipient accepts it',async()=>{
 const direct=await request('POST','/conversations/direct',tokenA,{userId:b,cityId:'city-paris'});
 assert.equal(direct.statusCode,200,direct.body);
 const thread=`/conversations/${direct.json().id}`;
 const path=thread+'/friend-request';
 const friends=async(token:string)=>(await request('GET','/me/friends',token)).json().items.map((person:any)=>person.id);
 assert.deepEqual((await request('GET',path,tokenA)).json(),{request:null,canInteract:true,canCancelRequests:true});
 assert.equal((await request('GET',path,tokenC)).statusCode,404);
 assert.equal((await request('POST',path,tokenC)).statusCode,404);
 assert.equal((await request('POST',thread+'/messages',tokenA,{clientMessageId:randomUUID(),type:'friend-request',body:'Hello'})).statusCode,400);

 const [sent,retry]=await Promise.all([request('POST',path,tokenA),request('POST',path,tokenA)]);
 assert.equal(sent.statusCode,200,sent.body);
 assert.equal(retry.statusCode,200,retry.body);
 const first=sent.json();
 assert.deepEqual(retry.json(),first);
 const cancel=`${path}/${first.messageId}/cancel`;
 assert.equal((await request('POST',cancel,tokenB)).statusCode,403);
 assert.equal((await request('POST',cancel,tokenC)).statusCode,404);
 const [cancelled,cancelRetry]=await Promise.all([request('POST',cancel,tokenA),request('POST',cancel,tokenA)]);
 assert.equal(cancelled.statusCode,200,cancelled.body);
 assert.equal(cancelled.json().id,first.messageId);
 assert.equal(cancelled.json().data.friendRequestCancelled,true);
 assert.equal(cancelRetry.statusCode,200,cancelRetry.body);
 assert.deepEqual(cancelRetry.json(),cancelled.json());
 assert.equal((await request('POST',`${path}/${first.messageId}/accept`,tokenB)).statusCode,404);
 assert.equal((await request('GET',path,tokenB)).json().request,null);
 const cancelledThread=(await request('GET','/conversations',tokenB)).json().items.find((item:any)=>item.id===direct.json().id);
 assert.equal(cancelledThread.lastMessage,'[friend-request-cancelled]');
 assert.equal(cancelledThread.lastSequence,cancelled.json().sequence,'cancel preserves the chat sequence');

 const resent=await request('POST',path,tokenA);
 assert.equal(resent.statusCode,200,resent.body);
 const pending=resent.json();
 assert.notEqual(pending.messageId,first.messageId);
 assert.equal((await request('POST',cancel,tokenA)).statusCode,200);
 assert.deepEqual((await request('GET',path,tokenB)).json().request,pending,'retrying an old cancellation leaves the new request active');
 assert.equal(pending.acceptedAt,null);
 assert.deepEqual((await request('POST',path,tokenB)).json(),pending);
 const messages=(await request('GET',thread+'/messages',tokenB)).json().items.filter((message:any)=>message.type==='friend-request');
 assert.deepEqual(messages.map((message:any)=>message.id),[first.messageId,pending.messageId]);
 assert.equal(messages[0].data.friendRequestCancelled,true);
 assert.deepEqual(await friends(tokenA),[]);
 assert.deepEqual(await friends(tokenB),[]);

 const accept=`${path}/${pending.messageId}/accept`;
 assert.equal((await request('POST',accept,tokenA)).statusCode,403);
 assert.equal((await request('POST',accept,tokenC)).statusCode,404);
 assert.equal((await request('POST',`${path}/${randomUUID()}/accept`,tokenB)).statusCode,404);
 assert.equal((await request('PUT',`/blocks/${a}`,tokenB)).statusCode,200);
 assert.equal((await request('POST',accept,tokenB)).statusCode,403);
 assert.equal((await request('DELETE',`/blocks/${a}`,tokenB)).statusCode,200);

 const remove=await request('PUT',`${thread}/list-state`,tokenA,{state:'removed',sequence:messages[1].sequence});
 assert.equal(remove.statusCode,200,remove.body);
 assert(!(await groupContactIds(tokenA)).includes(b),'a pending friend request does not qualify a removed contact');
 const feedPath=`/cities/${cityA}/people-feed`;
 const pendingFeed=await request('GET',feedPath,tokenA);
 assert.equal(pendingFeed.statusCode,200,pendingFeed.body);
 assert.ok(pendingFeed.json().items.some((person:any)=>person.id===b),'a pending request is not an accepted friendship');
 const otherFeed=await request('GET',feedPath,tokenB);
 assert.equal(otherFeed.statusCode,200,otherFeed.body);
 assert.ok(!otherFeed.json().items.some((person:any)=>person.id===a),'the other participant still has the chat in their list');

 const [accepted,again]=await Promise.all([request('POST',accept,tokenB),request('POST',accept,tokenB)]);
 assert.equal(accepted.statusCode,200,accepted.body);
 assert.equal(again.statusCode,200,again.body);
 assert.ok(accepted.json().acceptedAt);
 assert.deepEqual(again.json(),accepted.json());
 assert.equal((await request('POST',`${path}/${pending.messageId}/cancel`,tokenA)).statusCode,409);
 assert.deepEqual(await friends(tokenA),[b]);
 assert.deepEqual(await friends(tokenB),[a]);
 assert.deepEqual(await friends(tokenC),[]);
 const visibleChats=(await request('GET','/conversations',tokenA)).json().items;
 assert(!visibleChats.some((chat:any)=>chat.id===direct.json().id),'acceptance leaves the chat removed');
 assert.equal((await groupContactIds(tokenA)).filter(id=>id===b).length,1);
 const groupWithFriend=await request('POST','/conversations/group',tokenA,{title:'Invite a friend with a removed chat',memberIds:[b,c]});
 assert.equal(groupWithFriend.statusCode,200,groupWithFriend.body);
 for(const path of [feedPath,`${feedPath}?feedId=${pendingFeed.json().feedId}&cursor=0`]){
  const feed=await request('GET',path,tokenA);
  assert.equal(feed.statusCode,200,feed.body);
  assert.ok(!feed.json().items.some((person:any)=>person.id===b),'friendship excludes a peer even when their chat is removed');
 }
 assert.equal((await request('PUT',`/blocks/${a}`,tokenB)).statusCode,200);
 assert.deepEqual(await friends(tokenA),[]);
 assert.deepEqual(await friends(tokenB),[]);
 assert(!(await groupContactIds(tokenA)).includes(b),'a block still hides an accepted friend');
 assert.equal((await request('DELETE',`/blocks/${a}`,tokenB)).statusCode,200);

 const listedFriend=(await request('GET','/me/friends',tokenA)).json().items.find((person:any)=>person.id===b);
 assert.equal(listedFriend.friendshipId,pending.messageId);
 const removalPath=`/me/friends/${listedFriend.friendshipId}`;
 assert.equal((await request('DELETE',removalPath)).statusCode,401);
 assert.equal((await request('DELETE',removalPath,tokenC)).statusCode,200);
 assert.deepEqual(await friends(tokenA),[b],'a third party cannot remove the friendship');
 const removals=await Promise.all([request('DELETE',removalPath,tokenA),request('DELETE',removalPath,tokenB)]);
 for(const removal of removals)assert.deepEqual(removal.json(),{ok:true});
 assert.deepEqual(await friends(tokenA),[]);
 assert.deepEqual(await friends(tokenB),[]);
 assert.equal((await request('GET',path,tokenB)).json().request,null);
 assert(!(await groupContactIds(tokenA)).includes(b),'deletion leaves a removed conversation hidden');
 assert((await groupContactIds(tokenB)).includes(a),'an active conversation still qualifies as a contact');
 const eligibleFeed=await request('GET',feedPath,tokenA);
 assert(eligibleFeed.json().items.some((person:any)=>person.id===b),'the former friend can reappear when their chat is removed');
 const remainingChat=(await request('GET','/conversations',tokenB)).json().items.find((chat:any)=>chat.id===direct.json().id);
 assert.equal(remainingChat.lastMessage,'[friendship-ended]');
 assert.equal(remainingChat.lastSequence,messages[1].sequence);
 const history=(await request('GET',thread+'/messages',tokenA)).json().items;
 assert.equal(history.find((message:any)=>message.id===pending.messageId).data.friendshipEnded,true);
 assert.equal((await request('POST',accept,tokenB)).statusCode,404);

 const newRequest=(await request('POST',path,tokenB)).json();
 assert.notEqual(newRequest.messageId,pending.messageId);
 assert.equal((await request('DELETE',`/me/friends/${newRequest.messageId}`,tokenA)).statusCode,200);
 assert.equal((await request('GET',path,tokenA)).json().request.messageId,newRequest.messageId,'deletion never cancels a pending request');
 const reaccepted=await request('POST',`${path}/${newRequest.messageId}/accept`,tokenA);
 assert.equal(reaccepted.statusCode,200,reaccepted.body);
 assert.ok(reaccepted.json().acceptedAt);
 assert.equal((await request('DELETE',removalPath,tokenA)).statusCode,200);
 assert.deepEqual(await friends(tokenA),[b],'retrying an old deletion leaves the new friendship intact');
});
