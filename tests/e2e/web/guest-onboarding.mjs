import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';
import {openLocatedFixture} from './search-location.mjs';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await chromium.launch();
const timestamp='2026-12-07T06:00:00Z';
const city={id:'city-paris',kind:'city',parentId:'country-france',country:'France',lat:48.86,lng:2.35,image:'',
 name:{zh:'巴黎',en:'Paris'},description:{zh:'城市简介',en:'City introduction'}};
const country={...city,id:'country-france',kind:'country',name:{zh:'法国',en:'France'}};
const traveler={id:'onboarding-owner',name:'旅人',avatar:'',bio:'',verified:true,
 role:'user',accountType:'individual',guideVerified:false,providerStatus:'none',tags:[],cityIds:[]};
const other={...traveler,id:'onboarding-other',name:'另一位用户'};
const contacts=Array.from({length:8},(_,index)=>({...traveler,id:`onboarding-peer-${index}`,name:`当地人 ${index+1}`}));
contacts[3]={...traveler,name:'注册前发现自己'};
const fakeSession=user=>({user,accessToken:user.id,refreshToken:'fixture-session'});
const errors=[];

async function setup(insecure=false){
 const context=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'});
 await context.addInitScript(insecure=>{
  localStorage.setItem('ourworld.locale','zh');
  if(insecure)Object.defineProperty(window,'isSecureContext',{value:false});
 },insecure);
 await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 await context.route('**/frontend-version.json',route=>route.abort());
 await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
 const state={accounts:new Map([[traveler.id,{...traveler}],[other.id,other]]),threads:new Map(),messages:new Map(),
  directCalls:[],messageCalls:[],registrations:[],patches:[],uploads:[],applications:[],
  feed:contacts,failDirect:false,loseMessageResponse:false};
 await context.route('**/api/v1/**',async route=>{
  const url=new URL(route.request().url());
  const path=url.pathname.replace('/api/v1','');
  const method=route.request().method();
  const current=state.accounts.get(route.request().headers().authorization?.slice(7));
  const body=()=>route.request().postDataJSON();
  if(path==='/places')return route.fulfill({json:{items:url.searchParams.get('kind')==='country'?[country]:[city]}});
  if(path===`/places/${city.id}`)return route.fulfill({json:city});
  if(path.endsWith('/people-feed'))return route.fulfill({json:{feedId:'fixture-feed',items:state.feed,nextCursor:null,exhausted:true}});
  if(path==='/auth/login')return route.fulfill({json:fakeSession(state.accounts.get(body().email.startsWith('other')?other.id:traveler.id))});
  if(path==='/auth/register/code'){assert.equal(body().birthDate,'1998-02-14');return route.fulfill({json:{ok:true}});}
  if(path==='/auth/register'){
   assert.equal(body().birthDate,'1998-02-14');
   assert.equal(body().code,'123456');
   state.registrations.push(body());
   const user={...traveler,name:body().name};
   state.accounts.set(user.id,user);
   return route.fulfill({json:fakeSession(user)});
  }
  if(path==='/me'&&current){
   if(method==='PATCH'){state.patches.push(body());Object.assign(current,body());}
   return route.fulfill({json:current});
  }
  if(path.startsWith('/users/')){
   const id=path.split('/').at(-1);
   const user=state.accounts.get(id)||contacts.find(person=>person.id===id);
   if(!user)return route.fulfill({status:404,json:{message:'No fixture for this profile'}});
   return route.fulfill({json:{user,
    layout:{schemaVersion:1,theme:'nocturne',accent:'#dbb473',blocks:[]},posts:[],packages:[],places:[city]}});
  }
  if(path==='/uploads'){
   assert.ok(current,'uploads require a session');
   const purpose=route.request().postData().match(/name="purpose"\r\n\r\n([^\r]+)/)?.[1];
   state.uploads.push(purpose);
   return route.fulfill({json:{id:`media-${state.uploads.length}`,url:`/api/v1/media/media-${state.uploads.length}`}});
  }
  if(path==='/health')return route.fulfill({json:{credentialPhotos:true,birthDateRequired:true}});
  if(path==='/verification'){
   assert.ok(current?.verified,'credential applications require a verified session');
   if(method==='POST'){state.applications.push(body());current.providerStatus='approved';current.accountType=body().kind;}
   const last=state.applications.at(-1);
   return route.fulfill({json:last?{kind:last.kind,status:'approved'}:null});
  }
  if(path==='/conversations/direct'){
   assert.ok(current?.verified,'the direct endpoint must not be called by a guest');
   assert.notEqual(body().userId,current.id,'the current account cannot contact itself');
   state.directCalls.push(body());
   if(state.failDirect){state.failDirect=false;return route.fulfill({status:503,json:{message:'会话暂时不可用'}});}
   const peer=contacts.find(person=>person.id===body().userId);
   const id=`thread-${peer.id}`;
   if(!state.threads.has(id))state.threads.set(id,{id,peer,cityId:city.id,unread:0,updatedAt:timestamp,createdAt:timestamp});
   return route.fulfill({json:state.threads.get(id)});
  }
  if(path==='/conversations'){
   assert.ok(current?.verified,'formal conversations are only loaded for verified accounts');
   return route.fulfill({json:{items:current.id===traveler.id?[...state.threads.values()]:[],nextCursor:null}});
  }
  const threadId=path.match(/^\/conversations\/([^/]+)\/messages$/)?.[1];
  if(threadId){
   assert.ok(current?.verified,'the messages endpoint must not be called by a guest');
   if(method==='POST'){
    const request=body();
    state.messageCalls.push(request);
    const existing=state.messages.get(request.clientMessageId);
    if(existing){assert.equal(existing.body,request.body);return route.fulfill({json:existing});}
    const message={...request,id:'sent-first',conversationId:threadId,senderId:current.id,sequence:1,createdAt:timestamp};
    state.messages.set(request.clientMessageId,message);
    state.threads.get(threadId).lastMessage=message.body;
    if(state.loseMessageResponse){state.loseMessageResponse=false;return route.abort('internetdisconnected');}
    return route.fulfill({json:message});
   }
   return route.fulfill({json:{items:[...state.messages.values()].filter(message=>message.conversationId===threadId),nextCursor:null}});
  }
  return route.fulfill({json:{items:[],nextCursor:null}});
 });
 const page=await context.newPage();
 page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
 page.setDefaultTimeout(12000);
 await page.goto(base);
 return {page,context,state};
}
const front=page=>page.locator('.deck-front h2');
async function showDeck(page){
 await page.locator('.home-search').click();
 await page.getByPlaceholder('搜索国家或城市').fill('巴黎');
 await openLocatedFixture(page,page.locator('.place-result').filter({hasText:'巴黎'}).first(),city);
 await page.getByRole('button',{name:'寻觅当地人',exact:true}).click();
 await front(page).waitFor();
}
async function swipe(page,direction=1){
 await page.locator('.people-deck[data-phase="idle"]').waitFor();
 const box=await page.locator('.deck-front').boundingBox();
 const x=box.x+box.width*.5,y=box.y+box.height*.35;
 await page.mouse.move(x,y);
 await page.mouse.down();
 await page.mouse.move(x+box.width*.42*direction,y,{steps:10});
 await page.mouse.up();
}
const chats=page=>page.locator('[data-tab="chat"]').click();
const pending=page=>page.getByRole('region',{name:'待联系',exact:true});
const auth=page=>page.getByRole('dialog',{name:'欢迎来到 YoTrip'});
async function credentials(page,email){
 await auth(page).getByLabel('邮箱',{exact:true}).fill(email);
 await auth(page).getByLabel('密码',{exact:true}).fill('Fixture-password-2026!');
}
async function register(page,identity){
 await auth(page).getByRole('button',{name:'还没有账号？注册'}).click();
 const dob=auth(page).getByLabel('出生日期',{exact:true});
 const proceed=auth(page).getByRole('button',{name:'确认并继续'});
 await expect(auth(page).getByLabel('邮箱',{exact:true})).toHaveCount(0);
 await expect(proceed).toBeDisabled();
 await dob.fill('2020-02-29');
 await expect(proceed).toBeDisabled();
 await expect(auth(page).getByText(/须年满 18 周岁/)).toBeVisible();
 await dob.fill('1998-02-14');
 await proceed.click();
 await auth(page).getByLabel('公开昵称').fill('地图上的旅人');
 await credentials(page,'new@example.test');
 await auth(page).getByRole('button',{name:'发送验证码'}).click();
 await auth(page).getByLabel('邮箱验证码').fill('123456');
 const submit=auth(page).getByRole('button',{name:'创建账号',exact:true});
 await expect(submit).toBeDisabled();
 await auth(page).getByLabel('选择身份').selectOption(identity);
 await submit.click();
 return page.getByRole('dialog',{name:'完善个人主页'});
}
async function signOut(page){
 await page.locator('[data-tab="profile"]').click();
 await page.getByRole('button',{name:'退出登录',exact:true}).click();
 await page.getByRole('button',{name:'确认退出',exact:true}).click();
 await page.getByRole('button',{name:'开始我的主页',exact:true}).waitFor();
}

try{
 const {context,page,state}=await setup();
 await showDeck(page);
 for(let index=0;index<5;index++){
  await expect(front(page)).toHaveText(contacts[index].name);
  await swipe(page);
 }
 await expect(front(page)).toHaveText(contacts[5].name);
 await swipe(page);
 await expect(page.getByRole('alert')).toContainText('游客最多保留 5 位');
 await expect(front(page)).toHaveText(contacts[5].name);
 await chats(page);
 await expect(pending(page).getByRole('listitem')).toHaveCount(5);
 await pending(page).getByRole('button',{name:`移除 ${contacts[1].name}`,exact:true}).click();
 await page.reload();
 await chats(page);
 await expect(pending(page).getByRole('listitem')).toHaveCount(4);

 state.feed=[contacts[0],contacts[5],contacts[6],contacts[7]];
 await page.locator('[data-tab="earth"]').click();
 await showDeck(page);
 await swipe(page);
 await expect(front(page)).toHaveText(contacts[5].name);
 await swipe(page);
 await expect(front(page)).toHaveText(contacts[6].name);
 await chats(page);
 await expect(pending(page).getByRole('listitem')).toHaveCount(5);
 await expect(pending(page).getByRole('button',{name:`移除 ${contacts[5].name}`,exact:true})).toBeVisible();
 assert.equal(state.directCalls.length,0);
 assert.equal(state.messageCalls.length,0);
 console.log('ok: guest cap, deduplication, removal, refresh and zero conversation writes');

 await pending(page).locator('.pending-contact-row').filter({hasText:contacts[0].name}).click();
 await page.getByRole('button',{name:'登录或注册后发消息'}).click();
 await auth(page).getByRole('button',{name:'关闭',exact:true}).click();
 await expect(page.locator('.pending-chat h1')).toHaveText(contacts[0].name);
 await page.getByRole('button',{name:'登录或注册后发消息'}).click();
 const profile=await register(page,'individual');
 await profile.getByLabel('头像').setInputFiles({
  name:'avatar.png',mimeType:'image/png',buffer:Buffer.from('fixture-avatar'),
 });
 await profile.getByRole('button',{name:'选择城市'}).click();
 const picker=page.getByRole('dialog',{name:'选择城市',exact:true});
 await picker.getByRole('button',{name:'巴黎 · 法国'}).click();
 await picker.getByRole('button',{name:'确认选择'}).click();
 await profile.getByLabel('简介').fill('我喜欢城市漫步。');
 await profile.getByRole('button',{name:'保存并继续'}).click();
 await expect(profile).toHaveCount(0);
 await expect(page.locator('.pending-chat h1')).toHaveText(contacts[0].name);
 assert.deepEqual(state.registrations.map(({name,...data})=>[name,Object.keys(data).sort()]),[
  ['地图上的旅人',['birthDate','code','email','password']],
 ]);
 assert.deepEqual(state.patches,[{avatar:'/api/v1/media/media-1',cityIds:[city.id],bio:'我喜欢城市漫步。'}]);
 assert.deepEqual(state.uploads,['public']);
 assert.equal(state.directCalls.length,0,'signup and profile setup do not start a chat');

 const draft='你好，我想了解巴黎。';
 await page.getByRole('textbox',{name:'消息',exact:true}).fill(draft);
 state.failDirect=true;
 await page.getByRole('button',{name:'发送',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('操作未能完成');
 await expect(page.getByRole('textbox',{name:'消息',exact:true})).toHaveValue(draft);
 assert.equal(state.messageCalls.length,0);
 state.loseMessageResponse=true;
 await page.getByRole('button',{name:'重试发送',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('网络连接失败');
 assert.equal(state.messages.size,1);
 await page.reload();
 await chats(page);
 await expect(pending(page).getByRole('listitem')).toHaveCount(4);
 await expect(pending(page).getByText(contacts[3].name,{exact:true})).toHaveCount(0);
 await pending(page).locator('.pending-contact-row').filter({hasText:contacts[0].name}).click();
 await expect(page.getByRole('textbox',{name:'消息',exact:true})).toHaveValue(draft);
 await page.getByRole('button',{name:'重试发送',exact:true}).click();
 await expect(page.locator('.message-bubble').getByText(draft,{exact:true})).toHaveCount(1);
 assert.equal(state.threads.size,1);
 assert.equal(state.messages.size,1);
 assert.equal(state.messageCalls.length,2);
 assert.equal(state.messageCalls[0].clientMessageId,state.messageCalls[1].clientMessageId);
 await page.getByRole('button',{name:'返回',exact:true}).click();
 await expect(pending(page).getByRole('listitem')).toHaveCount(3);
 console.log('ok: account claiming, self-filtering, optional fields, exact return and idempotent first send');

 await signOut(page);
 await chats(page);
 await expect(pending(page)).toHaveCount(0);
 await page.getByRole('button',{name:'登录，开始对话',exact:true}).click();
 await credentials(page,'other@example.test');
 await auth(page).getByRole('button',{name:'进入我的世界'}).click();
 await expect(page.getByRole('heading',{name:'消息',exact:true})).toBeVisible();
 await expect(pending(page)).toHaveCount(0);
 await signOut(page);
 await chats(page);
 await page.getByRole('button',{name:'登录，开始对话',exact:true}).click();
 await credentials(page,'owner@example.test');
 await auth(page).getByRole('button',{name:'进入我的世界'}).click();
 await expect(pending(page).getByRole('listitem')).toHaveCount(3);
 state.feed=contacts.filter(person=>person.id!==traveler.id).slice(1);
 await page.locator('[data-tab="earth"]').click();
 await showDeck(page);
 for(const contact of state.feed){
  await expect(front(page)).toHaveText(contact.name);
  await swipe(page);
 }
 await expect(page.getByText('已查看所有当地人',{exact:true})).toBeVisible();
 assert.equal(state.threads.size,7,'signed-in swipes have no guest cap');
 console.log('ok: account isolation and no guest cap for signed-in chats');
 await context.close();

 {
  const {context,page,state}=await setup();
  await showDeck(page);
  await swipe(page);
  await chats(page);
  await pending(page).locator('.pending-contact-row').first().click();
  await page.getByRole('button',{name:'登录或注册后发消息'}).click();
  await credentials(page,'owner@example.test');
  await auth(page).getByRole('button',{name:'进入我的世界'}).click();
  await expect(auth(page)).toHaveCount(0);
  await expect(page.locator('.pending-chat h1')).toHaveText(contacts[0].name);
  await expect(page.getByRole('textbox',{name:'消息',exact:true})).toBeEditable();
  assert.equal(state.directCalls.length,0);
  console.log('ok: existing accounts return to the selected pending contact after login');
  await context.close();
 }

 for(const [identity,insecure,defer=false] of [
  ['guide',false],['agency',false],['guide',true],['agency',true],['guide',true,true],
 ]){
  const {context,page,state}=await setup(insecure);
  await showDeck(page);
  await swipe(page);
  await chats(page);
  await pending(page).locator('.pending-contact-row').first().click();
  await page.getByRole('button',{name:'登录或注册后发消息'}).click();
  const profile=await register(page,identity);
  await profile.getByRole('button',{name:'跳过'}).click();
  const application=page.getByRole('dialog',{name:'资质认证',exact:true});
  await expect(application).toContainText('平台不核验');
  await expect(application.getByRole('button',{name:'现在认证'})).toBeEnabled();
  await expect(application).not.toContainText('HTTPS');
  if(defer){
   await application.getByRole('button',{name:'稍后认证'}).click();
   await expect(application).toHaveCount(0);
   assert.equal(state.uploads.length,0);
   assert.equal(state.applications.length,0);
  }else{
   await application.getByRole('button',{name:'现在认证'}).click();
   const form=page.getByRole('dialog',{name:identity==='guide'?'认证向导':'旅行社资质认证'});
   if(new URL(base).protocol==='http:')await expect(form).toContainText('照片传输未加密');
   await form.getByLabel('选择资质证照片').setInputFiles({
    name:'licence.png',mimeType:'image/png',buffer:Buffer.from('fixture-photo'),
   });
   await form.getByRole('button',{name:'上传并展示资质证'}).click();
   await expect(form).toHaveCount(0);
   assert.deepEqual(state.uploads,['credential']);
   assert.deepEqual(state.applications,[{kind:identity,photoId:'media-1',sharePhoto:true}]);
   assert.equal(state.accounts.get(traveler.id).providerStatus,'approved');
  }
  await expect(page.locator('.pending-chat h1')).toHaveText(contacts[0].name);
  assert.equal(state.accounts.get(traveler.id).accountType,defer?'individual':identity);
  assert.equal(state.directCalls.length,0);
  assert.equal(state.patches.length,0);
  console.log(`ok: ${identity} ${defer?'deferral':'instant certification'} (insecure=${insecure}) preserves the pending conversation`);
  await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{
 await browser.close();
}
