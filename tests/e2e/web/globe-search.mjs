import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const place=(id,kind,zh,en,country,parentId)=>({
 id,kind,country,parentId,name:{zh,en},description:{zh:'',en:''},image:'',lat:1,lng:2
});
const france=place('country-france','country','法国','France','France');
const paris={...place('city-paris','city','巴黎','Paris','France',france.id),lat:48.86,lng:2.35};
const tokyo={...place('city-tokyo','city','东京','Tokyo','Japan'),lat:35.68,lng:139.69};
const landmark={...place('attraction-skytree','attraction','东京晴空塔','Tokyo Skytree','Japan',tokyo.id),lat:35.71,lng:139.81};
const anotherCity={...tokyo,id:'city-example',name:{zh:'示例城市',en:'Example city'}};
const firstCities=[paris,...Array.from({length:11},(_,index)=>({
 ...paris,id:`city-first-${index}`,name:{zh:`城市 ${index+2}`,en:`City ${index+2}`},
}))];
const firstResults=[france,...firstCities].map(place=>place.name.zh);
const desktopCities=Array.from({length:13},(_,index)=>({
 ...paris,id:`city-desktop-${index}`,name:{zh:`桌面城市 ${index+1}`,en:`Desktop city ${index+1}`},
}));
const requests=[];
try{
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'});
 await context.addInitScript(()=>{
  localStorage.setItem('ourworld.locale','zh');
  // Older iOS WebKit has no way to combine signals with AbortSignal.any().
  Object.defineProperty(AbortSignal,'any',{value:undefined});
  const viewport=new EventTarget();
  Object.assign(viewport,{height:innerHeight,offsetTop:0,scale:1});
  Object.defineProperty(window,'visualViewport',{value:viewport});
  window.setSearchViewport=(height,offsetTop,event)=>{
   Object.assign(viewport,{height,offsetTop});
   viewport.dispatchEvent(new Event(event));
  };
 });
 await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><script>
 window.startGlobe=()=>{
  window.commands=[];
  window.YoTripGlobe={ready:true};
  addEventListener('message',event=>{if(event.data?.bridgeVersion===1)commands.push(event.data);});
  parent.postMessage({bridgeVersion:1,event:'rendererReady',data:{}},location.origin);
 };
 </script>`}));
 let failTokyo=true,failNextDesktop=false,heldDesktopPage;
 await context.route('**/api/v1/**',async route=>{
  const {pathname,searchParams}=new URL(route.request().url());
  const destinations=[france,paris,tokyo];
  if(pathname==='/api/v1/places'){
   const term=searchParams.get('q');
   const kind=searchParams.get('kind');
   const offset=Number(searchParams.get('offset')||0);
   if(term!==null)requests.push({term,kind,offset});
   const page=(items,nextOffset=null)=>route.fulfill({json:{items:items.filter(place=>place.kind===kind),nextOffset}});
   if(term==='Tokyo'&&kind==='city'&&failTokyo)return route.fulfill({status:503,json:{message:'暂时无法搜索'}});
   if(term==='Tokyo')return page([tokyo]);
   // An outdated response may still include a landmark. It must be ignored by the client.
   if(term==='Skytree')return route.fulfill({json:{items:kind==='city'?[landmark]:[],nextOffset:null}});
   if(term==='Example city')return page([anotherCity]);
   if(term==='Paris')return page([paris]);
   if(term==='Desktop'){
    if(kind==='country')return page([]);
    if(!offset)return page(desktopCities.slice(0,12),12);
    if(heldDesktopPage)await heldDesktopPage.promise;
    if(failNextDesktop){
     failNextDesktop=false;
     return route.fulfill({status:503,json:{message:'暂时无法加载更多地点'}});
    }
    return page(desktopCities.slice(offset));
   }
   if(term==='France')return page([france]);
   if(term==='')return kind==='country'?page([france]):offset?page([tokyo]):page(firstCities,12);
   return page(destinations);
  }
  if(pathname.startsWith('/api/v1/users/'))return route.fulfill({status:404,json:{message:'No demo profile fixture'}});
  const matched=[...destinations,anotherCity].find(p=>pathname===`/api/v1/places/${p.id}`);
  return route.fulfill({json:matched??{items:[]}});
 });
 const page=await context.newPage();
 page.setDefaultTimeout(10000);
 await page.goto(base,{waitUntil:'domcontentloaded'});
 const open=()=>page.locator('.home-search').click();
 const search=page.getByRole('dialog',{name:'探索地点'});
 const input=search.getByRole('searchbox');
 const rows=search.locator('.place-result strong');
 const close=()=>search.getByRole('button',{name:'关闭',exact:true}).click();
 const homepage=()=>page.locator('.mobile-app').boundingBox();
 const pageBackground=()=>page.evaluate(()=>[document.documentElement,document.body].map(element=>getComputedStyle(element).backgroundColor));
 const restingPage=await homepage();
 const globeBox=await page.locator('.globe-frame').boundingBox();
 const triggerBox=await page.locator('.home-search').boundingBox();
 const restingBackground=await pageBackground();
 await open();
 await rows.first().waitFor();
 assert.deepEqual(await rows.allTextContents(),firstResults);
 const expectControlsInViewport=async(height,top,event)=>{
  await page.evaluate(({height,top,event})=>window.setSearchViewport(height,top,event),{height,top,event});
  const field=await input.boundingBox();
  const button=await search.getByRole('button',{name:'关闭',exact:true}).boundingBox();
  for(const box of [field,button]){
   assert(box.y>=top-1&&box.y+box.height<=top+height+1,'search controls fit above the simulated keyboard');
  }
  assert(await nav.isVisible(),'bottom navigation stays rendered behind the keyboard');
  assert.deepEqual(await nav.boundingBox(),navBox,'the keyboard does not move bottom navigation');
  assert.deepEqual(await search.boundingBox(),restingSheet);
  assert.deepEqual(await homepage(),restingPage,'the underlying homepage stays in place');
  assert.deepEqual(await page.locator('.globe-frame').boundingBox(),globeBox,'the keyboard never resizes the globe canvas');
  const surfaces=await search.evaluate(sheet=>{
   const body=sheet.querySelector('.sheet-body');
   return {
    panel:getComputedStyle(sheet).backgroundColor,
    backdrop:getComputedStyle(sheet.parentElement).backgroundColor,
    content:getComputedStyle(body).backgroundColor,
    contentBottom:body.getBoundingClientRect().bottom,
   };
  });
  assert.equal(surfaces.panel,'rgba(0, 0, 0, 0)');
  assert.equal(surfaces.content,'rgb(37, 34, 37)');
  assert.equal(surfaces.backdrop,height<restingPage.height?surfaces.content:'rgba(0, 0, 0, 0)');
  assert.deepEqual(await pageBackground(),[surfaces.content,surfaces.content],'the viewport background matches the search surface during keyboard changes');
  assert.equal(surfaces.contentBottom,navBox.y);
  return field;
 };
 const restingSheet=await search.boundingBox();
 const nav=page.locator('.bottom-nav');
 const navBox=await nav.boundingBox();
 assert.deepEqual(restingSheet,{x:0,y:0,width:390,height:navBox.y});
 const navButtons=nav.getByRole('button');
 assert.equal(await navButtons.count(),4);
 for(const button of await navButtons.all()){
  assert(await button.evaluate(el=>{
   const box=el.getBoundingClientRect();
   return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  }),'every bottom tab remains visible and tappable with the search open');
 }
 const restingField=await input.boundingBox();
 assert.equal((await expectControlsInViewport(325,0,'resize')).y,restingField.y,'the keyboard does not push up the input');
 const movedField=await expectControlsInViewport(220,135,'scroll');
 assert(movedField.y>=135&&movedField.y<200,'the field follows viewport panning');
 const results=search.locator('.explore-search-results');
 const scrollToBottom=()=>results.evaluate(el=>{
  el.scrollTop=el.scrollHeight;
  el.dispatchEvent(new Event('scroll'));
  el.dispatchEvent(new Event('scroll'));
 });
 assert.equal(await search.getByRole('button',{name:'加载更多地点'}).count(),0);
 assert(await results.evaluate(el=>el.scrollHeight>el.clientHeight),'results scroll inside the available space');
 assert(!requests.some(request=>request.term===''&&request.offset>0),'pagination waits until the user reaches the bottom');
 await scrollToBottom();
 const lastCity=search.getByText('东京',{exact:true});
 await lastCity.waitFor();
 await scrollToBottom();
 const lastBox=await lastCity.boundingBox();
 assert(lastBox.y+lastBox.height<=355,'the last result can scroll above the keyboard');
 assert.equal((await input.boundingBox()).y,movedField.y,'scrolling results keeps the input visible');
 const restoredField=await expectControlsInViewport(844,0,'resize');
 assert(Math.abs(restoredField.y-restingField.y)<1,'dismissing the keyboard restores the original sheet position');
 assert.deepEqual(await rows.allTextContents(),[...firstResults,'东京']);
 assert.equal(requests.filter(request=>request.term===''&&request.kind==='city'&&request.offset===12).length,1,'repeated scroll events share one page request');
 assert(!requests.some(request=>request.term===''&&request.kind==='country'&&request.offset>0),'a finished result type is not fetched again');

 await page.setViewportSize({width:390,height:365});
 await expectControlsInViewport(365,0,'resize');
 const pageSurface=await page.locator('.explore-search-layer').evaluate(layer=>({
  position:getComputedStyle(layer).position,
  height:layer.getBoundingClientRect().height,
  bodyHeight:document.body.getBoundingClientRect().height,
 }));
 assert.deepEqual(pageSurface,{position:'absolute',height:restingPage.height,bodyHeight:restingPage.height},
  'the document and search surface keep painting below the shortened viewport');
 await page.setViewportSize({width:390,height:844});
 await expectControlsInViewport(844,0,'resize');

 await input.fill('Paris');
 await search.getByText('巴黎',{exact:true}).waitFor();
 await input.fill('Tokyo');
 assert.equal(await rows.count(),0,'changing the query immediately clears earlier results');
 await input.press('Enter');
 assert(await search.isVisible(),'Enter does not choose a result while the request is pending');
 await search.getByRole('alert').waitFor();
 assert.equal(await rows.count(),0,'failed requests do not show results for a previous query');
 failTokyo=false;
 await search.getByRole('button',{name:'重试'}).click();
 await search.getByText('东京',{exact:true}).waitFor();
 const fieldActions=search.locator('.search-sheet-input').getByRole('button');
 assert.equal(await fieldActions.count(),1);
 await close();
 await search.waitFor({state:'detached'});
 assert.deepEqual(await pageBackground(),restingBackground);
 await open();
 assert.equal(await input.inputValue(),'');
 assert.equal(await rows.count(),0,'reopening does not show the previous query');
 await input.fill('Paris');
 await search.getByText('巴黎',{exact:true}).waitFor();
 await input.press('Enter');
 const parisDetails=page.getByRole('dialog',{name:'巴黎',exact:true});
 await search.waitFor({state:'detached'});
 assert.equal(await parisDetails.count(),0,'a search result does not directly open details');

 const globe=page.frames().find(frame=>frame.url().includes('/globe/'));
 const waitForLocate=id=>globe.waitForFunction(id=>window.commands.filter(command=>command.event==='focusPlace'&&command.data.locateOnly).at(-1)?.data.place.id===id,id);
 const selectOnGlobe=place=>globe.evaluate(place=>parent.postMessage({bridgeVersion:1,event:'placeSelected',data:{place}},location.origin),place);
 await globe.evaluate(()=>window.startGlobe());
 await waitForLocate(paris.id);
 const country=page.getByRole('dialog',{name:'法国',exact:true});
 const selection=page.locator('.globe-city-selection');
 assert.equal(await selection.count(),0,'locating a city does not show a boundary card');
 const waitForBoundary=id=>globe.waitForFunction(id=>window.commands.some(({event,data})=>
  event==='focusPlace'&&data.place.id===id&&data.area?.geometry),id);
 await waitForBoundary(paris.id);
 assert.equal(await globe.evaluate(()=>window.commands.filter(command=>command.event==='focusPlace').some(command=>command.data.place?.id==='country-france')),false,
  'a city result focuses the city, including when the renderer starts later');
 assert.equal(await country.count(),0);
 await selectOnGlobe(paris);
 await parisDetails.getByRole('button',{name:'返回地球',exact:true}).click();
 await parisDetails.waitFor({state:'detached'});

 await open();
 await input.fill('Example city');
 await search.getByText('示例城市',{exact:true}).click();
 await waitForLocate(anotherCity.id);
 assert.equal(await selection.count(),0);
 assert.equal(await globe.evaluate(()=>window.commands.filter(command=>command.event==='focusPlace').at(-1)?.data.area),undefined);
 await open();
 await input.fill('Skytree');
 await search.getByText('还没有找到这个地方',{exact:true}).waitFor();
 assert.equal(await rows.count(),0,'a landmark name returns no searchable results');
 await input.press('Enter');
 assert(await search.isVisible(),'a landmark cannot be selected from search');
 assert(requests.every(request=>request.kind==='country'||request.kind==='city'),'search queries only countries and cities');

 const boundary=Promise.withResolvers();
 await page.route('**/city-boundaries/tokyo.geojson',async route=>{
  await boundary.promise;
  await route.continue();
 });
 await input.fill('Tokyo');
 await search.getByText('东京',{exact:true}).click();
 await waitForLocate(tokyo.id);
 const flight=await globe.evaluate(()=>window.commands.filter(c=>c.data.locateOnly).at(-1).data);
 assert(!flight.area&&flight.bounds[0][1]>35,'fly to central Tokyo without waiting for the island outlines');
 boundary.resolve();
 await waitForBoundary(tokyo.id);
 assert.equal(await globe.evaluate(()=>window.commands.filter(c=>c.data.locateOnly&&c.data.place.id==='city-tokyo').length),1);
 assert(await globe.evaluate(()=>window.commands.at(-1)?.data.updateCityAreaOnly),'late boundaries must not restart the flight');
 assert.equal(await selection.count(),0);
 assert.equal(await globe.evaluate(()=>window.commands.at(-1)?.data.area?.geometry?.type),'MultiPolygon');
 assert.equal(await page.getByRole('dialog',{name:'城市地图'}).count(),0);

 // Canceling an animated search must not move the focused input or release Tokyo.
 const checkpoint=await globe.evaluate(()=>window.commands.length);
 await page.emulateMedia({reducedMotion:'no-preference'});
 await open();
 assert(await input.evaluate(el=>document.activeElement===el),'the opening tap focuses the field');
 assert.deepEqual(await search.locator('.search-sheet-input').boundingBox(),triggerBox);
 assert(await input.evaluate(el=>{
  for(let node=el;node;node=node.parentElement){
   if(node.getAnimations().some(a=>a.effect.getKeyframes().some(k=>'transform' in k||'translate' in k)))return false;
  }
  return true;
 }),'the native caret has no moving ancestor');
 await globe.waitForFunction(()=>window.commands.at(-1)?.data.covered===true);
 await page.evaluate(()=>window.setSearchViewport(350,0,'resize'));
 await close();
 await search.waitFor({state:'detached'});
 assert.deepEqual(await page.locator('.globe-frame').boundingBox(),globeBox);
 await page.evaluate(()=>window.setSearchViewport(844,0,'resize'));
 await globe.waitForFunction(()=>window.commands.at(-1)?.data.covered===false);
 assert.deepEqual(await globe.evaluate(n=>window.commands.slice(n).map(c=>[c.event,c.data.covered]),checkpoint),
  [['setActive',true],['setActive',false]],'cancel preserves the renderer, camera, and city lock');
 await page.emulateMedia({reducedMotion:'reduce'});
 await open();
 await input.fill('France');
 await search.getByText('法国',{exact:true}).click();
 await search.waitFor({state:'detached'});
 await waitForLocate(france.id);
 assert.equal(await country.count(),0,'country results also locate without opening details');
 await selectOnGlobe(france);
 await country.getByRole('button',{name:'浏览城市',exact:true}).waitFor();
 assert.equal(await country.getByRole('button',{name:'搜索该国城市',exact:true}).count(),0);
 await country.getByRole('button',{name:'关闭',exact:true}).click();
 await open();
 await rows.first().waitFor();
 assert.deepEqual(await rows.allTextContents(),firstResults);
 await input.fill('Desktop');
 await search.getByText('桌面城市 12',{exact:true}).waitFor();
 heldDesktopPage=Promise.withResolvers();
 const isLaterPage=request=>{
  const params=new URL(request.url()).searchParams;
  return params.get('q')==='Desktop'&&params.get('offset')==='12';
 };
 try{
  const started=page.waitForRequest(isLaterPage);
  await scrollToBottom();
  await started;
  const cancelled=page.waitForEvent('requestfailed',isLaterPage);
  await input.fill('Paris');
  await cancelled;
  await search.getByText('巴黎',{exact:true}).waitFor();
 }finally{
  heldDesktopPage.resolve();
  heldDesktopPage=undefined;
 }
 assert.deepEqual(await rows.allTextContents(),['巴黎'],'changing the query cancels pagination and replaces results');
 assert.equal(await results.evaluate(el=>el.scrollTop),0,'the new search starts at the top');
 await close();
 for(const viewport of [{width:1440,height:900},{width:1024,height:640}]){
  failNextDesktop=viewport.width===1440;
  await page.setViewportSize(viewport);
  await open();
  await input.fill('Desktop');
  await search.getByText('桌面城市 12',{exact:true}).waitFor();
  const app=await homepage();
  const panel=await search.boundingBox();
  const nav=await page.locator('.bottom-nav').boundingBox();
  assert(panel.x>=app.x&&panel.x+panel.width<=app.x+app.width,'desktop search fits inside the app frame');
  assert(Math.abs(panel.y-app.y)<=1,'desktop search starts at the top of the app frame');
  assert(Math.abs(panel.y+panel.height-nav.y)<=1,'desktop search fills the space above navigation');
  const field=await input.boundingBox();
  assert(await results.evaluate(el=>el.scrollHeight>el.clientHeight),'desktop search results can scroll');
  await scrollToBottom();
  if(viewport.width===1440){
   await search.getByRole('alert').waitFor();
   assert.equal(await rows.count(),12,'a page error preserves earlier results');
   await search.getByRole('button',{name:'重试'}).click();
  }
  const lastDesktopCity=search.getByText('桌面城市 13',{exact:true});
  await lastDesktopCity.waitFor();
  await scrollToBottom();
  assert.deepEqual(await input.boundingBox(),field,'desktop scrolling keeps the search field visible');
  const last=await lastDesktopCity.boundingBox();
  const scrollingArea=await results.boundingBox();
  assert(last.y>=scrollingArea.y&&last.y+last.height<=scrollingArea.y+scrollingArea.height,
   'desktop search can scroll to its last result');
  assert.equal(await rows.count(),13);
  await close();
  await search.waitFor({state:'detached'});
 }
 await page.setViewportSize({width:390,height:844});
 await open();
 await nav.getByRole('button',{name:'社区',exact:true}).click();
 await search.waitFor({state:'detached'});
 assert.equal(await nav.getByRole('button',{name:'社区',exact:true}).getAttribute('aria-current'),'page');
 await nav.getByRole('button',{name:'地球',exact:true}).click();
 await page.locator('.home-search').waitFor();
 assert.equal(await search.count(),0,'returning to the globe after a tab change keeps search closed');
 console.log('globe-search: desktop panel fits the app frame and keeps a scrollable result list');
 console.log('globe-search: country and city search, independent pagination, landmark exclusion, and map focus passed');
}finally{await browser.close();}
