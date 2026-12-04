import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const country={id:'country-france',kind:'country',country:'France',name:{zh:'法国',en:'France'},description:{zh:'法国介绍',en:'About France'},lat:46,lng:2,image:''};
const city={...country,id:'city-paris',kind:'city',parentId:country.id,name:{zh:'巴黎',en:'Paris'},description:{zh:'巴黎介绍',en:'About Paris'}};
try{
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const page=await context.newPage();
 await page.route('**/globe/index.html*',route=>route.fulfill({contentType:'text/html',body:
  `<script>parent.postMessage({bridgeVersion:1,event:'rendererReady',data:{}},location.origin);</script>`}));
 await page.route('**/api/v1/places?*',route=>{
  const params=new URL(route.request().url()).searchParams;
  if(params.get('q')==='failure')return route.fulfill({status:503,json:{message:'Upstream service unavailable'}});
  return route.fulfill({json:{items:params.get('kind')==='country'?[country]:[city]}});
 });
 await page.route('**/api/v1/places/city-paris',route=>route.fulfill({json:city}));
 await page.route('**/api/v1/auth/verify',route=>route.fulfill({json:{}}));
 await page.goto(base);
 for(const copy of [
  {locale:'zh',lang:'zh-CN',title:'YoTrip · 与世界相遇',mediaCredits:'素材与署名',credits:'地球影像来源',photoCredits:'摄影素材与来源',profile:'我的',settings:'设置',close:'关闭',explore:'地球',search:'搜索国家或城市',city:'巴黎',countryLine:'法国 · 城市',details:'法国',error:'操作未能完成，请稍后重试。',reset:'重置密码',password:'新密码',verify:'邮箱验证',verified:'验证完成'},
  {locale:'en',lang:'en',title:'YoTrip · Meet the world',mediaCredits:'Media credits',credits:'Earth imagery credits',photoCredits:'Photography credits',profile:'Profile',settings:'Settings',close:'Close',explore:'Explore',search:'Search countries or cities',city:'Paris',countryLine:'France · City',details:'France',error:'Something went wrong. Please try again later.',reset:'Reset password',password:'New password',verify:'Verify email',verified:'Email verified'},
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
  const creditsDisclosure=page.locator('summary').getByText(copy.mediaCredits,{exact:true});
  await creditsDisclosure.click();
  for(const name of [copy.credits,copy.photoCredits]){
   const [credits]=await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link',{name,exact:true}).click(),
   ]);
   await credits.getByRole('heading',{level:1,name,exact:true}).waitFor();
   assert.equal(await credits.locator('html').getAttribute('lang'),copy.lang);
   await credits.close();
  }
  await creditsDisclosure.click();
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
  await page.goto(base+'/?reset=fixture');
  await page.getByRole('dialog',{name:copy.reset,exact:true}).getByLabel(copy.password,{exact:true}).waitFor();
  await page.goto(base+'/?verify=fixture');
  const verify=page.getByRole('dialog',{name:copy.verify,exact:true});
  await verify.getByRole('heading',{name:copy.verified,exact:true}).waitFor();
  await verify.getByRole('button',{name:copy.close,exact:true}).click();
 }
 console.log('Chinese and English profile, search, city details, API errors, email screens and imagery credits passed.');
}finally{await browser.close();}
