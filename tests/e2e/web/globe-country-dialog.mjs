import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188',out=resolve('artifacts/globe-country-dialog');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']});
const checks=[],errors=[];
const check=(value,label)=>{assert(value,label);checks.push(label);};
const country={id:'country-france',kind:'country',name:{zh:'法国',en:'France'},country:'France',lat:46,lng:2,description:{zh:'法国的城市与日常。',en:'Cities and everyday life in France.'},image:''};
const spain={...country,id:'country-spain',name:{zh:'西班牙',en:'Spain'},country:'Spain',lat:40,lng:-4,image:'/fixtures/spain-cover.svg'};
const city={...country,id:'city-paris',kind:'city',parentId:country.id,name:{zh:'巴黎',en:'Paris'},lat:48.86,lng:2.35};
const lyon={...city,id:'city-lyon',name:{zh:'里昂',en:'Lyon'},description:{zh:'里昂目录简介。',en:'Lyon catalogue summary.'}};
try{
 for(const width of [390,1280]){
  const countryResponse=Promise.withResolvers(),countryLookup=Promise.withResolvers();
  const cityFailure=Promise.withResolvers(),cityRetry=Promise.withResolvers();
  let countryAttempts=0,lookupAttempts=0,cityAttempts=0;
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:true,locale:'zh-CN'});
  await context.addInitScript(()=>localStorage.setItem('ourworld.locale','zh'));
  // The renderer's two-tap bridge is exercised elsewhere. Isolate the host here
  // so both delayed touch clicks and unknown-country lookups are deterministic.
  await context.route('**/globe/index.html',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><style>html,body{margin:0;width:100%;height:100%}</style><body><div>Interactive globe</div><script>
   const emit=(event,data)=>parent.postMessage({bridgeVersion:1,event,data},location.origin);
   window.__commands=[];window.__target=${JSON.stringify(country)};
   window.YoTripGlobe={ready:true,receive(){}};addEventListener('message',({data})=>window.__commands.push(data.event));let taps=0;
   addEventListener('pointerup',()=>{
    if(++taps%2){if(window.__target.kind==='country')emit('countryLocked',{place:window.__target});emit('cameraChanged',{lat:46,lng:2,altitude:1.1});}
    else emit('placeSelected',{place:window.__target});
   });
   setTimeout(()=>emit('rendererReady',{texturesReady:true}),30);
  </script>`}));
  await context.route('**/fixtures/spain-cover.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"/>'}));
  await context.route('**/api/v1/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname.startsWith('/api/v1/users/'))return route.fulfill({status:404,json:{message:'No demo fixture'}});
   if(url.pathname==='/api/v1/places/country-france'){
    countryAttempts++;
    await countryResponse.promise;
    return route.fulfill({json:country});
   }
   if(url.pathname==='/api/v1/places/country-spain')return route.fulfill({json:{...spain,description:{zh:'西班牙的详情已加载。',en:'Spain details loaded.'}}});
   if(url.pathname==='/api/v1/places/city-lyon')return route.fulfill({json:{...lyon,description:{zh:'里昂实际详情。',en:'Lyon details.'}}});
   if(url.pathname==='/api/v1/places/city-paris'){
    if(++cityAttempts===1){
     await cityFailure.promise;
     return route.fulfill({status:503,json:{message:'Temporary failure'}});
    }
    await cityRetry.promise;
    return route.fulfill({json:{...city,description:{zh:'巴黎的详情已加载。',en:'Paris details loaded.'}}});
   }
   if(url.pathname==='/api/v1/places'){
    if(url.searchParams.has('q')){lookupAttempts++;await countryLookup.promise;}
    return route.fulfill({json:{items:url.searchParams.get('kind')==='country'&&!url.searchParams.has('q')?[country]:[]}});
   }
   return route.fulfill({json:{items:[]}});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
  const frame=page.frameLocator('.globe-frame');await frame.locator('body').waitFor();
  const canvas=await page.locator('.globe-frame').boundingBox(),x=canvas.x+canvas.width/2,y=canvas.y+canvas.height/2;
  const cdp=await context.newCDPSession(page);
  const tap=async()=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
  const franceRequest=page.waitForRequest('**/api/v1/places/country-france');
  await tap();await franceRequest;
  check(await page.getByRole('dialog').count()===0&&await page.locator('.map-details-loading').count()===0,`${width}: first country tap starts details without interrupting the map`);
  await tap();let dialog=page.getByRole('dialog',{name:'法国',exact:true});await dialog.waitFor();
  const countryLoading=dialog.getByRole('status').filter({hasText:'正在加载国家详情…'});
  await countryLoading.waitFor();
  check(await countryLoading.locator('.earth-spinner').evaluate(el=>getComputedStyle(el).animationName==='earth-loader-spin'&&getComputedStyle(el).backgroundImage.includes('earth-spinner.png')),`${width}: slow country details use the rotating Earth`);
  countryResponse.resolve();await countryLoading.waitFor({state:'detached'});
  check(countryAttempts===1,`${width}: slow country details reuse the pending request and clear the indicator when it finishes`);
  const close=dialog.getByRole('button',{name:'关闭',exact:true});
  const browse=dialog.getByRole('button',{name:'浏览城市',exact:true});
  const nav=page.getByRole('navigation',{name:'主导航'});
  check(await dialog.evaluate(el=>el===document.activeElement&&getComputedStyle(el).outlineStyle==='none'),`${width}: opening by touch focuses the dialog without an outline`);
  check(await close.evaluate(el=>getComputedStyle(el).outlineStyle==='none'),`${width}: close button has no initial ring`);
  await page.keyboard.press('Tab');
  check(await close.evaluate(el=>el===document.activeElement&&getComputedStyle(el).outlineStyle==='solid'&&getComputedStyle(el).outlineColor==='rgb(188, 185, 173)'),`${width}: Tab reaches close with a neutral keyboard indicator`);
  await page.keyboard.press('Tab');
  check(await browse.evaluate(el=>el===document.activeElement),`${width}: Tab reaches the browse button`);
  await page.keyboard.press('Tab');
  check(await nav.getByRole('button',{name:'地球',exact:true}).evaluate(el=>el===document.activeElement),`${width}: Tab can move from the country dialog to the bottom navigation`);
  // Safari can deliver a compatibility click after pointerup has opened a sheet.
  // It has no corresponding pointerdown inside that newly mounted overlay.
  await page.locator('.modal-backdrop').dispatchEvent('click',{detail:1,bubbles:true});
  await page.waitForTimeout(550);
  check(await dialog.isVisible()&&await dialog.getAttribute('data-slide-exiting')===null,`${width}: trailing touch click on backdrop keeps country details open`);
  await dialog.getByRole('button',{name:'关闭',exact:true}).dispatchEvent('click',{detail:1,bubbles:true});await page.waitForTimeout(550);
  check(await dialog.isVisible(),`${width}: trailing touch click on close handle is ignored`);
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();await dialog.waitFor({state:'hidden'});
  check(await frame.locator('body').evaluate(()=>window.__commands.includes('clearCountryFocus')),`${width}: closing the country sheet releases the globe lock`);
  await frame.locator('body').evaluate((_,place)=>{window.__target=place;},spain);
  const spainResponse=page.waitForResponse('**/api/v1/places/country-spain');
  const coverRequest=page.waitForRequest('**/fixtures/spain-cover.svg');
  await tap();const response=await spainResponse;await response.finished();await coverRequest;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(()=>{
   window.__countryLoaderMounted=false;
   window.__cityLoaderMounted=false;
   new MutationObserver(records=>{
    for(const record of records)for(const node of record.addedNodes){
     if(node instanceof HTMLElement&&node.textContent.includes('正在加载国家详情…'))window.__countryLoaderMounted=true;
     if(node instanceof HTMLElement&&node.textContent.includes('正在加载城市详情…'))window.__cityLoaderMounted=true;
    }
   }).observe(document.body,{childList:true,subtree:true});
  });
  await tap();dialog=page.getByRole('dialog',{name:'西班牙',exact:true});
  await dialog.getByText('西班牙的详情已加载。').waitFor();
  check(!await page.evaluate(()=>window.__countryLoaderMounted),`${width}: a fully prefetched country opens with details and no loading flash`);
  const community=nav.getByRole('button',{name:'社区',exact:true});
  await community.click();
  await page.getByRole('heading',{name:'社区',exact:true}).waitFor();
  check(await dialog.isHidden()&&await community.getAttribute('aria-current')==='page',`${width}: the country dialog leaves the Community tab available`);
  await nav.getByRole('button',{name:'地球',exact:true}).click();
  await dialog.waitFor();
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await frame.locator('body').evaluate((_,place)=>{window.__target=place;},lyon);
  await tap();await tap();
  const quickCity=page.getByRole('dialog',{name:'里昂',exact:true});
  await quickCity.getByText('里昂实际详情。').waitFor();
  check(!await page.evaluate(()=>window.__cityLoaderMounted),`${width}: fast city details show with no loading status mounted`);
  await quickCity.getByRole('button',{name:'返回地球',exact:true}).click();await quickCity.waitFor({state:'hidden'});
  await frame.locator('body').evaluate((_,place)=>{window.__target=place;},city);
  await tap();check(await page.getByRole('dialog').count()===0,`${width}: first city tap only focuses`);
  await tap();
  const cityDialog=page.getByRole('dialog',{name:'巴黎',exact:true});
  const cityLoading=cityDialog.getByRole('status').filter({hasText:'正在加载城市详情…'});
  await cityLoading.waitFor();cityFailure.resolve();
  await cityDialog.getByRole('alert').waitFor();await cityLoading.waitFor({state:'detached'});
  await cityDialog.getByRole('button',{name:'重试',exact:true}).click();
  await cityLoading.waitFor();cityRetry.resolve();
  await cityDialog.getByText('巴黎的详情已加载。').waitFor();await cityLoading.waitFor({state:'detached'});
  check(true,`${width}: city loading clears on failure and appears again on retry`);
  await cityDialog.getByRole('button',{name:'返回地球',exact:true}).click();await cityDialog.waitFor({state:'hidden'});
  const emitRussia=event=>frame.locator('body').evaluate((_,event)=>parent.postMessage({bridgeVersion:1,event,data:{geoName:'Russia',geoNameZh:'俄罗斯',geoId:'643',lat:10,lng:10}},location.origin),event);
  const russiaRequest=page.waitForRequest(request=>request.url().includes('/api/v1/places?q=Russia'));
  await emitRussia('countryLocked');await russiaRequest;
  const lookup=page.locator('.map-details-loading').getByRole('status').filter({hasText:'正在加载国家详情…'});
  check(await lookup.count()===0,`${width}: the geographic lookup starts on lock without a loading indicator`);
  await emitRussia('placeSelected');
  await lookup.waitFor();countryLookup.resolve();await lookup.waitFor({state:'detached'});
  check(lookupAttempts===1,`${width}: a pending geographic lookup shows loading on the map and shares the prefetched request`);
  dialog=page.getByRole('dialog',{name:'俄罗斯',exact:true});await dialog.waitFor();
  await page.locator('.modal-backdrop').dispatchEvent('click',{detail:1,bubbles:true});await page.waitForTimeout(550);
  check(await dialog.isVisible(),`${width}: an asynchronously resolved country sheet also survives trailing clicks`);
  // The desktop app clips overlays to its central mobile viewport. Click within
  // that visible viewport rather than the backdrop's offscreen top-left corner.
  await page.mouse.click(width/2,110);await dialog.waitFor({state:'hidden'});
  check(true,`${width}: a deliberate backdrop click closes normally`);
  await frame.locator('body').evaluate((_,place)=>parent.postMessage({bridgeVersion:1,event:'placeSelected',data:{place}},location.origin),country);
  dialog=page.getByRole('dialog',{name:'法国',exact:true});await dialog.waitFor();
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});check(true,`${width}: Escape still dismisses country details`);
  await page.evaluate(()=>{window.__countryLoaderMounted=false;});
  await emitRussia('placeSelected');
  await page.getByRole('dialog',{name:'俄罗斯',exact:true}).getByRole('button',{name:'浏览城市',exact:true}).click();
  await page.locator('.country-cities-header').getByText('俄罗斯',{exact:true}).waitFor();
  check(lookupAttempts===1&&!await page.evaluate(()=>window.__countryLoaderMounted),`${width}: a cached geographic lookup opens without reloading or flashing an indicator`);
  check(true,`${width}: the city list inherits the localized country name`);
  await context.close();
 }
 check(errors.length===0,`no browser errors: ${errors.join('; ')}`);
 await writeFile(resolve(out,'report.json'),JSON.stringify({passed:true,checks,errors},null,2));console.log(`globe-country-dialog: ${checks.length} checks passed`);
}catch(error){await writeFile(resolve(out,'report.json'),JSON.stringify({passed:false,error:error.message,checks,errors},null,2));throw error;}finally{await browser.close();}
