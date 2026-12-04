import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch();
try {
 const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
 const requests = [];
 const held = Promise.withResolvers();
 const items = (prefix,count) => Array.from({length:count},(_,i) => ({
  id:prefix+i,title:prefix+i,body:'',images:[],userId:'author',author:{id:'author',name:'作者'},likes:0,liked:false
 }));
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
 const user={id:'journal-owner',name:'手记作者',avatar:'',bio:'',tags:[],cityIds:[],verified:true,role:'user',accountType:'individual'};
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
  if(pathname.endsWith('/users/'+user.id))return route.fulfill({json:{user,layout:null,posts:published,packages:[],places:[],reviews:[]}});
  if(pathname.endsWith('/posts')){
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
 const detail=owner.getByRole('dialog',{name:stories[0].title,exact:true});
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
 assert.equal(await profilePanel.evaluate(panel=>panel.scrollTop),position,'the profile scroll position survives the separate journal page');
 published=[];
 await openJournal.click();
 await expect(journal.getByText('你还没有发布手记')).toBeVisible();
 await expect(journal.getByRole('button',{name:'写手记',exact:true})).toBeVisible();
 console.log('PASS my published stories, owner filter, pagination, detail, deletion, return and empty state');
} finally {
 await browser.close();
}
