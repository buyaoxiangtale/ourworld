import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {expect} from '@playwright/test';
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=process.env.YOTRIP_BROWSER==='webkit'?await webkit.launch():await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const user={id:'moderation-fixture',name:'Review',role:'admin',verified:true,cityIds:[],tags:[],bio:''};
const item={id:'test-case',ownerId:'author',kind:'post',category:'fraud',sample:'test',reason:'Review',status:'rejected',priority:1,updatedAt:new Date().toISOString()};
const submission={story:{title:'夜游巴黎',body:'塞纳河边的夜景',images:['/api/v1/media/photo-a','/api/v1/media/photo-b']},cityName:{zh:'巴黎'}};
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'});
 page.setDefaultTimeout(10000);
 const requests=[];
 await page.addInitScript(user=>{
  sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
  localStorage.setItem('ourworld.locale','zh');
 },user);
 await page.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 await page.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.route('**/api/v1/**',route=>{
  const req=route.request(),path=new URL(req.url()).pathname.slice(7);
  if(req.method()==='POST'){
   requests.push([path,req.postDataJSON()]);
   if(path.endsWith('appeal'))item.status='appealed';
   if(path.endsWith('decision'))item.status='approved';
  }
  const json=path.startsWith('/users/')?{user,layout:null,places:[],posts:[],packages:[],reviews:[]}:path==='/health'?{contentSafety:true}:path==='/me'?user:
   path==='/safety'?{items:[item],reports:[]}:path==='/admin/safety'?{items:item.status==='approved'?[]:[{...item,evidence:submission}]}:
   path==='/admin/overview'?{users:1}:{items:[]};
  return route.fulfill({json});
 });
 const button=name=>page.getByRole('button',{name,exact:true});
 await page.goto(base);
 await page.locator('[data-tab="profile"]').click();
 await button('设置').click();
 await button('安全与申诉').click();
 await button('申诉').click();
 await page.getByLabel('申诉理由').fill('请复核');
 await button('提交申诉').click();
 await expect(page.getByText(/手记 · 申诉中/)).toBeVisible();
 await page.setViewportSize({width:1280,height:900});
 await page.goto(base+'/admin');
 await button('内容审核').click();
 await button('审核').click();
 await expect(page.getByText('夜游巴黎',{exact:true})).toBeVisible();
 await expect(page.getByText('塞纳河边的夜景',{exact:true})).toBeVisible();
 await expect(page.getByText('手记 · 巴黎',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/查看待审媒体/})).toHaveCount(2);
 await button('通过').click();
 await page.getByRole('dialog').locator('textarea').fill('复核通过');
 await button('确认并保存').click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 assert.deepEqual(requests.filter(([url])=>url.includes('safety')),[
  ['/safety/test-case/appeal',{reason:'请复核'}],
  ['/admin/safety/test-case/decision',{approve:true,reason:'复核通过',status:'appealed'}],
 ]);
 console.log('Safety history, appeal and independent admin decision UI passed');
}finally{await browser.close();}
