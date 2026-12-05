import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true,locale:'zh-CN'});
 const user={id:'guide-fixture',name:'林予',signature:'跟我一起慢慢看城市。',bio:'长期记录街区的故事。',avatar:'',verified:true,
  providerStatus:'approved',guideVerified:false,role:'user',accountType:'individual',tags:[],cityIds:['city-beijing'],
  languages:['中文','English'],experienceYears:5,priceRange:{min:80,max:120,currency:'CNY',unit:'day'}};
 const city={id:'city-beijing',kind:'city',country:'China',name:{zh:'北京',en:'Beijing'}};
 const post={id:'fixture-post',userId:user.id,author:user,cityId:city.id,title:'北京手记',body:'一段旅程',images:[],likes:0,liked:false,createdAt:'2026-12-02T00:00:00Z'};
 let application=null;
 const uploads=[];
 await page.addInitScript(user=>{
  sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
  sessionStorage.setItem('ourworld.frontend.tab','profile');
  localStorage.setItem('ourworld.locale','zh');
 },user);
 await page.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 await page.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await page.route('**/api/v1/**',route=>{
  const path=new URL(route.request().url()).pathname,method=route.request().method();
  if(path.endsWith('/me')){
   if(method==='PATCH')Object.assign(user,route.request().postDataJSON());
   return route.fulfill({json:user});
  }
  if(path.endsWith('/users/'+user.id))return route.fulfill({json:{user,layout:null,packages:[],posts:[post],places:[city],reviews:[]}});
  if(path.endsWith('/posts'))return route.fulfill({json:{items:[post],nextCursor:null}});
  if(path.endsWith('/uploads')){
   assert.match(route.request().postData(),/name="purpose"\r\n\r\nverification/);
   uploads.push('document-'+uploads.length);
   return route.fulfill({json:{id:uploads.at(-1)}});
  }
  if(path.endsWith('/verification')){
   if(method==='POST'){
    const payload=route.request().postDataJSON();
    assert.equal(payload.kind,'guide');assert.equal(payload.consent,true);
    assert.deepEqual(payload.guideDocuments,{licenseId:'document-0',identityId:'document-1'});
    application={kind:'guide',status:'pending'};
    user.providerStatus='pending';
   }
   return route.fulfill({json:application});
  }
  return route.fulfill({json:{items:[]}});
 });
 await page.goto(process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188');
 const owner=page.locator('.owner-profile-page');
 await expect(owner.getByText(user.signature,{exact:true})).toBeVisible();
 await expect(owner.getByText('认证向导',{exact:true})).toHaveCount(0);
 assert.ok(await owner.locator('.profile-chips-rail').evaluate(el=>getComputedStyle(el).flexWrap==='nowrap'));
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await owner.getByRole('button',{name:'编辑我的基本信息',exact:true}).click();
 const details=page.getByRole('dialog',{name:'让别人认识你',exact:true});
 await details.getByRole('textbox',{name:'个人签名',exact:true}).fill('一条新签名');
 await details.getByRole('button',{name:'保存资料',exact:true}).click();
 await expect(owner.getByText('一条新签名',{exact:true})).toBeVisible();
 await owner.getByRole('button',{name:'编辑我的基本信息',exact:true}).click();
 await details.getByRole('button',{name:'认证向导',exact:true}).click();
 const guide=page.getByRole('dialog',{name:'认证向导',exact:true});
 await guide.getByRole('textbox',{name:'执业地区与资质说明'}).fill('北京执业资料');
 const fakeFile=name=>({name,mimeType:'image/png',buffer:Buffer.from('test fixture')});
 await guide.getByLabel('导游证或当地执业凭证',{exact:true}).setInputFiles(fakeFile('licence.png'));
 await guide.getByLabel('身份证明（审核需要时补充）',{exact:true}).setInputFiles(fakeFile('identity.png'));
 const submit=guide.getByRole('button',{name:'提交人工审核',exact:true});
 await expect(submit).toBeDisabled();
 assert.deepEqual(uploads,[]);
 await guide.getByRole('checkbox').check();
 await submit.click();
 await expect(guide.getByText('资质材料正在人工审核',{exact:true})).toBeVisible();
 await guide.getByRole('button',{name:'关闭',exact:true}).click();
 await details.getByRole('button',{name:'关闭',exact:true}).click();
 await expect(owner.locator('.profile-guide-badge')).toHaveCount(0);
 user.guideVerified=true;user.providerStatus='approved';
 await page.locator('[data-tab="community"]').click();
 await page.locator('.community-feed .story-author').filter({hasText:'林予'}).click();
 const visitor=page.getByRole('dialog',{name:'个人主页',exact:true});
 await expect(visitor.getByText('一条新签名',{exact:true})).toBeVisible();
 await expect(visitor.getByText('认证向导',{exact:true})).toBeVisible();
 await expect(visitor.getByText('identity.png',{exact:true})).toHaveCount(0);
 user.accountType='agency';user.guideVerified=false;
 await page.reload();
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await owner.getByRole('button',{name:'编辑我的基本信息',exact:true}).click();
 await details.getByRole('button',{name:'认证向导',exact:true}).click();
 await expect(guide.getByText(/旅行社请在「身份与服务审核」提交资质/)).toBeVisible();
 await expect(guide.locator('input[type=file]')).toHaveCount(0);
 console.log('PASS compact profile, signature editing, consent, private guide submission, and visitor badge');
}finally{await browser.close();}
