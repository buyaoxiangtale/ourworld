import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import {chromium,webkit} from 'playwright';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const engine=process.env.YOTRIP_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch(engine===chromium?{args:['--no-proxy-server','--disable-gpu']}:{});
const country={id:'country-france',kind:'country',country:'France',name:{zh:'法国',en:'France'},description:{zh:'法国介绍',en:'About France'},lat:46,lng:2,image:''};
const city={...country,id:'city-paris',kind:'city',parentId:country.id,name:{zh:'巴黎',en:'Paris'},description:{zh:'巴黎介绍',en:'About Paris'}};
try{
 for(const [locale,lang,explore,profile,settings] of [
  ['zh-TW','zh-TW','地球','我的','設定'],['zh-HK','zh-TW','地球','我的','設定'],
  ['zh-CN','zh-CN','地球','我的','设置'],['en-US','en','Explore','Profile','Settings'],
  ['es-MX','es','Explorar','Perfil','Ajustes'],['fr-CA','fr','Explorer','Profil','Paramètres'],
  ['de-AT','de','Entdecken','Profil','Einstellungen'],['ja-JP','en','Explore','Profile','Settings'],
 ]){
  const first=await browser.newPage({locale,viewport:{width:320,height:740},reducedMotion:'reduce'});
  await first.route('**/globe/index.html*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
  await first.route('**/api/v1/**',route=>route.fulfill(
   new URL(route.request().url()).pathname.includes('/users/')?{status:404,json:{message:'No demo fixture'}}:{json:{items:[]}},
  ));
  await first.goto(base);
  const nav=first.getByRole('navigation');
  await expect(nav.getByRole('button',{name:explore,exact:true})).toBeVisible();
  await expect(first.locator('html')).toHaveAttribute('lang',lang);
  assert.equal(await first.evaluate(()=>localStorage.getItem('ourworld.locale')),null);
  await nav.getByRole('button',{name:profile,exact:true}).click();
  await first.getByRole('button',{name:settings,exact:true}).click();
  const dialog=first.getByRole('dialog',{name:settings,exact:true});
  const options=dialog.getByRole('group').getByRole('button');
  await expect(options).toHaveText(['简体中文','English','繁體中文','Español','Français','Deutsch']);
  await expect(dialog.locator('[aria-pressed=true]')).toHaveAttribute('lang',lang);
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  if(locale==='fr-CA'){
   await first.getByRole('button',{name:'简体中文',exact:true}).click();
   await expect(first.locator('html')).toHaveAttribute('lang','zh-CN');
   await first.reload();
   await expect(nav.getByRole('button',{name:'我的',exact:true})).toBeVisible();
   await expect(first.locator('html')).toHaveAttribute('lang','zh-CN');
  }
  await first.close();
 }
 console.log('PASS six browser languages, fallback, manual override and narrow settings');
 const context=await browser.newContext({locale:'zh-CN',viewport:{width:390,height:844},reducedMotion:'reduce'});
 const page=await context.newPage();
 await page.route('**/globe/index.html*',route=>route.fulfill({contentType:'text/html',body:
  `<script>parent.postMessage({bridgeVersion:1,event:'rendererReady',data:{}},location.origin);</script>`}));
 await page.route('**/api/v1/places?*',route=>{
  const params=new URL(route.request().url()).searchParams;
  if(params.get('q')==='failure')return route.fulfill({status:503,json:{message:'Upstream service unavailable'}});
  return route.fulfill({json:{items:params.get('kind')==='country'?[country]:[city]}});
 });
 await page.route('**/api/v1/places/city-paris',route=>route.fulfill({json:city}));
 await page.goto(base);
 for(const copy of [
  {locale:'zh',lang:'zh-CN',title:'YoTrip · 与世界相遇',mediaCredits:'素材与署名',credits:'地球影像来源',photoCredits:'摄影素材与来源',profile:'我的',settings:'设置',close:'关闭',explore:'地球',search:'搜索国家或城市',city:'巴黎',countryLine:'法国 · 城市',details:'法国',backToGlobe:'返回地球',error:'操作未能完成，请稍后重试。',start:'开始我的主页',auth:'欢迎来到 YoTrip',reset:'忘记密码',password:'新密码',code:'邮箱验证码'},
  {locale:'en',lang:'en',title:'YoTrip · Meet the world',mediaCredits:'Media credits',credits:'Earth imagery credits',photoCredits:'Photography credits',profile:'Profile',settings:'Settings',close:'Close',explore:'Explore',search:'Search countries or cities',city:'Paris',countryLine:'France · City',details:'France',backToGlobe:'Back to globe',error:'Something went wrong. Please try again later.',start:'Start my profile',auth:'Welcome to YoTrip',reset:'Forgot password',password:'New password',code:'Email verification code'},
 ]){
  const nav=page.getByRole('navigation');
  if(copy.locale==='en'){
   await nav.getByRole('button',{name:'我的',exact:true}).click();
   await page.getByRole('button',{name:'设置',exact:true}).click();
   const options=page.getByRole('group',{name:/^(界面语言|Interface language)$/});
   const chinese=options.getByRole('button',{name:'简体中文',pressed:true});
   const english=options.getByRole('button',{name:'English'});
   await chinese.focus();
   await page.keyboard.press('Tab');
   assert.equal(await english.evaluate(el=>el===document.activeElement),true);
   await page.keyboard.press('Space');
   const focus=await english.evaluate(button=>{
    const style=getComputedStyle(button);
    return {border:style.borderTopWidth,outline:style.outlineStyle,shadow:style.boxShadow};
   });
   assert.deepEqual(focus,{border:'0px',outline:'solid',shadow:'none'});
   assert.equal(await english.getAttribute('aria-pressed'),'true');
   await page.getByRole('dialog',{name:copy.settings}).getByRole('button',{name:copy.close,exact:true}).click();
   await page.reload();
   await nav.getByRole('button',{name:copy.profile,exact:true}).click();
   await page.getByRole('button',{name:copy.settings,exact:true}).click();
   await page.getByRole('group',{name:'Interface language'}).getByRole('button',{name:'English',pressed:true}).waitFor();
   await page.getByRole('dialog',{name:copy.settings}).getByRole('button',{name:copy.close,exact:true}).click();
  }
  await nav.getByRole('button',{name:copy.profile,exact:true}).click();
  await page.getByRole('heading',{name:copy.profile,exact:true}).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'),copy.lang);
  assert.equal(await page.title(),copy.title);
  assert.equal(await page.getByText(copy.mediaCredits,{exact:true}).count(),0);
  await page.getByRole('button',{name:copy.settings,exact:true}).click();
  const settings=page.getByRole('dialog',{name:copy.settings,exact:true});
  const creditsEntry=settings.getByRole('button',{name:copy.mediaCredits,exact:true});
  await settings.getByRole('button',{name:'Deutsch',exact:true}).focus();
  await page.keyboard.press('Tab');
  await expect(creditsEntry).toBeFocused();
  await page.keyboard.press('Space');
  const creditsList=page.getByRole('dialog',{name:copy.mediaCredits,exact:true});
  await expect(creditsList).toBeVisible();
  await expect(settings).toHaveCount(0);
  for(const name of [copy.credits,copy.photoCredits]){
   const link=creditsList.getByRole('link',{name,exact:true});
   await link.click();
   const credits=page.getByRole('dialog',{name,exact:true});
   const scroller=credits.locator('.modal-body');
   const article=credits.locator('.credits-document');
   await article.getByRole('heading',{level:1,name,exact:true}).waitFor();
   assert.equal(await article.getAttribute('lang'),copy.lang);
   assert.equal(context.pages().length,1);
   await scroller.hover();
   await page.mouse.wheel(0,400);
   await expect.poll(()=>scroller.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
   await scroller.evaluate(el=>{el.scrollTop=0;});
   const jumps=article.getByRole('navigation').getByRole('link');
   await expect(jumps).toHaveCount(3);
   const lastSection=jumps.last();
   const anchor=await lastSection.getAttribute('href');
   await lastSection.click();
   await expect(article.locator(anchor).getByRole('heading',{level:2})).toBeInViewport();
   await expect(article.locator(anchor)).toBeFocused();
   assert.equal(new URL(page.url()).hash,'');
   assert.equal(context.pages().length,1);
   assert(await scroller.evaluate(el=>el.scrollWidth<=el.clientWidth));
   await article.locator('a[target="_blank"]').first().waitFor();
   await scroller.hover();
   await page.mouse.wheel(0,await scroller.evaluate(el=>el.scrollHeight));
   await expect.poll(()=>scroller.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
   await expect(credits.getByRole('button',{name:copy.locale==='zh'?'返回':'Back',exact:true})).toBeInViewport();
   await credits.getByRole('button',{name:copy.locale==='zh'?'返回':'Back',exact:true}).click();
   await expect(credits).toHaveCount(0);
   await expect(creditsList).toBeVisible();
   await expect(link).toBeFocused();
  }
  await creditsList.getByRole('button',{name:copy.locale==='zh'?'返回':'Back',exact:true}).click();
  await expect(creditsList).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(creditsEntry).toBeFocused();
  await settings.getByRole('button',{name:copy.close,exact:true}).click();
  await nav.getByRole('button',{name:copy.explore,exact:true}).click();
  for(const name of [copy.credits,copy.photoCredits]){
   assert.equal(await page.locator('.explore-page').getByRole('link',{name,exact:true}).count(),0);
  }
  await page.getByRole('button',{name:copy.search,exact:true}).click();
  const search=page.getByRole('searchbox');
  await search.fill('failure');
  await page.getByRole('alert').getByText(copy.error,{exact:true}).waitFor();
  await search.fill('Paris');
  const result=page.locator('.place-result').filter({hasText:copy.countryLine});
  await result.getByText(copy.city,{exact:true}).waitFor();
  await page.getByRole('dialog').getByRole('button',{name:copy.close,exact:true}).click();
  await page.getByRole('searchbox').waitFor({state:'hidden'});
  await page.frameLocator('.globe-frame').locator('body').evaluate((_,place)=>{
   parent.postMessage({bridgeVersion:1,event:'placeSelected',data:{place}},location.origin);
  },city);
  const details=page.getByRole('dialog',{name:copy.city,exact:true});
  await details.getByText(copy.details,{exact:true}).waitFor();
  assert.equal(await details.locator('.place-secondary-name').count(),0);
  await details.getByRole('button',{name:copy.backToGlobe,exact:true}).click();
  await expect(details).toBeHidden();
  await nav.getByRole('button',{name:copy.profile,exact:true}).click();
  await page.getByRole('button',{name:copy.start,exact:true}).click();
  const auth=page.getByRole('dialog',{name:copy.auth,exact:true});
  await auth.getByRole('button',{name:copy.reset,exact:true}).click();
  await auth.getByLabel(copy.password,{exact:true}).waitFor();
  await auth.getByLabel(copy.code,{exact:true}).waitFor();
  await auth.getByRole('button',{name:copy.close,exact:true}).click();
 }

 const ownerContext=await browser.newContext({viewport:{width:320,height:740},isMobile:engine===chromium,hasTouch:true,reducedMotion:'reduce'});
 const owner={id:'credits-owner',name:'署名测试',avatar:'',role:'user',verified:true,bio:'',tags:[],cityIds:[]};
 await ownerContext.addInitScript(user=>{
  sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
  sessionStorage.setItem('ourworld.frontend.tab','profile');
  localStorage.setItem('ourworld.locale','zh');
 },owner);
 await ownerContext.route('**/globe/index.html*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await ownerContext.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 await ownerContext.route('**/api/v1/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/photo-credits'))return route.continue();
  return route.fulfill({json:path.endsWith('/users/'+owner.id)?{user:owner,layout:null,posts:[],places:[],packages:[],reviews:[]}:path.endsWith('/me')?owner:{items:[]}});
 });
 const ownerPage=await ownerContext.newPage();
 await ownerPage.goto(base);
 await ownerPage.getByRole('heading',{name:owner.name,exact:true}).waitFor();
 assert.equal(await ownerPage.getByText('素材与署名',{exact:true}).count(),0);
 await ownerPage.getByRole('button',{name:'设置',exact:true}).click();
 const ownerSettings=ownerPage.getByRole('dialog',{name:'设置',exact:true});
 const ownerCreditsEntry=ownerSettings.getByRole('button',{name:'素材与署名',exact:true});
 await ownerCreditsEntry.click();
 const ownerCredits=ownerPage.getByRole('dialog',{name:'素材与署名',exact:true});
 const touch=engine===chromium?await ownerContext.newCDPSession(ownerPage):null;
 const ownerScroll=ownerPage.locator('.owner-profile-page').locator('..');
 const profileTop=await ownerScroll.evaluate(el=>el.scrollTop);
 for(const name of ['地球影像来源','摄影素材与来源']){
  const link=ownerCredits.getByRole('link',{name,exact:true});
  await link.tap();
  const dialog=ownerPage.getByRole('dialog',{name,exact:true});
  const scroller=dialog.locator('.modal-body');
  await dialog.getByRole('heading',{name,level:1,exact:true}).waitFor();
  if(touch){
   const box=await scroller.boundingBox();
   const point=step=>[{x:box.x+box.width*.55,y:box.y+box.height*(.8-step*.05)}];
   await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:point(0)});
   for(let step=1;step<=10;step++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:point(step)});
   await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else{
   await scroller.hover();
   await ownerPage.mouse.wheel(0,400);
  }
  await expect.poll(()=>scroller.evaluate(el=>el.scrollTop)).toBeGreaterThan(50);
  await expect(dialog.getByRole('button',{name:'返回',exact:true})).toBeInViewport();
  assert.equal(await ownerScroll.evaluate(el=>el.scrollTop),profileTop);
  const source=dialog.locator('a[target="_blank"]').first();
  await source.focus();
  await ownerPage.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(link).toBeFocused();
 }
 await touch?.detach();
 await ownerPage.keyboard.press('Escape');
 await expect(ownerCredits).toHaveCount(0);
 await expect(ownerCreditsEntry).toBeFocused();
 await ownerContext.close();
 console.log('Chinese and English profile, search, city details, API errors, email screens and imagery credits passed.');
}finally{await browser.close();}
