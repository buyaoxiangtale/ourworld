import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {openLocatedFixture} from './search-location.mjs';
import {preview} from 'vite';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(root,'.playwright-browsers');
const {chromium}=await import('playwright');
const vite=process.env.YOTRIP_WEB_URL?null:await preview({configFile:false,root:resolve(root,'apps/web'),preview:{host:'127.0.0.1',port:5179,strictPort:true}});
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:5179';
const output=resolve(root,'artifacts/photo-focus');await mkdir(output,{recursive:true});
const user={id:'demo-traveler',name:'林予',avatar:'/api/v1/seed/avatar/demo-traveler.jpg',bio:'用步行认识一座城市。',verified:true,providerStatus:'none',role:'user',tags:['城市漫步','摄影'],cityIds:['city-paris']};
const people=[
 {...user,id:'fixture-guide-paris',name:'Claire',avatar:'/api/v1/seed/avatar/demo-guide-paris.jpg',cardPhoto:'/api/v1/seed/city/paris.jpg?preview=detail',providerStatus:'approved',accountType:'guide',bio:'住在巴黎。喜欢美术馆、旧书店，和街角一杯慢慢喝的咖啡。',signature:'  一起去河岸看落日。  ',tags:['建筑摄影','艺术','咖啡'],priceRange:{min:95,max:120,currency:'USD',unit:'day'}},
 {...user,id:'fixture-guide-tokyo',name:'Haruka',avatar:'/api/v1/seed/avatar/demo-guide-tokyo.jpg',accountType:'individual',bio:'一起寻找这座城市安静的一面。',priceRange:{min:110,max:150,currency:'USD',unit:'day'},experienceYears:7,quote:'私人讲解',rating:4.5},
 {...user,id:'fixture-guide-longname',name:'Alexandria · 一个很长的中英文姓名',avatar:'/api/v1/seed/avatar/load-0002.jpg',signature:'在陌生的城市里，我喜欢沿着河岸慢慢走，经过市场和旧书店，看街边亮起第一盏灯。'.repeat(2)},
];
const city={id:'city-paris',kind:'city',parentId:'country-france',name:{zh:'巴黎',en:'Paris'},country:'France',lat:48.86,lng:2.35,image:'/api/v1/seed/city/paris.jpg',description:{zh:'走进巴黎的街角、书店与河岸，认识一位分享城市日常的当地人。',en:'Meet the everyday city through someone who calls it home.'}};
const country={...city,id:'country-france',kind:'country',name:{zh:'法国',en:'France'}};
const conversation={id:'visual-conversation',peer:people[0],unread:0,lastMessage:'你好，欢迎来到巴黎。',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
const layout={schemaVersion:1,theme:'nocturne',accent:'#a14f58',blocks:[{id:'intro',type:'intro',span:2,size:'compact'},{id:'gallery',type:'gallery',span:2,size:'expanded',refs:[city.image]},{id:'skills',type:'skills',span:1,size:'compact'},{id:'cities',type:'cities',span:1,size:'compact'}]};
const resource=person=>({user:person,layout,packages:[],posts:[],reviews:[],places:[city]});
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']});
const checks=[],errors=[];
try{
 for(const viewport of [{width:360,height:640},{width:390,height:844},{width:430,height:932}]){
  const context=await browser.newContext({viewport,locale:'zh-CN',hasTouch:true});let failConnect=false,connects=0,missingPhoto=false,favorite=false,pendingConnect;
  const joinedPeers=new Set();
  const blockedLocals=new Set();
  if(context.routeWebSocket)await context.routeWebSocket('**/api/v1/ws**',ws=>ws.close());
  await context.route('**/globe/index.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><script>window.YoTripGlobe={ready:true,receive(){}};</script>'}));
  await context.route('**/assets/mount-miniature-*.js',route=>route.abort());
  await context.addInitScript(session=>{if(!sessionStorage.getItem('yotrip.noTestSession'))sessionStorage.setItem('ourworld.session',JSON.stringify(session));},{accessToken:'isolated-ui-fixture',refreshToken:'isolated-ui-fixture',user});
  await context.route('**/api/v1/**',async route=>{
   const u=new URL(route.request().url()),path=u.pathname.replace('/api/v1','');
   const photo=path.match(/^\/seed\/(avatar|city)\/(.+)\.jpg$/);
   if(photo){if(missingPhoto&&(photo[1]==='avatar'||u.searchParams.get('preview')==='detail'))return route.fulfill({status:404});const index=photo[2].includes('tokyo')?'02':photo[2].includes('traveler')||photo[2].startsWith('load-')?'03':'01';return route.fulfill({contentType:'image/jpeg',body:await readFile(resolve(root,photo[1]==='avatar'?`apps/api/assets/photos/portraits/${index}.jpg`:'apps/api/assets/photos/places/paris.jpg'))});}
   let data={};
   if(path==='/places')data={items:u.searchParams.get('kind')==='country'?[country]:u.searchParams.get('q')?[city]:[city]};
   else if(path===`/places/${city.id}`)data=city;
   else if(path==='/favorites')data={items:favorite?[city]:[]};
   else if(path===`/favorites/${city.id}`){favorite=route.request().method()==='PUT';data={saved:favorite};}
   else if(path.includes('/people-feed')){
    assert.equal(path,`/cities/${city.id}/people-feed`);
    assert.ok(!u.searchParams.has('cityIds')&&!u.searchParams.has('coverage'));
    data=u.searchParams.has('cursor')
     ?{feedId:'visual-fixture',items:people.filter(person=>!blockedLocals.has(person.id)),nextCursor:null,exhausted:true}
     :{feedId:'visual-fixture',items:[
      {...people[0],id:'demo-guide-cairo',name:'Amira · 演示当地人'},
      {...people[1],id:'load-0003',name:'压测演示账号'},
     ],nextCursor:'2',exhausted:false};
   }
   else if(path==='/conversations/direct'){
    connects++;
    const payload=route.request().postDataJSON();
    if(payload.userId===people[0].id)assert.equal(payload.restoreRemoved,true,'a right swipe requests restoration');
    if(pendingConnect)await pendingConnect.promise;
    if(failConnect)return route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'暂时无法加入对话，请重试'}});
    joinedPeers.add(payload.userId);
    data=conversation;
   }
   else if(path==='/conversations')data={items:[conversation]};
   else if(path.endsWith('/messages'))data={items:[{id:'fixture-message',conversationId:conversation.id,senderId:people[0].id,sequence:1,type:'text',body:'你好，欢迎来到巴黎。你想先逛美术馆，还是去河边散步？',createdAt:new Date().toISOString()}],nextCursor:null};
   else if(path.startsWith('/users/')){
    const person=people.find(p=>p.id===path.split('/').pop())||user;
    data={...resource(person),hasDirectConversation:joinedPeers.has(person.id)};
   }
   else if(path==='/me')data=user;
   else if(path==='/profile/draft')data={revision:1,layout,publishedRevision:1};
   else if(path==='/profile/history')data={items:[]};
   else if(path.endsWith('/ws'))return route.abort();
   return route.fulfill({json:data});
  });
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('.home-search').click();await page.getByPlaceholder('搜索国家或城市').fill('巴黎');await openLocatedFixture(page,page.locator('.place-result').filter({hasText:'巴黎'}).first(),city);
  await page.getByRole('button',{name:'收藏城市',exact:true}).click();
  await page.getByRole('button',{name:'取消收藏',exact:true}).click();
  await page.getByRole('button',{name:'收藏城市',exact:true}).waitFor();
  assert.equal(favorite,false,'the saved city can be removed again');
  await page.getByRole('button',{name:'寻觅当地人',exact:true}).click();await page.locator('.person-photo-name h2').waitFor();
  await page.locator('.person-photo>.cover').evaluate(img=>img.decode());
  assert.equal(await page.locator('.person-photo>.cover').getAttribute('src'),people[0].cardPhoto);
  assert.equal(await page.locator('.deck-back.depth-1 .cover').getAttribute('src'),people[1].avatar);
  assert.equal(await page.locator('.person-photo-name h2').innerText(),'Claire');
  assert.match(await page.locator('.person-meta').innerText(),/USD 95–120/,'approved service prices are visible');
  assert.equal(await page.locator('.person-signature').innerText(),people[0].signature.trim());
  assert.doesNotMatch(await page.locator('.person-photo-name').innerText(),/建筑摄影|艺术|咖啡/,'card captions omit hobbies');
  await page.locator('.bottom-nav').waitFor({state:'visible'});
  const photoBox=await page.locator('.person-photo').boundingBox(),overlayBox=await page.locator('.people-overlay').boundingBox(),cardBox=await page.locator('.person-card.deck-front').boundingBox();
  assert(photoBox.height/overlayBox.height>=.70,'photo dominates the discovery viewport, including on the smallest screen');
  assert(Math.abs(photoBox.height-cardBox.height)<2,'photo fills the complete card');
  assert.equal(await page.locator('.person-content,.people-intro,.swipe-guide,.person-location').count(),0,'no repeated location, white details panel or tutorial copy');
  for(const button of await page.locator('.person-details,.people-overlay .page-header button').all()){const box=await button.boundingBox();assert(box.width>=44&&box.height>=44,'all discovery controls retain accessible touch targets');}
  assert.equal(await page.getByRole('button',{name:'相遇范围',exact:true}).count(),0);

  const nav=await page.locator('.bottom-nav').boundingBox();assert(cardBox.y+cardBox.height<=nav.y+1,'people card must remain above navigation');assert(nav.y-cardBox.y-cardBox.height<20,'no empty action-button band remains');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no page overflow');
  assert.equal(await page.locator('.people-actions').count(),0,'discovery has no skip or connect buttons');
  await page.screenshot({path:resolve(output,`people-${viewport.width}.png`),animations:'disabled'});
  await page.locator('.person-details').click();await page.getByRole('dialog').locator('.profile-portrait .cover').waitFor();await page.getByRole('dialog').locator('.profile-portrait .cover').evaluate(img=>img.decode());await page.screenshot({path:resolve(output,`profile-${viewport.width}.png`),animations:'disabled'});
  await page.getByRole('dialog').getByRole('button',{name:'返回',exact:true}).click();await page.locator('.public-profile-shell').waitFor({state:'hidden'});assert.equal(await page.locator('.person-photo-name h2').innerText(),'Claire');
  const cardProfile=page.getByRole('dialog',{name:'个人主页',exact:true});
  const tapPoint={x:cardBox.x+cardBox.width/2,y:cardBox.y+cardBox.height*.4};
  const previousConnects=connects;
  if(viewport.width<430){
   await page.touchscreen.tap(tapPoint.x,tapPoint.y);
   assert.equal(await cardProfile.count(),0,'one tap keeps the current card open');
   await page.touchscreen.tap(tapPoint.x,tapPoint.y);
  }else await page.mouse.dblclick(tapPoint.x,tapPoint.y);
  await cardProfile.getByRole('heading',{name:'Claire',exact:true}).waitFor();
  await cardProfile.getByRole('button',{name:'返回',exact:true}).click();
  await cardProfile.waitFor({state:'hidden'});
  assert.equal(connects,previousConnects,'opening a profile does not join a chat');
  assert.equal(await page.locator('.deck-front h2').innerText(),'Claire');
  const drag=async ratio=>{const box=await page.locator('.person-card.deck-front').boundingBox();const x=box.x+box.width*.45,y=box.y+Math.min(120,box.height*.3);await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+box.width*ratio,y,{steps:10});await page.mouse.up();};
  if(viewport.width<=390){
   const front=page.locator('.deck-front'),back=page.locator('.deck-back.depth-1');
   const box=await front.boundingBox(),x=box.x+box.width*.5,y=box.y+100;
   const motion=locator=>locator.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).toJSON());
   const restingScale=(await motion(back)).a;
   const cdp=await context.newCDPSession(page);
   for(const sign of [1,-1]){
    if(sign>0){
     await page.mouse.move(x,y);await page.mouse.down();
     await page.mouse.move(x+box.width*.18,y+22,{steps:8});
    }else{
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
     for(let step=1;step<=8;step++){
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-box.width*.18*step/8,y:y+22*step/8}]});
     }
    }
    const frame=await motion(front);
    assert(Math.sign(frame.b)===sign&&Math.abs(frame.b)>.08,'the card tilts in the direction of the drag');
    assert((await motion(back)).a>restingScale+.02,'the next card visibly grows toward the foreground');
    const active=sign>0?'talk':'pass',inactive=sign>0?'pass':'talk';
    const indicator=front.locator(`.person-photo > .swipe-indicator.${active}`);
    assert.equal(await indicator.locator(sign>0?'.lucide-message-circle':'.lucide-x').getAttribute('width'),'104','the indicator shows the larger direction icon');
    if(sign<0)assert.equal(await indicator.evaluate(el=>getComputedStyle(el).color),'rgb(255, 69, 69)','the pass icon is red');
    assert.equal(await indicator.textContent(),'','the indicator contains only an icon');
    assert(await indicator.evaluate(el=>{
     const {borderTopWidth,backgroundColor}=getComputedStyle(el);
     return borderTopWidth==='0px'&&backgroundColor==='rgba(0, 0, 0, 0)';
    }),'the indicator has no frame or fill');
    assert(Number(await indicator.evaluate(el=>getComputedStyle(el).opacity))>.55,'the swipe feedback follows drag progress');
    assert.equal(await front.locator(`.swipe-indicator.${inactive}`).evaluate(el=>getComputedStyle(el).opacity),'0');
    assert(await indicator.evaluate((el,side)=>{
     const photo=el.parentElement;
     const inset=side==='talk'?el.offsetLeft:photo.clientWidth-el.offsetLeft-el.offsetWidth;
     const {x,y,width,height}=el.getBoundingClientRect();
     return el.offsetParent===photo&&inset===18&&el.offsetTop===18&&
      document.elementFromPoint(x+width/2,y+height/2)?.closest('.deck-front')===photo.closest('.deck-front');
    },active),'the icon is inside the correct top corner and follows the active card');
    if(sign>0)await page.mouse.up();
    else{
     await page.waitForTimeout(130);
     await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    await page.locator('.people-deck[data-phase="idle"]').waitFor();
    assert.equal(await front.locator('h2').innerText(),'Claire','a short diagonal drag springs back');
   }
  }
  if(viewport.width===360){
   const card=page.locator('.person-card.deck-front');
   const box=await card.boundingBox();
   await card.evaluate(el=>el.addEventListener('gotpointercapture',event=>{el.dataset.testPointer=event.pointerId;},{once:true}));
   await page.mouse.move(box.x+box.width*.3,box.y+100);
   await page.mouse.down();
   await page.mouse.move(box.x+box.width*.7,box.y+100,{steps:10});
   await card.evaluate(el=>el.releasePointerCapture(Number(el.dataset.testPointer)));
   await page.mouse.move(viewport.width-2,viewport.height-2);
   await page.mouse.up();
   await page.waitForFunction(()=>document.querySelector('.people-deck').dataset.phase==='idle',undefined,{timeout:1800});
   assert.equal(await page.locator('.person-photo-name h2').innerText(),'Claire','losing the pointer restores the same card');
   assert.equal(connects,0,'an interrupted gesture does not create a chat');
  }
  await drag(.24);assert.equal(await page.locator('.person-photo-name h2').innerText(),'Claire');assert.equal(connects,0);await page.waitForFunction(()=>Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('.person-card.deck-front')).transform).m41)<.5);
  failConnect=true;pendingConnect=Promise.withResolvers();
  try{
   await drag(.26);
   await page.getByRole('status').filter({hasText:'正在加入聊天'}).waitFor();
   await page.waitForFunction(()=>Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('.person-card.deck-front')).transform).m41)<.5);
   assert.equal(await page.locator('.person-photo-name h2').innerText(),'Claire','the current card stays visible on a slow network');
   assert.equal(connects,1,'one swipe creates one request');
   if(viewport.width===390){
    await page.getByText('请求超时，请重试。',{exact:true}).waitFor({timeout:10000});
    assert.equal(await page.locator('.person-photo-name h2').innerText(),'Claire','a timeout keeps the same card');
   }
  }finally{pendingConnect.resolve();pendingConnect=undefined;}
  await page.locator('.people-overlay .error-box').waitFor();
  failConnect=false;
  if(viewport.width===430)await page.evaluate(()=>{
   const raf=window.requestAnimationFrame;
   window.resumeSwipeFrames=()=>{window.requestAnimationFrame=raf;};
   window.requestAnimationFrame=callback=>raf(time=>{
    if(document.querySelector('.people-deck')?.dataset.phase!=='committing')callback(time);
   });
  });
  await page.getByRole('button',{name:'重试',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.person-photo-name h2')?.textContent==='Haruka');
  const localCard=page.locator('.deck-front .person-photo-name');
  assert.equal(await localCard.locator('.person-meta').count(),0,'an unapproved individual has no service price or retired rating');
  assert.equal(await localCard.locator(':scope > span').count(),0,'an unapproved individual has no service badge');
  assert.doesNotMatch(await localCard.innerText(),/110|7 年|私人讲解/,'the card hides the unapproved service details');
  assert.equal(await localCard.locator('.person-signature').count(),0,'a missing signature leaves no caption line');
  if(viewport.width===430)await page.evaluate(()=>window.resumeSwipeFrames());
  assert.equal(connects,2,'retry joins the same contact only once');
  await page.locator('.deck-back.depth-1 img').evaluate(img=>img.dataset.testPromotion='same-photo');
  await drag(-.26);await page.waitForFunction(()=>document.querySelector('.person-photo-name h2')?.textContent?.startsWith('Alexandria'));
  assert.equal(await page.locator('.deck-front img').getAttribute('data-test-promotion'),'same-photo','the revealed photo is promoted without remounting');
  const longSignature=page.locator('.deck-front .person-signature');
  assert.equal(await longSignature.textContent(),people[2].signature);
  assert(await longSignature.evaluate(el=>{
   const details=el.closest('.deck-front').querySelector('.person-details');
   return el.scrollHeight>el.clientHeight&&el.clientHeight<=2*parseFloat(getComputedStyle(el).lineHeight)+1&&
    el.getBoundingClientRect().right<details.getBoundingClientRect().left;
  }),'the signature uses at most two lines and stays clear of the profile button');
  await page.screenshot({path:resolve(output,`long-name-${viewport.width}.png`),animations:'disabled'});
  if(viewport.width===430){
   await page.emulateMedia({reducedMotion:'reduce'});
   const front=page.locator('.deck-front'),box=await front.boundingBox(),x=box.x+box.width*.6,y=box.y+100;
   await page.mouse.move(x,y);await page.mouse.down();
   await page.mouse.move(x-box.width*.26,y+20,{steps:10});
   assert(await front.evaluate(el=>{
    const matrix=new DOMMatrix(getComputedStyle(el).transform);
    return matrix.m41<0&&matrix.b===0&&matrix.m42===0;
   }),'reduced motion keeps direct horizontal control without tilt or lift');
   await page.mouse.up();
  }else await drag(-.26);
  const finished=page.getByRole('heading',{name:'已查看所有当地人',exact:true});
  await finished.waitFor();
  const panel=await page.locator('.people-feed-panel').boundingBox();
  assert(panel.y>=overlayBox.y&&panel.y+panel.height<=nav.y,'the end-of-round panel stays above navigation');
  assert.equal(await page.getByRole('button',{name:'调整范围',exact:true}).count(),0);
  await finished.click();
  assert(await finished.isVisible(),'tapping within the panel leaves it open');
  await page.getByRole('button',{name:'重新开始',exact:true}).click();
  await page.locator('.person-photo-name h2').filter({hasText:/^Haruka$/}).waitFor();
  assert.equal(await page.locator('.people-deck img[alt="Claire"]').count(),0);
  if(viewport.width===360){
   const peerId=people[2].id;
   const remote=async(event,data)=>page.evaluate(detail=>window.dispatchEvent(new CustomEvent('yotrip:realtime',{detail})),
    {event,data:{conversationId:'remote-conversation',...data}});
   const participants={participantIds:[user.id,peerId]};
   await remote('conversation.created',participants);
   await page.locator('.people-deck .deck-back').waitFor({state:'detached'});
   assert.equal(await page.locator('.person-photo-name h2').innerText(),'Haruka','a new chat removes only its prefetched card');
   const nextLocal=page.locator('.people-deck .deck-back');
   await remote('conversation.list-state',{peerId,state:'removed'});
   await nextLocal.waitFor();
   await remote('message.created',{...participants,senderId:user.id});
   assert.equal(await nextLocal.count(),1,'an outbound message leaves the peer eligible');
   await remote('message.created',{...participants,senderId:peerId});
   await nextLocal.waitFor({state:'detached'});
   await remote('conversation.list-state',{peerId,state:'removed'});
   await nextLocal.waitFor();
   blockedLocals.add(peerId);
   await remote('people-feed.changed',{});
   await nextLocal.waitFor({state:'detached'});
   await page.locator('.person-photo-name h2').filter({hasText:/^Haruka$/}).waitFor();
   blockedLocals.delete(peerId);
   await remote('people-feed.changed',{});
   await nextLocal.waitFor();
   await remote('friendship.changed',participants);
   await nextLocal.waitFor({state:'detached'});
   await remote('friendship.changed',{...participants,state:'removed'});
   await nextLocal.waitFor();
   await remote('friendship.changed',participants);
   await nextLocal.waitFor({state:'detached'});
   blockedLocals.add(people[1].id);
   await remote('people-feed.changed',{});
   await page.getByRole('heading',{name:'当前城市暂无当地人',exact:true}).waitFor();
   blockedLocals.delete(people[1].id);
   await remote('people-feed.changed',{});
   await page.locator('.person-photo-name h2').filter({hasText:/^Haruka$/}).waitFor();
  }
  if(viewport.width===390){
   await page.locator('.person-details').click();
   const profile=page.getByRole('dialog',{name:'个人主页',exact:true});
   await profile.getByRole('button',{name:'加入对话',exact:true}).click();
   await page.getByRole('status').filter({hasText:'已加入聊天列表'}).waitFor();
   await profile.getByRole('status').filter({hasText:'已加入会话'}).waitFor();
   assert.equal(await profile.getByRole('button',{name:'加入对话',exact:true}).count(),0);
   await profile.getByRole('button',{name:'返回',exact:true}).click();
   await profile.waitFor({state:'hidden'});
   await page.getByRole('heading',{name:people[2].name,exact:true}).waitFor();
   await drag(-.36);
   await finished.waitFor();
   await page.touchscreen.tap(panel.x+panel.width/2,panel.y-30);
   await page.locator('.people-overlay').waitFor({state:'hidden'});
   assert.equal(await page.locator('.city-details-page,.country-cities-page').count(),0,'tapping the map background closes directly to the globe');
   await page.locator('.home-search').waitFor({state:'visible'});
  }
  await page.locator('.bottom-nav').getByRole('button',{name:'聊天',exact:true}).click();await page.locator('.conversation-row').first().click();await page.locator('.message-bubble').waitFor();await page.locator('.toast').waitFor({state:'hidden',timeout:6000});await page.screenshot({path:resolve(output,`chat-${viewport.width}.png`),animations:'disabled'});
  assert((await page.locator('.message-bubble').evaluate(el=>getComputedStyle(el).fontSize))==='16px');
  if(viewport.width===390){
   await page.locator('.thread-header .thread-person').click();
   const profile=page.getByRole('dialog',{name:'个人主页',exact:true});
   await profile.getByRole('status').filter({hasText:'已加入会话'}).waitFor();
   assert.equal(await profile.getByRole('button',{name:'加入对话',exact:true}).count(),0);
   await profile.getByRole('button',{name:'返回',exact:true}).click();
   await profile.waitFor({state:'hidden'});
   await page.locator('.thread-header').getByRole('button',{name:'返回',exact:true}).click();await page.locator('.conversation-row').first().waitFor();
   await page.locator('.bottom-nav [data-tab="profile"]').click();await page.getByRole('button',{name:'设置',exact:true}).click();await page.screenshot({path:resolve(output,'settings-390.png'),animations:'disabled'});
   await page.getByRole('dialog').getByRole('group',{name:'界面语言'}).getByRole('button',{name:'English',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
   await page.getByRole('button',{name:'Edit profile',exact:true}).click();
   await page.getByRole('button',{name:'Edit nickname',exact:true}).click();await page.getByRole('dialog',{name:'Nickname',exact:true}).getByRole('textbox').waitFor();await page.screenshot({path:resolve(output,'editor-390.png'),animations:'disabled'});
   await page.reload({waitUntil:'domcontentloaded'});missingPhoto=true;await page.locator('.home-search').click();await page.locator('.search-sheet-input input').fill('Paris');await openLocatedFixture(page,page.locator('.place-result').first(),city);await page.getByRole('button',{name:'Meet the locals',exact:true}).click();
   await page.locator('.person-photo>.no-image').waitFor();await page.screenshot({path:resolve(output,'photo-failure-390.png'),animations:'disabled'});
   // The fixture feed is exhausted after the long-name card; run the enlarged-text
   // layout check on the card that is on screen (photo-failure state is captured above).
   missingPhoto=false;await page.locator('.person-photo-name').waitFor();
   await page.evaluate(()=>{for(const el of document.querySelectorAll('.people-overlay h1,.people-overlay h2,.person-photo-name>span'))el.style.fontSize=`${parseFloat(getComputedStyle(el).fontSize)*1.25}px`;});
   const largeCard=await page.locator('.person-card.deck-front').boundingBox(),largeNav=await page.locator('.bottom-nav').boundingBox();assert(largeCard.y+largeCard.height<=largeNav.y+1,'large text keeps the card above navigation');await page.screenshot({path:resolve(output,'large-text-390.png'),animations:'disabled'});
   await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('ourworld.session');sessionStorage.setItem('yotrip.noTestSession','1');localStorage.setItem('ourworld.locale','zh');});await page.reload({waitUntil:'domcontentloaded'});await page.locator('.bottom-nav [data-tab="profile"]').click();await page.getByRole('button',{name:'开始我的主页',exact:true}).click();await page.getByLabel('邮箱',{exact:true}).waitFor();await page.screenshot({path:resolve(output,'auth-390.png'),animations:'disabled'});
   checks.push({scenario:'English, photo failure/recovery, 125% text, settings, editor and authentication',passed:true});
  }
  checks.push({viewport,passed:true,checks:['photo card and swipe-only chat navigation','card above safe area','double-tapping or double-clicking opens the current profile','profile return preserves current card','below threshold rebounds','failed connect keeps current card','right connect advances','left pass promotes the same image','current-city feed, end-of-round panel and restart','long name','chat typography',
   ...(viewport.width<=390?['corner icons on the moving card, tilt and stack growth with mouse and touch']:[]),
   ...(viewport.width===360?['a conversation created elsewhere removes its prefetched card']:[]),
   ...(viewport.width===390?['a public profile shows the joined state immediately and on reopening','connecting from a profile removes its cached card','tapping outside the completed panel returns directly to the map']:[]),
   ...(viewport.width===430?['reduced motion omits automatic travel and tilt']:[])]});
  await context.close();
 }
 assert.equal(errors.length,0,errors.join('\n'));
 await writeFile(resolve(output,'ui-report.json'),JSON.stringify({passed:true,method:'Actual React app and bundled JPEGs; isolated API fixtures. Does not verify live backend or native rendering.',checks,errors},null,2));
 console.log(JSON.stringify({passed:true,checks,errors},null,2));
}catch(error){await writeFile(resolve(output,'ui-report.json'),JSON.stringify({passed:false,error:String(error),checks,errors},null,2));for(const p of browser.contexts().flatMap(c=>c.pages()))await p.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});throw error;}finally{await browser.close();if(vite)await new Promise(resolve=>vite.httpServer.close(resolve));}
