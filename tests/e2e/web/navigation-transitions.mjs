import assert from 'node:assert/strict';
import {chromium,expect,webkit} from '@playwright/test';
import {browseCityCard,openLocatedFixture} from './search-location.mjs';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const engine=process.env.YOTRIP_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch(engine===chromium?{args:['--no-proxy-server','--disable-gpu']}:{executablePath:process.env.YOTRIP_WEBKIT_BINARY});
const user={id:'route-author',name:'同行者',bio:'',verified:true,role:'user',cityIds:[],tags:[]};
const country={id:'country-france',kind:'country',country:'France',name:{zh:'法国',en:'France'},description:{zh:'城市与乡村。',en:'Cities and countryside.'}};
const paris={...country,id:'city-paris',kind:'city',parentId:country.id,name:{zh:'巴黎',en:'Paris'}};
const lyon={...paris,id:'city-lyon',name:{zh:'里昂',en:'Lyon'}};
const post={id:'route-story',title:'沿着河岸走',body:'旅行手记正文。',images:['/fixture/route-story.svg'],cityId:paris.id,userId:user.id,author:user,createdAt:'2026-12-03T00:00:00Z',editedAt:null,likes:0,translations:{}};

try{
 for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<800,hasTouch:width<800,locale:'zh-CN'});
  const storyModule=Promise.withResolvers(),profileModule=Promise.withResolvers(),chatModule=Promise.withResolvers();
  const detail=Promise.withResolvers(),photo=Promise.withResolvers();
  let communityRequests=0,citiesRequests=0,countryRequests=0,cityStoryRequests=0;
  await context.addInitScript(()=>localStorage.setItem('ourworld.locale','zh'));
  await context.route(/\/assets\/Stories-[^/]+\.js$/,async route=>{await storyModule.promise;await route.continue();});
  await context.route(/\/assets\/Profile-[^/]+\.js$/,async route=>{await profileModule.promise;await route.continue();});
  await context.route(/\/assets\/Chat-[^/]+\.js$/,async route=>{await chatModule.promise;await route.continue();});
  await context.route('**/globe/index.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body><script>window.YoTripGlobe={ready:true};</script></body>'}));
  await context.route('**/fixture/route-story.svg',async route=>{
   await photo.promise;
   await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="720"><rect width="400" height="720" fill="#395661"/></svg>'});
  });
  await context.route('**/api/v1/**',async route=>{
   const {pathname,searchParams}=new URL(route.request().url());
   const path=pathname.slice('/api/v1'.length);
   let json={items:[]};
   if(path==='/posts'){
    if(searchParams.has('cityId'))cityStoryRequests++;
    else communityRequests++;
    json={items:Array.from({length:24},(_,i)=>({...post,id:i?post.id+i:post.id,title:i?post.title+i:post.title,images:[]})),nextCursor:null};
   }else if(path==='/posts/'+post.id){
    await detail.promise;
    json=post;
   }else if(path.startsWith('/users/'))json={user,layout:null,places:[paris],posts:[post],packages:[],reviews:[]};
   else if(path==='/places'){
    if(searchParams.get('parentId')===country.id)citiesRequests++;
    json={items:searchParams.get('kind')==='country'?[country]:[paris,lyon]};
   }else if(path==='/places/'+country.id){
    countryRequests++;
    json=country;
   }
   await route.fulfill({json});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(base);
  const nav=name=>page.getByRole('navigation').getByRole('button',{name,exact:true});
  const fillPhoneFrame=async layer=>{
   if(width<=800)return;
   const viewport=page.locator('.mobile-app');
   await expect.poll(async()=>{
    const frame=await viewport.boundingBox(),bounds=await layer.boundingBox();
    return frame&&bounds&&Object.keys(frame).every(key=>Math.abs(frame[key]-bounds[key])<=1);
   },{message:'The page or overlay fills the desktop phone frame'}).toBe(true);
  };
  const globe=page.locator('.globe-frame');
  await expect(globe).toBeVisible();
  const chunk=page.waitForRequest(/\/assets\/Stories-[^/]+\.js$/);
  await nav('社区').click();
  await chunk;
  await expect(nav('地球')).toHaveAttribute('aria-current','page');
  await expect(globe).toBeVisible();
  await expect(page.locator('.navigation-loading .earth-spinner')).toBeVisible();
  storyModule.resolve();
  await expect(nav('社区')).toHaveAttribute('aria-current','page');
  await expect(page.locator('.navigation-loading')).toHaveCount(0);

  const community=page.locator('.tab-panel:has(> .community-feed)');
  await expect(community.locator('.story-tile')).toHaveCount(24);
  await community.evaluate(el=>{el.scrollTop=620;});
  const scrollPosition=()=>community.evaluate(el=>el.scrollTop);
  const readingPosition=await scrollPosition();
  assert.ok(readingPosition>0);
  await nav('地球').click();
  await expect(globe).toBeVisible();
  await nav('社区').click();
  await expect(community).toBeVisible();
  await expect.poll(scrollPosition).toBe(readingPosition);
  assert.equal(communityRequests,1,'tab return reuses the already loaded feed');

  const author=community.locator('.story-author').nth(12);
  await author.scrollIntoViewIfNeeded();
  const beforeProfile=await scrollPosition();
  const profileChunk=page.waitForRequest(/\/assets\/Profile-[^/]+\.js$/);
  await author.click();
  await profileChunk;
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert','');
  await expect(community).toBeVisible();
  await expect(page.locator('.navigation-loading .earth-spinner')).toBeVisible();
  profileModule.resolve();
  const profile=page.getByRole('dialog',{name:'个人主页',exact:true});
  await expect(profile).toBeVisible();
  await fillPhoneFrame(profile);
  await profile.getByRole('button',{name:'查看全部手记',exact:true}).click();
  const journal=page.getByRole('dialog',{name:`${user.name}的手记`,exact:true});
  await expect(journal).toBeVisible();
  await fillPhoneFrame(journal);
  await journal.getByRole('button',{name:'返回',exact:true}).click();
  await profile.getByRole('link',{name:new RegExp(post.title)}).click();
  const profileStory=page.locator('.profile-story-window');
  await expect(profileStory.getByRole('heading',{name:post.title,exact:true})).toBeVisible();
  await fillPhoneFrame(profileStory);
  await profileStory.getByRole('button',{name:'返回',exact:true}).click();
  await profile.getByRole('button',{name:'加入对话',exact:true}).click();
  const auth=page.getByRole('dialog',{name:'欢迎来到 YoTrip',exact:true});
  await expect(auth).toBeVisible();
  await fillPhoneFrame(page.locator('.app-auth-layer'));
  await auth.getByRole('button',{name:'关闭',exact:true}).click();
  await profile.getByRole('button',{name:'返回'}).click();
  await expect(profile).toBeHidden();
  await expect.poll(scrollPosition).toBe(beforeProfile);

  const chatChunk=page.waitForRequest(/\/assets\/Chat-[^/]+\.js$/);
  await nav('聊天').click();
  await chatChunk;
  await expect(community).toBeVisible();
  await nav('地球').click();
  await expect(globe).toBeVisible();
  await page.waitForTimeout(350);
  await expect(page.locator('.navigation-loading')).toHaveCount(0);
  chatModule.resolve();
  await nav('聊天').click();
  await expect(page.getByRole('heading',{name:'消息',exact:true})).toBeVisible();
  await nav('社区').click();
  const storySearch=community.getByRole('searchbox');
  const previousSearch=page.waitForRequest(request=>new URL(request.url()).searchParams.get('q')==='旧搜索');
  await storySearch.fill('旧搜索');
  await storySearch.press('Enter');
  await previousSearch;
  await nav('地球').click();
  await page.getByRole('button',{name:'搜索国家或城市',exact:true}).click();
  await fillPhoneFrame(page.locator('.explore-search-layer'));
  await openLocatedFixture(page,page.getByRole('dialog',{name:'探索地点'}).locator('.place-result').first(),country);
  const card=await browseCityCard(page,'里昂');
  await card.getByRole('button',{name:'城市手记',exact:true}).click();
  await expect(nav('社区')).toHaveAttribute('aria-current','page');
  await expect(community.getByRole('heading',{name:'社区',exact:true})).toBeVisible();
  const placeFilter=community.getByRole('button',{name:/筛选地点/});
  await expect(placeFilter).toHaveAccessibleName('筛选地点：里昂');
  await expect(storySearch).toHaveValue('');
  await expect(community.locator('.story-tile')).toHaveCount(24);
  await expect.poll(scrollPosition).toBe(0);
  assert.equal(cityStoryRequests,1);
  await placeFilter.click();
  await page.getByRole('dialog',{name:'筛选社区地点'}).getByRole('button',{name:'全部地点',exact:true}).click();
  await expect(placeFilter).toHaveAccessibleName('筛选地点：全部地点');
  await nav('地球').click();
  await expect(card.getByRole('heading',{name:'里昂'})).toBeVisible();
  await card.getByRole('button',{name:'城市手记',exact:true}).click();
  await expect(placeFilter).toHaveAccessibleName('筛选地点：里昂');
  await expect.poll(()=>cityStoryRequests).toBe(2);
  await nav('地球').click();
  await expect(card.getByRole('heading',{name:'里昂'})).toBeVisible();
  assert.equal(citiesRequests,1,'returning from city stories keeps the selected city and its data');
  await page.getByRole('button',{name:'返回国家信息'}).click();
  await expect(page.getByRole('dialog',{name:'法国',exact:true})).toBeVisible();
  assert.equal(countryRequests,1,'country details stay available on return');

  const shared=await context.newPage();
  await shared.route('**/api/v1/posts?*',route=>route.fulfill({json:{items:[],nextCursor:null}}));
  await shared.goto(base+'/?story='+post.id);
  const reader=shared.locator('.story-detail-modal');
  const loading=reader.getByRole('status',{name:'加载中'});
  await expect(loading).toBeVisible();
  const waiting=await reader.boundingBox();
  if(width>800)assert.deepEqual(waiting,await shared.locator('.mobile-app').boundingBox(),'story detail fills the phone frame');
  await expect(loading.locator('.earth-spinner')).toBeVisible();
  const readerElement=await reader.elementHandle();
  detail.resolve();
  await expect(reader.getByRole('heading',{name:post.title})).toBeVisible();
  await expect(loading).toHaveCount(0);
  assert.deepEqual(await reader.boundingBox(),waiting,'shared story loading and detail use the same page frame');
  assert.ok(await readerElement.evaluate(el=>el.isConnected),'the loaded story keeps its original reader');
  const media=reader.locator('.story-photo-track');
  const mediaBefore=await media.boundingBox();
  photo.resolve();
  await expect.poll(()=>media.locator('img').evaluate(el=>el.complete&&el.naturalHeight>0)).toBe(true);
  assert.deepEqual(await media.boundingBox(),mediaBefore,'the cover space stays constant when a portrait loads');
  console.log(`PASS ${engine.name()} ${width}px cold tabs and profile, retained feed and city routes, shared story frame and delayed cover`);
  await context.close();
 }
 const admin={...user,role:'admin'};
 const context=await browser.newContext({viewport:{width:1280,height:844}});
 await context.addInitScript(admin=>{
  localStorage.setItem('ourworld.locale','zh');
  sessionStorage.setItem('ourworld.session',JSON.stringify({user:admin,accessToken:'fixture',refreshToken:'fixture'}));
 },admin);
 await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 const reports=Promise.withResolvers();
 await context.route('**/api/v1/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/admin/reports')){
   await reports.promise;
   return route.fulfill({json:{items:[{id:'report-fixture',name:'待处理的举报'}]}});
  }
  const json=path.endsWith('/me')?admin:path.endsWith('/admin/overview')?{users:1}:
   {items:[{id:'user-fixture',name:'用户列表记录'}]};
  await route.fulfill({json});
 });
 const adminPage=await context.newPage();
 await adminPage.goto(base+'/admin');
 await adminPage.getByRole('button',{name:'用户',exact:true}).click();
 await expect(adminPage.getByText('用户列表记录')).toBeVisible();
 await adminPage.getByRole('button',{name:'举报处理',exact:true}).click();
 await expect(adminPage.getByRole('heading',{name:'举报处理'})).toBeVisible();
 await expect(adminPage.getByRole('status',{name:'加载中'})).toBeVisible();
 await expect(adminPage.getByText('用户列表记录')).toHaveCount(0);
 await expect(adminPage.getByText('这里暂时很安静')).toHaveCount(0);
 reports.resolve();
 await expect(adminPage.getByText('待处理的举报')).toBeVisible();
 console.log(`PASS ${engine.name()} administration switches sections without showing stale rows or a transient empty state`);
 await context.close();
}finally{await browser.close();}
