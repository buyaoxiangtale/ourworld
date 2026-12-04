import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const base=(process.env.TEST_BASE_URL||'http://127.0.0.1:8188/api/v1').replace(/\/$/,'');
const password=process.env.DEMO_PASSWORD||'YoTrip2026!';
const results=[];
async function request(path,{token,method='GET',body,expected}={}) {
 const response=await fetch(base+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`} : {}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
 const text=await response.text();let value;try{value=JSON.parse(text)}catch{value=text}
 if(expected!==undefined)assert.equal(response.status,expected,`${method} ${path}: ${text.slice(0,250)}`);
 else assert.ok(response.ok,`${method} ${path}: ${response.status} ${text.slice(0,250)}`);
 return value;
}
async function test(name,run){const start=Date.now();try{await run();results.push({name,passed:true,ms:Date.now()-start});console.log('PASS '+name)}catch(e){results.push({name,passed:false,error:e.message,ms:Date.now()-start});console.error('FAIL '+name+': '+e.message)}}
const login=async email=>request('/auth/login',{method:'POST',body:{email,password}});
const traveler=await login('traveler@yotrip.test');
const local=await login('local@yotrip.test');
const admin=await login('admin@yotrip.test');
let city,conversation,trip;
await test('health and access isolation',async()=>{await request('/health');await request('/profile/draft',{expected:401});await request('/admin/users',{token:traveler.accessToken,expected:403});});
await test('bilingual place search',async()=>{const a=await request('/places?q=Paris');const b=await request('/places?q='+encodeURIComponent('巴黎'));city=a.items.find(x=>x.kind==='city');assert.ok(city);assert.ok(b.items.some(x=>x.id===city.id));});
await test('favorites are idempotent and persisted',async()=>{for(let i=0;i<2;i++)await request('/favorites/'+city.id,{method:'PUT',token:traveler.accessToken});const r=await request('/favorites',{token:traveler.accessToken});assert.equal(r.items.filter(x=>x.id===city.id).length,1);});
await test('city random feed no duplicates within round',async()=>{let page=await request(`/cities/${city.id}/people-feed`,{token:traveler.accessToken});const ids=new Set();let pages=0;for(;;){for(const p of page.items){assert.ok(!ids.has(p.id));assert.notEqual(p.id,traveler.user.id);assert.ok(p.cityIds.includes(city.id));ids.add(p.id)}if(!page.nextCursor||++pages>=20)break;page=await request(`/cities/${city.id}/people-feed?feedId=${page.feedId}&cursor=${encodeURIComponent(page.nextCursor)}`,{token:traveler.accessToken})}assert.ok(ids.size>0);});
await test('concurrent right swipes create one conversation',async()=>{const values=await Promise.all(Array.from({length:8},()=>request('/conversations/direct',{method:'POST',token:traveler.accessToken,body:{userId:local.user.id,cityId:city.id}})));assert.equal(new Set(values.map(x=>x.id)).size,1);conversation=values[0];});
await test('message retries do not duplicate',async()=>{const clientMessageId=randomUUID();const body={clientMessageId,type:'text',body:'integration <b>plain text</b> '+clientMessageId};const values=await Promise.all(Array.from({length:6},()=>request(`/conversations/${conversation.id}/messages`,{method:'POST',token:traveler.accessToken,body})));assert.equal(new Set(values.map(x=>x.id)).size,1);const history=await request(`/conversations/${conversation.id}/messages?after=${Math.max(0,values[0].sequence-1)}`,{token:local.accessToken});assert.equal(history.items.filter(x=>x.clientMessageId===clientMessageId).length,1);});
await test('unrelated admin cannot read private messages',async()=>{await request(`/conversations/${conversation.id}/messages`,{token:admin.accessToken,expected:404});});
await test('public profile never exposes draft and conflict is detected',async()=>{const profile=await request('/users/'+traveler.user.id);const original=await request('/profile/draft',{token:traveler.accessToken});const theme=original.layout.theme==='forest'?'cream':'forest';const layout={...original.layout,theme};const saved=await request('/profile/draft',{method:'PUT',token:traveler.accessToken,body:{revision:original.revision,layout}});assert.equal(saved.revision,original.revision+1);const stillPublic=await request('/users/'+traveler.user.id);assert.deepEqual(stillPublic.layout,profile.layout);await request('/profile/draft',{method:'PUT',token:traveler.accessToken,body:{revision:original.revision,layout},expected:409});await request('/profile/publish',{method:'POST',token:traveler.accessToken,body:{revision:saved.revision}});const published=await request('/users/'+traveler.user.id);assert.equal(published.layout.theme,theme);});
await test('draft generation ownership and honest model state',async()=>{const draft=await request('/profile/draft',{token:traveler.accessToken});const response=await fetch(base+'/profile/jobs',{method:'POST',headers:{Authorization:`Bearer ${traveler.accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({prompt:'照片放最上面，使用奶油白主题',baseRevision:draft.revision})});const job=await response.json();if(!response.ok){assert.ok([400,422,503].includes(response.status));assert.match(JSON.stringify(job),/model|llm|config|配置|模型/i);return;}assert.ok(job.id);await request('/profile/jobs/'+job.id,{token:local.accessToken,expected:404});if(!process.env.LLM_API_KEY){for(let i=0;i<15;i++){const current=await request('/profile/jobs/'+job.id,{token:traveler.accessToken});if(current.status==='failed'){assert.ok(current.error);return;}assert.notEqual(current.status,'ready','No key must not produce fake generation');await new Promise(r=>setTimeout(r,500))}throw new Error('Unconfigured model job did not fail within 7.5 seconds');}});
await test('unaccepted trip and frozen trip cannot receive reviews',async()=>{trip=await request(`/conversations/${conversation.id}/trips`,{method:'POST',token:traveler.accessToken,body:{title:'Integration trip',cityId:city.id,endAt:new Date(Date.now()+86400000).toISOString()}});const denied=await fetch(base+`/trips/${trip.id}/reviews`,{method:'POST',headers:{Authorization:`Bearer ${traveler.accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({rating:5,body:'Must be rejected'})});assert.ok([400,403,409].includes(denied.status));await request(`/trips/${trip.id}/accept`,{method:'POST',token:local.accessToken});await request(`/admin/trips/${trip.id}/action`,{method:'POST',token:admin.accessToken,body:{action:'freeze',reason:'integration freeze test'}});await request(`/trips/${trip.id}/confirm-end`,{method:'POST',token:traveler.accessToken,expected:409});const r=await fetch(base+`/trips/${trip.id}/reviews`,{method:'POST',headers:{Authorization:`Bearer ${traveler.accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({rating:5,body:'Frozen must reject'})});assert.ok([400,403,409].includes(r.status));});
await test('admin unfreezes and opens valid trip; one review per person',async()=>{await request(`/admin/trips/${trip.id}/action`,{method:'POST',token:admin.accessToken,body:{action:'unfreeze',reason:'integration complete'}});await request(`/admin/trips/${trip.id}/action`,{method:'POST',token:admin.accessToken,body:{action:'open',reason:'integration verified'}});await request(`/trips/${trip.id}/reviews`,{method:'POST',token:traveler.accessToken,body:{rating:5,body:'Integration completed'}});await request(`/trips/${trip.id}/reviews`,{method:'POST',token:traveler.accessToken,body:{rating:4,body:'Duplicate'},expected:409});});
await test('community writes and likes are idempotent',async()=>{
 const post=await request('/posts',{method:'POST',token:traveler.accessToken,body:{cityId:city.id,title:'Integration city story',body:'A real persistent story',images:[]}});
 const path=`/posts/${post.id}/comments`;
 for(let i=0;i<2;i++)await request(`/posts/${post.id}/like`,{method:'PUT',token:local.accessToken});
 const comment=await request(path,{method:'POST',token:local.accessToken,body:{body:'Hello city'}});
 const endpoint=`${path}/${comment.id}/like`;
 assert.equal(comment.likes,0);
 await request(endpoint,{method:'PUT',expected:401});
 const results=await Promise.all(Array.from({length:2},()=>request(endpoint,{method:'PUT',token:traveler.accessToken})));
 for(const result of results)assert.deepEqual(result,{ok:true,liked:true,likes:1});
 const [guest,viewer]=await Promise.all([request(path),request(path,{token:traveler.accessToken})]);
 assert.equal(guest.items[0].likes,1);
 assert.equal(guest.items[0].liked,false);
 assert.equal(viewer.items[0].liked,true);
 for(let i=0;i<2;i++)assert.deepEqual(await request(endpoint,{method:'DELETE',token:traveler.accessToken}),{ok:true,liked:false,likes:0});
 await request(`${path}/${comment.id}`,{method:'DELETE',token:local.accessToken});
 await request(endpoint,{method:'PUT',token:traveler.accessToken,expected:404});
});
await test('blocking denies further messages',async()=>{await request('/blocks/'+local.user.id,{method:'PUT',token:traveler.accessToken});await request(`/conversations/${conversation.id}/messages`,{method:'POST',token:local.accessToken,body:{clientMessageId:randomUUID(),type:'text',body:'Blocked'},expected:403});await request('/blocks/'+local.user.id,{method:'DELETE',token:traveler.accessToken});});
mkdirSync('artifacts',{recursive:true});writeFileSync('artifacts/integration-results.json',JSON.stringify({at:new Date().toISOString(),base,results},null,2));
console.log(`${results.filter(x=>x.passed).length}/${results.length} passed`);if(results.some(x=>!x.passed))process.exitCode=1;
