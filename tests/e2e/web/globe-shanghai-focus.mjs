import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {PbfWriter} from 'pbf';

const base=process.env.OURWORLD_WEB_URL||'http://127.0.0.1:8188';
const city={id:'city-shanghai',kind:'city',country:'China',name:{zh:'上海',en:'Shanghai'},lat:31.23,lng:121.47,
 description:{zh:'',en:''},image:''};
const otherCity={...city,id:'city-hangzhou',name:{zh:'杭州',en:'Hangzhou'},lat:30.27,lng:120.16};
const browser=await chromium.launch({args:['--no-proxy-server','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const releaseBoundary=Promise.withResolvers();
try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await context.addInitScript(()=>{
  localStorage.setItem('ourworld.locale','zh');
  window.cameraPoses=[];
  window.addEventListener('message',event=>{
   if(event.data?.event==='cameraChanged')window.cameraPoses.push(event.data.data);
  });
 });
 let boundaryRequests=0;
 let otherBoundaryRequests=0;
 await context.route('**/city-boundaries/hangzhou.geojson',route=>{
  otherBoundaryRequests++;
  return route.continue();
 });
 await context.route('**/city-boundaries/shanghai.geojson',async route=>{
  boundaryRequests++;
  await releaseBoundary.promise;
  await route.continue();
 });
 await context.route('**/api/v1/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/api/v1/places/city-shanghai')return route.fulfill({json:city});
  return route.fulfill({json:{items:url.searchParams.get('kind')==='city'?[city,otherCity]:[]}});
 });
 await context.route('https://tiles.openfreemap.org/backup_planet',route=>route.fulfill({
  json:{tiles:['https://tiles.openfreemap.org/shanghai-focus/{z}/{x}/{y}.pbf']},
 }));
 await context.route('https://tiles.openfreemap.org/shanghai-focus/**',route=>{
  const [z,x,y]=new URL(route.request().url()).pathname.split('/').slice(2).map(parseFloat);
  const n=2**z;
  const matching=[city,otherCity].map(place=>({place,xCity:(place.lng+180)/360*n,
   yCity:(1-Math.asinh(Math.tan(place.lat*Math.PI/180))/Math.PI)*n/2}))
   .find(({xCity,yCity})=>x===Math.floor(xCity)&&y===Math.floor(yCity));
  if(!matching)return route.fulfill({body:Buffer.alloc(0)});
  const {place,xCity,yCity}=matching;
  const tile=new PbfWriter();
  tile.writeMessage(3,(_,layer)=>{
   layer.writeStringField(1,'place');
   layer.writeMessage(2,(_,feature)=>{
    feature.writePackedVarint(2,[0,0,1,1,2,2]);
    feature.writeVarintField(3,1);
    feature.writePackedVarint(4,[9,Math.round((xCity-x)*4096)*2,Math.round((yCity-y)*4096)*2]);
   },null);
   for(const key of ['name','class','name:zh-Hans'])layer.writeStringField(3,key);
   for(const value of (z===10?['Nearby town','city','临近城市']:[place.name.en,'city',place.name.zh+'市']))
    layer.writeMessage(4,(name,field)=>field.writeStringField(1,name),value);
   layer.writeVarintField(5,4096);
   layer.writeVarintField(15,2);
  },null);
  return route.fulfill({body:Buffer.from(tile.finish())});
 });
 const page=await context.newPage();
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.locator('[data-entrance="settled"]').waitFor();
 const frame=page.frameLocator('.globe-frame');
 const original={lat:31.55,lng:121.08,altitude:.07};
 await frame.locator('body').evaluate((_,data)=>window.OurworldGlobe.receive({bridgeVersion:1,event:'restoreCamera',data}),original);
 const label=frame.getByRole('button',{name:'上海市',exact:true});
 await label.waitFor();
 await page.waitForFunction(()=>{
  const marker=document.querySelector('.globe-frame').contentDocument.querySelector('button[data-map-city="city-shanghai"]');
  return marker&&getComputedStyle(marker).visibility==='visible'&&Number(getComputedStyle(marker).opacity)>.5;
 });
 const markerStyle=locator=>locator.evaluate(element=>{
  const dot=getComputedStyle(element,'::before');
  return {
   font:getComputedStyle(element).font,
   dot:[dot.display,dot.width,dot.height,dot.marginBottom,dot.backgroundColor,dot.border,dot.boxShadow],
  };
 });
 const originalStyle=await markerStyle(label);
 const box=await label.boundingBox();
 await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
 await page.waitForFunction(({lat,lng})=>window.cameraPoses.some(pose=>
  Math.abs(pose.lat-lat)<.001&&Math.abs(pose.lng-lng)<.001),city,{timeout:5000});
 assert.equal(boundaryRequests,1,'the boundary is requested in parallel');
 assert.equal(await frame.locator('#city-boundary-credit').isVisible(),false,'Shanghai centers before the boundary response');
 const selectedLabel=frame.locator('button.city-marker:not(.city-map-label)[data-map-city="city-shanghai"]');
 assert.equal(await selectedLabel.textContent(),'上海市','the locked marker keeps the original map name');
 assert.deepEqual(await markerStyle(selectedLabel),originalStyle,
  'the selected marker keeps the map label font and dot');
 releaseBoundary.resolve();
 await frame.locator('#city-boundary-credit').waitFor();
 assert.deepEqual(await markerStyle(selectedLabel),originalStyle,
  'updating the boundary keeps the selected label font and dot');
 const marker=await selectedLabel.boundingBox();
 const viewport=await page.locator('.globe-frame').boundingBox();
 assert.ok(Math.abs(marker.x+marker.width/2-(viewport.x+viewport.width/2))<4);
 assert.ok(Math.abs(marker.y-(viewport.y+viewport.height/2))<5);
 assert.equal(await page.getByRole('dialog').count(),0);
 await page.touchscreen.tap(viewport.x+viewport.width*.78,viewport.y+viewport.height*.72);
 await frame.locator('#city-boundary-credit').waitFor({state:'hidden'});
 assert.equal(await selectedLabel.count(),1,'the city marker survives unlocking');
 assert.equal(await selectedLabel.textContent(),'上海市','unlocking keeps the original map name');
 await page.evaluate(()=>{window.cameraPoses=[];});
 const tileColumn=Math.floor((city.lng+180)/360*1024);
 const tileRow=Math.floor((1-Math.asinh(Math.tan(city.lat*Math.PI/180))/Math.PI)*512);
 const closeTile=page.waitForResponse(response=>response.url().endsWith(`/shanghai-focus/10/${tileColumn}/${tileRow}.pbf`));
 await frame.locator('body').evaluate((_,data)=>window.OurworldGlobe.receive({bridgeVersion:1,event:'restoreCamera',data}),
  {lat:city.lat+.15,lng:city.lng-.15,altitude:.025});
 await (await closeTile).finished();
 await page.waitForFunction(()=>{
  const frame=document.querySelector('.globe-frame');
  const marker=frame.contentDocument.querySelector('button[data-map-city="city-shanghai"]');
  if(!marker)return false;
  const box=marker.getBoundingClientRect();
  return Math.abs(box.left+box.width/2-frame.clientWidth/2)>8;
 });
 const unlockedMarker=await selectedLabel.boundingBox();
 await page.touchscreen.tap(unlockedMarker.x+unlockedMarker.width/2,unlockedMarker.y+unlockedMarker.height/2);
 await page.waitForFunction(({lat,lng})=>window.cameraPoses.some(pose=>
  Math.abs(pose.lat-lat)<.001&&Math.abs(pose.lng-lng)<.001),city,{timeout:6000});
 await frame.locator('#city-boundary-credit').waitFor({timeout:6000});
 assert.equal(boundaryRequests,1,'a second lock reapplies the cached city boundary');
 assert.deepEqual(await markerStyle(selectedLabel),originalStyle);
 assert.equal(await page.getByRole('dialog').count(),0);
 const tapMapAt=async(lat,lng)=>{
  await frame.locator('body').evaluate((_,data)=>window.OurworldGlobe.receive({bridgeVersion:1,event:'restoreCamera',data}),
   {lat,lng,altitude:.065});
  const x=viewport.x+viewport.width/2,y=viewport.y+viewport.height/2;
  await page.waitForFunction(({x,y})=>{
   const frame=document.querySelector('.globe-frame');
   const origin=frame.getBoundingClientRect();
   return Array.from(frame.contentDocument.querySelectorAll('button[data-map-city]')).every(button=>{
    const box=button.getBoundingClientRect();
    return x-origin.left<box.left||x-origin.left>box.right||y-origin.top<box.top||y-origin.top>box.bottom;
   });
  },{x,y});
  await page.touchscreen.tap(x,y);
 };
 // The water east of Pudong is inside the envelope but outside the land-facing boundary.
 await tapMapAt(31.18,121.94);
 await frame.locator('#city-boundary-credit').waitFor({state:'hidden'});
 await page.evaluate(()=>{window.cameraPoses=[];});
 await tapMapAt(31.12,121.72);
 await frame.locator('#city-boundary-credit').waitFor({timeout:6000});
 await page.waitForFunction(({lat,lng})=>window.cameraPoses.some(pose=>
  Math.abs(pose.lat-lat)<.001&&Math.abs(pose.lng-lng)<.001),city,{timeout:6000});
 assert.equal(await page.getByRole('dialog').count(),0);
 assert.equal(boundaryRequests,1,'tapping a city polygon reuses the same boundary for highlighting');
 await tapMapAt(31.12,121.72);
 const details=page.getByRole('dialog',{name:'上海',exact:true});
 await details.getByRole('heading',{name:'上海',exact:true}).waitFor();
 await details.getByRole('button',{name:'返回地球'}).click();
 await details.waitFor({state:'hidden'});
 assert.equal(await frame.locator('#city-boundary-credit').isVisible(),true,
  'returning from details keeps the city locked');
 const lockedMarker=await selectedLabel.boundingBox();
 await page.touchscreen.tap(lockedMarker.x+lockedMarker.width/2,lockedMarker.y+lockedMarker.height/2);
 await details.getByRole('heading',{name:'上海',exact:true}).waitFor();
 await details.getByRole('button',{name:'返回地球'}).click();
 await details.waitFor({state:'hidden'});
 await page.evaluate(()=>{window.cameraPoses=[];});
 await tapMapAt(30.38,120.05);
 await frame.locator('#city-boundary-credit').waitFor({state:'hidden'});
 const released=await page.waitForFunction(()=>window.cameraPoses.find(pose=>pose.cityAreaActive===false));
 const pose=await released.jsonValue();
 assert.ok(Math.abs(pose.lat-30.38)<.001&&Math.abs(pose.lng-120.05)<.001,'unlocking leaves the camera where it is');
 assert.equal(otherBoundaryRequests,0,'tapping a different city while locked only unlocks the first');
 await tapMapAt(30.38,120.05);
 await frame.locator('#city-boundary-credit').waitFor();
 assert.equal(otherBoundaryRequests,1,'the next tap can lock the other city normally');
 await frame.locator('body').evaluate((_,data)=>window.OurworldGlobe.receive({bridgeVersion:1,event:'restoreCamera',data}),
  {lat:city.lat,lng:city.lng,altitude:.065});
 const shanghaiLabel=frame.getByRole('button',{name:'上海市',exact:true});
 await shanghaiLabel.waitFor();
 await page.waitForFunction(()=>{
  const marker=document.querySelector('.globe-frame').contentDocument.querySelector('button[data-map-city="city-shanghai"]');
  return marker&&getComputedStyle(marker).visibility==='visible'&&Number(getComputedStyle(marker).opacity)>.5;
 });
 const shanghaiMarker=await shanghaiLabel.boundingBox();
 await page.touchscreen.tap(shanghaiMarker.x+shanghaiMarker.width/2,shanghaiMarker.y+shanghaiMarker.height/2);
 await frame.locator('#city-boundary-credit').waitFor({state:'hidden'});
 assert.equal(await page.getByRole('dialog').count(),0);
 console.log('Inside opens details; tapping another city area or label clears the current lock without recentering.');
}finally{
 releaseBoundary.resolve();
 await browser.close();
}
