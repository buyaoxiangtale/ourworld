import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true,locale:'zh-CN'});
 const user={id:'guide-fixture',name:'林予',signature:'跟我一起慢慢看城市。',bio:'I keep notes about old streets.',
  bioTranslations:{zh:'长期记录街区的故事。'},avatar:'',verified:true,
  providerStatus:'none',guideVerified:false,role:'user',accountType:'individual',tags:['摄影'],cityIds:['city-beijing'],
  languages:['中文','English'],experienceYears:5,priceRange:{min:80,max:120,currency:'CNY',unit:'day'},quote:'城市导览'};
 const city={id:'city-beijing',kind:'city',country:'China',name:{zh:'北京',en:'Beijing'}};
 const post={id:'fixture-post',userId:user.id,author:user,cityId:city.id,title:'北京手记',body:'一段旅程',images:[],likes:0,liked:false,createdAt:'2026-12-02T00:00:00Z'};
 const experience={id:'published-package',userId:user.id,title:'胡同半日漫步',description:'沿着胡同了解北京街区。',
  cityIds:[city.id],price:'120',currency:'CNY',unit:'half-day',image:'/api/v1/fixture/experience.svg',status:'published'};
 const packages=[experience,{...experience,id:'draft-package',title:'未公开套餐',status:'draft'},
  {...experience,id:'archived-package',title:'已下架套餐',status:'archived'},
  {...experience,id:'other-package',title:'其他账号的套餐',userId:'another-account'}];
 const layout={schemaVersion:1,theme:'nocturne',accent:'#DBB473',blocks:[
  {id:'gallery',type:'gallery',span:2,size:'expanded',content:'散步时拍下的照片',refs:['/api/v1/fixture/footprint.svg']},
 ]};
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
  if(path.includes('/fixture/'))return route.fulfill({contentType:'image/svg+xml',
   body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="teal"/></svg>'});
  if(path.endsWith('/me')){
   if(method==='PATCH')Object.assign(user,route.request().postDataJSON());
   return route.fulfill({json:user});
  }
  if(path.endsWith('/users/'+user.id))return route.fulfill({json:{user,layout,packages,posts:[post],places:[city],reviews:[]}});
  if(path.endsWith('/posts'))return route.fulfill({json:{items:[post],nextCursor:null}});
  if(path.endsWith('/uploads')){
   assert.match(route.request().postData(),/name="purpose"\r\n\r\nverification/);
   uploads.push('document-'+uploads.length);
   return route.fulfill({json:{id:uploads.at(-1)}});
  }
  if(path.endsWith('/verification')){
   if(method==='POST'){
    const payload=route.request().postDataJSON();
    if(payload.kind==='guide'){
     assert.equal(payload.consent,true);
     assert.deepEqual(payload.guideDocuments,{licenseId:'document-0',identityId:'document-1'});
    }else{
     assert.equal(payload.kind,'agency');
     assert.deepEqual(payload.fileIds,['document-2']);
     assert.equal(payload.name,'河岸旅行社');
    }
    application={kind:payload.kind,status:'pending'};
    user.providerStatus='pending';
   }
   return route.fulfill({json:application});
  }
  return route.fulfill({json:{items:[]}});
 });
 await page.goto(process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188');
 const owner=page.locator('.owner-profile-page');
 const visitor=page.getByRole('dialog',{name:'个人主页',exact:true});
 const row=owner.locator('.profile-edit-actions');
 async function expectEditedAccount(label){
  const badge=row.locator(':scope > :first-child');
  await expect(badge).toHaveText(label);
  await expect(owner.getByText(label,{exact:true})).toHaveCount(1);
  const avatar=await owner.locator('.owner-avatar').boundingBox();
  const badgeBox=await badge.boundingBox();
  assert.ok(avatar&&badgeBox&&badgeBox.y>=avatar.y+avatar.height&&Math.abs(badgeBox.x-avatar.x)<2,
   `${label} should be aligned below the avatar`);
 }
 async function openVisitor(accountLabel){
  await page.locator('[data-tab="community"]').click();
  await page.locator('.community-feed .story-author').filter({hasText:'林予'}).click();
  await expect(visitor.locator('.identity-badges')).toHaveText(accountLabel);
 }
 const servicePackages=profile=>profile.getByRole('region',{name:'服务套餐',exact:true});
 async function expectPublicPackages(profile){
  const region=servicePackages(profile);
  await expect(region.getByRole('listitem')).toHaveCount(1);
  await expect(region.getByText('胡同半日漫步',{exact:true})).toBeVisible();
  await expect(region.getByText('CNY 120 / 半日',{exact:true})).toBeVisible();
  await expect(region.getByText('北京',{exact:true})).toBeVisible();
 }
 async function expectProfileChipColors(profile){
  const chips=profile.locator('[data-profile-chip]:not(.is-empty)>span');
  await expect(chips).toHaveCount(4);
  const {colors,ink}=await chips.evaluateAll(labels=>({
   colors:labels.map(label=>getComputedStyle(label).color),
   ink:getComputedStyle(labels[0].closest('.profile-content')).color,
  }));
  assert.ok(colors.every(color=>color===ink),'populated profile labels share the profile text color');
 }
 const profileCopy=pageContent=>pageContent.locator('.profile-content').evaluate(content=>{
  const text=selector=>Array.from(content.querySelectorAll(selector),element=>element.textContent.trim());
  return {
   name:text('.profile-identity-copy h1,.profile-identity-copy h2'),
   identity:text('.profile-signature,.identity-badges'),
   items:text('[data-profile-chip]'),
   sections:text('.owner-section h2'),
   details:text('.life-puzzle-bio p,.photo-wall-slogan,.profile-latest-story-copy,.public-service-package-copy'),
   photos:Array.from(content.querySelectorAll('.owner-avatar img,.photo-wall-image img'),image=>image.getAttribute('src')),
   accent:content.style.getPropertyValue('--profile-accent'),
  };
 });
 await expect(owner.getByText(user.signature,{exact:true})).toBeVisible();
 await expect(owner.getByText('旅行者',{exact:true})).toBeVisible();
 await expect(servicePackages(owner)).toHaveCount(0);
 await expect(owner.getByText('认证向导',{exact:true})).toHaveCount(0);
 assert.ok(await owner.locator('.profile-chips-rail').evaluate(el=>getComputedStyle(el).flexWrap==='nowrap'));
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await owner.getByRole('button',{name:'编辑个性签名',exact:true}).click();
 const signature=page.getByRole('dialog',{name:'个性签名',exact:true});
 await expect(signature.getByRole('textbox',{name:'个性签名',exact:true})).toHaveValue(user.signature);
 await signature.getByRole('textbox',{name:'个性签名',exact:true}).fill('一条新签名');
 await signature.getByRole('button',{name:'保存',exact:true}).click();
 await expect(owner.getByText('一条新签名',{exact:true})).toBeVisible();
 await owner.getByRole('button',{name:'认证向导',exact:true}).click();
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
 await expect(owner.locator('.profile-guide-badge')).toHaveCount(0);
 await openVisitor('旅行者');
 await expect(servicePackages(visitor)).toHaveCount(0);
 await visitor.getByRole('button',{name:'返回',exact:true}).click();
 await expect(visitor).toBeHidden();
 user.accountType='guide';user.guideVerified=true;user.providerStatus='approved';user.avatar='/api/v1/fixture/avatar.svg';
 await page.reload();
 await expect(owner.locator('.owner-avatar img')).toHaveAttribute('src',user.avatar);
 await expectPublicPackages(owner);
 await expect(owner.getByRole('button',{name:'编辑服务套餐',exact:true})).toHaveCount(0);
 await expectProfileChipColors(owner);
 const {sections:ownerSections,...savedPreview}=await profileCopy(owner);
 assert.deepEqual(ownerSections,['关于我','服务套餐','我的足迹','我的爱好','最新手记']);
 assert.equal(savedPreview.identity[0],'一条新签名');
 assert.deepEqual(savedPreview.photos,[user.avatar,'/api/v1/fixture/footprint.svg']);
 await expect(owner.locator('.life-puzzle-bio p')).toHaveText(user.bio);
 await expect(owner.getByRole('button',{name:'翻译成中文'})).toHaveCount(0);
 await openVisitor('专业向导');
 await expectPublicPackages(visitor);
 await expect(visitor.getByRole('button',{name:'编辑服务套餐',exact:true})).toHaveCount(0);
 await expectProfileChipColors(visitor);
 const {sections:visitorSections,...visitorCopy}=await profileCopy(visitor);
 assert.deepEqual(visitorSections,['个人简介','服务套餐','旅行足迹','兴趣爱好','最新手记']);
 assert.deepEqual(visitorCopy,savedPreview,'the saved owner preview matches the visitor profile');
 await servicePackages(visitor).getByText('胡同半日漫步',{exact:true}).click();
 await expect(servicePackages(visitor).getByText(experience.description,{exact:true})).toBeVisible();
 await servicePackages(visitor).locator('summary').press('Enter');
 await expect(servicePackages(visitor).getByText(experience.description,{exact:true})).toBeHidden();
 await expect(visitor.getByText('一条新签名',{exact:true})).toBeVisible();
 await expect(visitor.getByText('专业向导',{exact:true})).toBeVisible();
 await expect(visitor.getByText('identity.png',{exact:true})).toHaveCount(0);
 application.status='approved';
 await page.reload();
 await expect(owner.locator('[data-profile-chip="years"]')).toHaveCount(0);
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await expectEditedAccount('专业向导');
 await expect(servicePackages(owner).getByRole('button',{name:'编辑服务套餐',exact:true})).toBeVisible();
 await expectProfileChipColors(owner);
 await expect(owner.locator('[data-profile-chip="years"]')).toHaveCount(0);
 await row.getByRole('button',{name:'专业向导',exact:true}).click();
 await expect(guide).toBeVisible();
 await guide.getByRole('button',{name:'关闭',exact:true}).click();
 user.accountType='individual';user.guideVerified=false;user.providerStatus='none';application=null;
 await page.reload();
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await expect(owner.getByRole('button',{name:'编辑账号类型',exact:true})).toHaveCount(0);
 await expect(owner.getByText('旅行者',{exact:true})).toBeVisible();
 await expect(owner.locator('[data-profile-chip="years"],[data-profile-chip="price"],[data-profile-chip="quote"]')).toHaveCount(0);
 await expect(owner.getByRole('button',{name:'我的服务套餐',exact:true})).toHaveCount(0);
 await expect(servicePackages(owner)).toHaveCount(0);
 await expect(owner.locator('[data-profile-chip="cities"],[data-profile-chip="languages"]')).toHaveCount(2);
 await page.setViewportSize({width:320,height:780});
 await expectEditedAccount('旅行者');
 assert.equal(await row.evaluate(el=>{
  const [label,...buttons]=[...el.children].map(child=>child.getBoundingClientRect());
  return buttons.every(button=>label.right<button.left&&Math.abs((label.top+label.bottom)-(button.top+button.bottom))<2);
 }),true,'the traveller label and certification buttons stay aligned in one row');
 await page.setViewportSize({width:360,height:780});
 await owner.getByRole('button',{name:'旅行社资质认证',exact:true}).click();
 const agency=page.getByRole('dialog',{name:'旅行社资质认证',exact:true});
 await agency.getByRole('textbox',{name:'旅行社注册名称'}).fill('河岸旅行社');
 await agency.getByRole('textbox',{name:'资质与经营范围说明'}).fill('步行旅行服务');
 await agency.getByLabel('上传旅行社资质',{exact:true}).setInputFiles(fakeFile('agency.png'));
 await agency.getByRole('button',{name:'提交人工审核',exact:true}).click();
 await expect(agency.getByText('资质材料正在人工审核',{exact:true})).toBeVisible();
 assert.equal(user.accountType,'individual');
 await agency.getByRole('button',{name:'关闭',exact:true}).click();
 await expect(owner.getByText('认证旅行社',{exact:true})).toHaveCount(0);
 user.accountType='agency';user.providerStatus='approved';application.status='approved';
 await page.reload();
 await expect(owner.getByText('认证旅行社',{exact:true})).toBeVisible();
 await expect(owner.getByRole('button',{name:'我的服务套餐',exact:true})).toBeVisible();
 await expectPublicPackages(owner);
 await openVisitor('认证旅行社');
 await expectPublicPackages(visitor);
 await visitor.getByRole('button',{name:'返回',exact:true}).click();
 await expect(visitor).toBeHidden();
 await page.locator('[data-tab="profile"]').click();
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await expectEditedAccount('认证旅行社');
 await expect(servicePackages(owner).getByRole('button',{name:'编辑服务套餐',exact:true})).toBeVisible();
 await expect(owner.locator('[data-profile-chip="price"],[data-profile-chip="quote"]')).toHaveCount(2);
 await expect(owner.locator('[data-profile-chip="years"]')).toHaveCount(0);
 user.accountType='demo';
 await page.reload();
 await expect(owner.getByText('演示账号',{exact:true})).toBeVisible();
 await owner.getByRole('button',{name:'编辑主页',exact:true}).click();
 await expectEditedAccount('演示账号');
 await expect(servicePackages(owner)).toHaveCount(0);
 await expect(owner.getByRole('button',{name:/认证向导|旅行社资质认证/})).toHaveCount(0);
 await openVisitor('演示账号');
 await expect(servicePackages(visitor)).toHaveCount(0);
 console.log('PASS four profile account labels, guide and agency applications, and approval');
}finally{await browser.close();}
