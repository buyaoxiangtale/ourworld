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
} finally {
 await browser.close();
}
