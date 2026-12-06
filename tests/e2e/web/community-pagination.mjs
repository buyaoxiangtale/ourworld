import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch();
try {
 const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
 const requests = [];
 const held = Promise.withResolvers();
 const firstPhoto = Promise.withResolvers();
 const photoRequests = [];
 const photo = (kind,index)=>`/fixture/story-previews/${kind}-${index}.svg`;
 const images = [1,2,3,4].map(index=>photo('original',index));
 const imagePreviews={cover:photo('cover',1),details:images.map((_,index)=>photo('detail',index+1))};
 const items = (prefix,count) => Array.from({length:count},(_,i) => ({
  id:prefix+i,title:prefix+i,body:'',images:[],userId:'author',author:{id:'author',name:'作者'},likes:0,liked:false,
  ...(prefix==='手记'&&i===0?{images,imagePreviews}:{})
 }));
 await page.route('**/fixture/story-previews/*.svg',async route=>{
  const path=new URL(route.request().url()).pathname;
  photoRequests.push(path);
  if(path===photo('detail',1))await firstPhoto.promise;
  return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="280"><rect width="480" height="280" fill="navy"/></svg>'});
 });
 await page.route('**/api/v1/posts/'+encodeURIComponent('手记0'),route=>route.fulfill({json:items('手记',1)[0]}));
 await page.route('**/api/v1/posts?*',async route => {
  const params = new URL(route.request().url()).searchParams;
  const cursor = params.get('cursor'), query = params.get('q');
  if (!cursor) return route.fulfill({json:{items:items(query||'手记',24),nextCursor:'second'}});
  requests.push([query,cursor]);
  if (!query && cursor==='second') await held.promise;
  if (query && requests.filter(([q])=>q===query).length===1) return route.fulfill({status:503,json:{}});
  return route.fulfill({json:{items:items((query||'手记')+cursor,8),nextCursor:cursor==='second'&&!query?'last':null}});
 });
 await page.goto(process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188');
 await page.locator('[data-tab="community"]').click();
 const feed = page.locator('.tab-panel:has(> .community-feed)');
 const cards = feed.locator('.story-tile');
 const scroll = y => feed.evaluate((el,top)=>{el.scrollTop=top??el.scrollHeight;},y);
 await expect(cards).toHaveCount(24);
 await expect(cards.first().locator('.story-card-cover img')).toHaveAttribute('src',imagePreviews.cover);
 await expect(cards.first().locator('.story-card-cover img')).toHaveAttribute('fetchpriority','high');
 await cards.first().getByRole('button',{name:'手记0',exact:true}).click();
 const album=page.getByRole('dialog',{name:'手记0',exact:true});
 await expect(album.locator('.story-photo-slide')).toHaveCount(images.length);
 await expect(album.locator('.story-photo-slide img')).toHaveCount(1);
 await expect.poll(()=>photoRequests).toContain(photo('detail',1));
 assert.deepEqual(photoRequests.filter(path=>path.includes('/detail-')),[photo('detail',1)]);
 firstPhoto.resolve();
 await expect.poll(()=>photoRequests).toContain(photo('detail',2));
 assert(!photoRequests.some(path=>path.includes('/original-')||path===photo('detail',3)));
 await album.locator('.story-photo-track').focus();
 await page.keyboard.press('ArrowRight');
 await expect(album.locator('.story-photo-count')).toHaveText('2 / 4');
 await expect.poll(()=>photoRequests).toContain(photo('detail',3));
 assert(!photoRequests.includes(photo('detail',4)));
 await album.getByRole('button',{name:'返回',exact:true}).click();
 await expect(album).toBeHidden();
 await expect(feed.getByRole('button',{name:'加载更多'})).toHaveCount(0);
 assert.deepEqual(requests,[]);
 await scroll(null);
 await expect.poll(()=>requests.length).toBe(1);
 await scroll(0);
 await scroll(null);
 held.resolve();
 await expect(cards).toHaveCount(32);
 await scroll(null);
 await expect(cards).toHaveCount(40);
 assert.deepEqual(requests,[[null,'second'],[null,'last']]);
 await expect(feed.locator('.story-feed-end')).toHaveCount(0);

 const search = feed.getByRole('searchbox');
 await search.fill('上海');
 await search.press('Enter');
 await expect(cards).toHaveCount(24);
 await scroll(null);
 const retry = feed.getByRole('button',{name:'重试'});
 await expect(retry).toBeVisible();
 await expect(cards).toHaveCount(24);
 await retry.click();
 await expect(cards).toHaveCount(32);
 await expect(feed.locator('.story-feed-end')).toHaveCount(0);
 assert.deepEqual(requests.slice(2),[['上海','second'],['上海','second']]);
 console.log('PASS community auto-pagination, final page and filtered retry');

 const owner=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const user={id:'journal-owner',name:'手记作者',avatar:'',bio:'喜欢旅行',tags:['摄影'],cityIds:[],verified:true,role:'user',accountType:'individual',rating:4.8};
 const city={id:'city-beijing',kind:'city',country:'China',name:{zh:'北京',en:'Beijing'}};
 const stories=['我的新手记','我的旧手记'].map((title,i)=>({
  id:'my-story-'+i,userId:user.id,author:user,cityId:'city-beijing',title,body:'旅途中写下的内容。',
  images:[],likes:0,liked:false,createdAt:'2026-12-03T10:00:00Z',editedAt:null
 }));
 let published=[...stories];
 const cursors=[];
 await owner.addInitScript(user=>{
  sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
  sessionStorage.setItem('ourworld.frontend.tab','profile');
 },user);
 await owner.routeWebSocket('**/api/v1/ws**',ws=>ws.close());
 await owner.route('**/api/v1/**',route=>{
  const {pathname,searchParams}=new URL(route.request().url());
  if(pathname.endsWith('/me'))return route.fulfill({json:user});
  if(pathname.endsWith('/users/'+user.id))return route.fulfill({json:{user,layout:null,posts:published,packages:[],places:[],reviews:[],
   storyStats:{storyCount:published.length,cityCount:published.length?1:0}}});
  if(pathname.endsWith('/places/'+city.id))return route.fulfill({json:city});
  if(pathname.endsWith('/places'))return route.fulfill({json:{items:searchParams.get('kind')==='city'?[city]:[]}});
  if(pathname.endsWith('/posts')){
   if(route.request().method()==='POST'){
    const {title,body,cityId,images}=route.request().postDataJSON();
    assert.equal(cityId,city.id);
    const post={...stories[0],id:'first-story',title,body,cityId,images};
    published.unshift(post);
    return route.fulfill({json:post});
   }
   assert.equal(searchParams.get('userId'),user.id,'the personal journal requests only the signed-in author');
   const cursor=searchParams.get('cursor');cursors.push(cursor);
   return route.fulfill({json:cursor?{items:published.slice(1),nextCursor:null}:
    {items:published.slice(0,1),nextCursor:published.length>1?published[0].id:null}});
  }
  if(pathname.endsWith('/posts/'+stories[0].id)){
   if(route.request().method()==='DELETE'){
    published=published.filter(post=>post.id!==stories[0].id);
    return route.fulfill({json:{}});
   }
   return route.fulfill({json:stories[0]});
  }
  return route.fulfill({json:{items:[],nextCursor:null}});
 });
 await owner.goto(process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188');
 const stats=owner.locator('.profile-journey-stats');
 await expect(stats.locator('dd')).toHaveText(['1','2','4.8']);
 assert.ok(await stats.evaluate(el=>el.nextElementSibling?.matches('.owner-about')));
 const latest=owner.getByRole('region',{name:'最新手记',exact:true});
 assert.equal(await latest.evaluate(el=>el.previousElementSibling?.querySelector('h2')?.textContent),'我的爱好');
 const latestCard=latest.getByRole('button');
 await expect(latestCard).toContainText('北京');
 await expect(latestCard).toContainText(stories[0].title);
 const detail=owner.getByRole('dialog',{name:stories[0].title,exact:true});
 await latestCard.click();
 await expect(detail.getByRole('button',{name:'编辑手记',exact:true})).toBeVisible();
 await detail.getByRole('button',{name:'返回',exact:true}).click();
 await expect(latestCard).toBeFocused();
 cursors.length=0;
 const openJournal=owner.getByRole('button',{name:'我发布的手记',exact:true});
 await openJournal.scrollIntoViewIfNeeded();
 const profilePanel=owner.locator('.tab-panel:has(>.owner-profile-page)');
 const position=await profilePanel.evaluate(panel=>panel.scrollTop);
 const journal=owner.getByRole('dialog',{name:'我发布的手记',exact:true});
 await openJournal.click();
 await expect(journal.getByRole('button',{name:stories[0].title,exact:true})).toBeVisible();
 await journal.getByRole('button',{name:'加载更多',exact:true}).click();
 await expect(journal.getByRole('button',{name:stories[1].title,exact:true})).toBeVisible();
 assert.equal(cursors[0],null);
 assert.deepEqual(cursors.filter(Boolean),[stories[0].id]);
 await journal.getByRole('button',{name:stories[0].title,exact:true}).click();
 await expect(detail.getByRole('button',{name:'编辑手记',exact:true})).toBeVisible();
 await detail.getByRole('button',{name:'返回',exact:true}).click();
 await expect(journal.getByRole('button',{name:stories[1].title,exact:true})).toBeVisible();
 await journal.getByRole('button',{name:stories[0].title,exact:true}).click();
 await detail.getByRole('button',{name:'删除手记',exact:true}).click();
 await owner.getByRole('dialog',{name:'删除手记？',exact:true}).getByRole('button',{name:'确认删除',exact:true}).click();
 await expect(journal.getByRole('button',{name:stories[0].title,exact:true})).toHaveCount(0);
 await expect(journal.getByRole('button',{name:stories[1].title,exact:true})).toBeVisible();
 await journal.getByRole('button',{name:'返回',exact:true}).click();
 await expect(journal).toBeHidden();
 await expect(openJournal).toBeFocused();
 await expect(stats.locator('dd')).toHaveText(['1','1','4.8']);
 await expect(latestCard).toContainText(stories[1].title);
 assert.equal(await profilePanel.evaluate(panel=>panel.scrollTop),position,'the profile scroll position survives the separate journal page');
 published=[];
 await openJournal.click();
 await expect(journal.getByText('你还没有发布手记')).toBeVisible();
 await expect(journal.getByRole('button',{name:'写手记',exact:true})).toBeVisible();
 await journal.getByRole('button',{name:'返回',exact:true}).click();
 await expect(latest).toHaveCount(0);
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await expect(latest).toContainText('还没有发布手记');
 await owner.getByRole('button',{name:'完成编辑主页',exact:true}).click();
 await expect(latest).toHaveCount(0);
 await expect(stats.locator('dd')).toHaveText(['0','0','4.8']);
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 const publish=latest.getByRole('button',{name:'去发布',exact:true});
 const composer=owner.getByRole('dialog',{name:'写手记',exact:true});
 await publish.click();
 await expect(composer).toBeVisible();
 await expect(journal).toBeHidden();
 await composer.getByRole('button',{name:'关闭',exact:true}).click();
 await expect(publish).toBeFocused();
 await publish.click();
 await composer.getByRole('textbox',{name:'标题',exact:true}).fill('第一篇手记');
 await composer.getByRole('textbox',{name:'正文',exact:true}).fill('在北京散步的见闻。');
 await composer.getByRole('button',{name:/选择城市/}).click();
 const picker=owner.getByRole('dialog',{name:'选择城市',exact:true});
 await picker.getByRole('button',{name:/北京/}).click();
 await picker.getByRole('button',{name:'确认选择',exact:true}).click();
 await expect(picker).toBeHidden();
 await composer.getByRole('button',{name:'发布手记',exact:true}).click();
 await expect(composer).toBeHidden();
 await expect(openJournal).toBeFocused();
 await expect(latest.getByRole('button',{name:/第一篇手记/})).toBeVisible();
 await expect(publish).toHaveCount(0);
 await expect(stats.locator('dd')).toHaveText(['1','1','4.8']);
 console.log('PASS personal profile totals and latest story, journal pagination, deletion, and first-story publishing');
} finally {
 await browser.close();
}
