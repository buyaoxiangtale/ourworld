import assert from 'node:assert/strict';
import {chromium,webkit,expect} from '@playwright/test';

const browser=await (process.env.YOTRIP_BROWSER==='webkit'?webkit:chromium).launch();
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const user={id:'birth-fixture',name:'旅人',role:'user',accountType:'individual',verified:true,age:null,computedAge:null,birthDateRequired:true,tags:[],cityIds:[],bio:''};
const writes=[];
async function checkDateLayout(field){
 const layout=await field.evaluate(input=>{
  const body=input.closest('.modal-body');
  const style=getComputedStyle(body);
  const date=input.getBoundingClientRect();
  const submit=body.querySelector('button[type=submit]').getBoundingClientRect();
  return {overflowX:style.overflowX,overflowY:style.overflowY,extra:body.scrollWidth-body.clientWidth,
   left:date.left-submit.left,right:date.right-submit.right,font:parseFloat(getComputedStyle(input).fontSize)};
 });
 assert.equal(layout.overflowX,'hidden');
 assert.equal(layout.overflowY,'auto');
 assert.equal(layout.extra,0,'age confirmation must not scroll horizontally');
 assert.ok(Math.abs(layout.left)<1&&Math.abs(layout.right)<1,'date field aligns with the submit button');
 assert.ok(layout.font>=16,'date entry avoids automatic zoom on mobile');
}
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'});
 page.setDefaultTimeout(8000);
 const snapshot=async name=>{
  if(process.env.YOTRIP_AGE_PREVIEW)await page.screenshot({path:process.env.YOTRIP_AGE_PREVIEW+'/'+name+'.png',animations:'disabled'});
 };
 await page.addInitScript(()=>{
  localStorage.setItem('ourworld.locale','zh');
  sessionStorage.setItem('ourworld.session',JSON.stringify({user:{id:'birth-fixture',name:'旅人',verified:true},accessToken:'fixture',refreshToken:'fixture'}));
 });
 await page.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 await page.route('**/frontend-version.json',route=>route.abort());
 await page.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.route('**/api/v1/**',route=>{
  const req=route.request(),path=new URL(req.url()).pathname.slice(7);
  if(req.method()!=='GET'){
   writes.push([path,req.postDataJSON()]);
   if(path==='/me/birth-date')Object.assign(user,{birthDateRequired:false,computedAge:28});
   if(path==='/me')user.age=req.postDataJSON().showAge?user.computedAge:null;
  }
  const json=path.startsWith('/users/')?{user,layout:null,places:[],posts:[],packages:[],reviews:[]}:
   path==='/health'?{birthDateRequired:true}:path.startsWith('/me')?user:{items:[]};
  return route.fulfill({json});
 });
 await page.goto(base);
 const button=name=>page.getByRole('button',{name,exact:true});
 const field=page.locator('input[type=date]');
 await expect(field).toBeVisible();
 await checkDateLayout(field);
 await page.setViewportSize({width:320,height:460});
 await checkDateLayout(field);
 await expect(button('确认并继续')).toBeDisabled();
 await field.fill('2020-01-02');
 await expect(button('确认并继续')).toBeDisabled();
 await expect(page.getByText(/须年满 18/)).toBeVisible();
 await checkDateLayout(field);
 await page.setViewportSize({width:390,height:844});
 await field.blur();
 await snapshot('blocked');
 await field.fill('1998-02-14');
 await expect(button('确认并继续')).toBeEnabled();
 await field.blur();
 await snapshot('confirm');
 await button('确认并继续').click();
 await page.locator('[data-tab="profile"]').click();
 await button('编辑主页').click();
 await button('编辑 年龄').click();
 await expect(page.getByRole('spinbutton')).toHaveCount(0);
 await expect(button('公开年龄')).toBeVisible();
 await snapshot('visibility');
 await button('公开年龄').click();
 await expect(page.locator('[data-profile-chip=age]')).toContainText('28');
 await button('编辑 年龄').click();
 await button('隐藏年龄').click();
 await expect(page.locator('[data-profile-chip=age]')).not.toContainText('28');
 assert.deepEqual(writes.filter(([path])=>path.startsWith('/me')),[
  ['/me/birth-date',{birthDate:'1998-02-14'}],['/me',{showAge:true}],['/me',{showAge:false}],
 ]);
 assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('1998-02-14')),false);
 const guest=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'});
 guest.setDefaultTimeout(8000);
 await guest.addInitScript(()=>localStorage.setItem('ourworld.locale','zh'));
 await guest.route('**/globe/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await guest.route('**/api/v1/**',r=>r.fulfill({json:r.request().url().endsWith('/health')?{birthDateRequired:true}:{items:[]}}));
 await guest.route('**/api/v1/users/**',r=>r.fulfill({status:404,json:{code:'NOT_FOUND'}}));
 await guest.route('**/frontend-version.json',r=>r.abort());
 await guest.goto(base);
 await guest.locator('[data-tab="profile"]').click();
 await guest.getByRole('button',{name:'开始我的主页',exact:true}).click();
 await guest.getByRole('button',{name:'还没有账号？注册'}).click();
 const date=guest.locator('input[type=date]');
 await checkDateLayout(date);
 await date.fill('1998-02-14');
 await date.blur();
 await expect(guest.locator('input[type=email]')).toHaveCount(0);
 if(process.env.YOTRIP_AGE_PREVIEW)await guest.screenshot({path:process.env.YOTRIP_AGE_PREVIEW+'/register.png',animations:'disabled'});
 await guest.getByRole('button',{name:'确认并继续'}).click();
 await expect(guest.locator('input[type=email]')).toBeVisible();
 await guest.getByRole('button',{name:'修改出生日期'}).click();
 await expect(date).toHaveValue('1998-02-14');
 console.log('Birth date gate and opt-in visitor visibility passed');
}finally{await browser.close();}
