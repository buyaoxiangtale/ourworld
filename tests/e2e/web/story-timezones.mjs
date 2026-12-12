import {chromium,expect} from '@playwright/test';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const author={id:'timezone-author',name:'林溪',avatar:''};
const scenarios=[
 {id:'just-now',title:'清晨手记',now:'2026-12-04T16:30:00Z',
  postedAt:'2026-12-04T16:29:00Z',commentedAt:'2026-12-04T16:29:00.001Z'},
 {id:'midnight',title:'河岸日记',now:'2026-12-04T16:30:00Z',
  postedAt:'2026-12-04T11:30:00Z',commentedAt:'2026-12-04T15:50:00Z'},
 {id:'full-day',title:'海边日记',now:'2026-12-04T16:30:00Z',
  postedAt:'2026-12-03T16:30:00Z',commentedAt:'2026-12-03T16:31:00Z'},
 {id:'older',title:'山间日记',now:'2026-12-12T18:00:00Z',
  postedAt:'2026-12-04T16:30:00Z',commentedAt:'2026-12-04T17:00:00Z'},
 // In Los Angeles, the interval spans a short day when clocks move forward.
 {id:'daylight-saving',title:'周末日记',now:'2026-03-09T07:05:00Z',
  postedAt:'2026-03-08T07:45:00Z',commentedAt:'2026-03-08T08:10:00Z'},
];
const localDates=[
 {timezoneId:'Asia/Shanghai',olderDate:'2026年12月5日'},
 {timezoneId:'America/Los_Angeles',olderDate:'2026年12月4日'},
];
const posts=scenarios.map(({id,title,postedAt})=>({
 id,title,body:'沿着河岸走。',cityId:'city-test',userId:author.id,author,
 images:[],createdAt:postedAt,editedAt:null,likes:0,liked:false,translations:{},
}));

async function checkTimezone({timezoneId,olderDate}){
 const chinese=[['1分钟前','刚刚'],['5小时前','40分钟前'],['1天前','23小时前'],[olderDate,olderDate],['23小时前','22小时前']];
 const context=await browser.newContext({locale:'zh-CN',viewport:{width:390,height:844},timezoneId,reducedMotion:'reduce'});
 try{
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
  await context.route('**/api/v1/**',route=>{
   const path=new URL(route.request().url()).pathname;
   if(path.startsWith('/api/v1/users/'))return route.fulfill({status:404,json:{message:'No demo profile fixture'}});
   const scenario=scenarios.find(({id})=>path===`/api/v1/posts/${id}/comments`);
   if(scenario)return route.fulfill({json:{items:[
    {id:`comment-${scenario.id}`,body:'下次一起走。',author,createdAt:scenario.commentedAt,likes:0,liked:false},
   ],nextCursor:null,total:1}});
   const post=posts.find(({id})=>path===`/api/v1/posts/${id}`);
   return route.fulfill({json:post??{items:path==='/api/v1/posts'?posts:[],nextCursor:null}});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(10_000);
  const reader=title=>page.getByRole('dialog',{name:title,exact:true});
  const verify=async(scenario,[posted,commented])=>{
   const story=reader(scenario.title);
   const timestamp=story.locator('.story-detail-byline time');
   await expect(timestamp).toHaveAttribute('datetime',scenario.postedAt);
   await expect(timestamp).toHaveText(posted);
   await expect(story.locator('.story-comment-content small')).toHaveText(commented);
   await expect.poll(()=>page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(timezoneId);
  };
  for(const [index,scenario] of scenarios.entries()){
   await page.clock.setFixedTime(new Date(scenario.now));
   const url=new URL(base);
   url.searchParams.set('story',scenario.id);
   await page.goto(url.href);
   await expect(page.locator('html')).toHaveAttribute('lang','zh-CN');
   await verify(scenario,chinese[index]);
  }
  await reader(scenarios.at(-1).title).getByRole('button',{name:'返回',exact:true}).click();
  await page.getByRole('navigation').getByRole('button',{name:'我的',exact:true}).click();
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await page.getByRole('group',{name:'界面语言'}).getByRole('button',{name:'English',exact:true}).click();
  await page.getByRole('dialog',{name:'Settings',exact:true}).getByRole('button',{name:'Close',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await page.clock.setFixedTime(new Date(scenarios[0].now));
  await page.getByRole('navigation').getByRole('button',{name:'Community',exact:true}).click();
  await page.getByRole('button',{name:scenarios[0].title,exact:true}).click();
  await verify(scenarios[0],['1 minute ago','Just now']);
  await reader(scenarios[0].title).getByRole('button',{name:'Back',exact:true}).click();
  await page.getByRole('button',{name:scenarios[1].title,exact:true}).click();
  await verify(scenarios[1],['5 hours ago','40 minutes ago']);
  console.log(`PASS ${timezoneId}: story and comment timestamps, minute and day boundaries, older dates, daylight saving, and locale switching`);
 }finally{await context.close();}
}

try{
 const outcomes=await Promise.allSettled(localDates.map(checkTimezone));
 for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason;
}finally{await browser.close();}
