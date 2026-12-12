import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {countries as atlasCountries} from '../../../packages/globe/src/atlas.ts';
import {countryFrame} from '../../../packages/globe/src/country-framing.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(root,'.playwright-browsers');
const {chromium}=await import('playwright');
const {preview}=await import('vite');
const served=process.env.YOTRIP_WEB_URL;
const server=served?null:await preview({configFile:resolve(root,'apps/web/vite.config.ts'),root:resolve(root,'apps/web'),preview:{host:'127.0.0.1',port:0,strictPort:true}});
const base=served??`http://127.0.0.1:${server.httpServer.address().port}`;
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu','--enable-unsafe-swiftshader']});
const output=resolve(root,'artifacts/deep-sea');await mkdir(output,{recursive:true});
const errors=[],external=[],countries=[];
const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
await context.addInitScript(()=>{
 // Keep the bundled globe and local API available, but report no Internet connection.
 Object.defineProperty(navigator,'onLine',{value:false,configurable:true});
 window.__events=[];window.AndroidGlobe={postMessage:json=>window.__events.push(JSON.parse(json))};
 window.addEventListener('message',e=>{if(e.data?.bridgeVersion===1)window.__events.push(e.data);});
 window.__borderOpacity=[];
 const gl=WebGL2RenderingContext.prototype;
 const getUniform=gl.getUniformLocation,setFloat=gl.uniform1f;
 const lineOpacityUniforms=new WeakSet();
 gl.getUniformLocation=function(program,name){
  const location=getUniform.call(this,program,name);
  if(location&&name==='opacity'&&this.getAttribLocation(program,'instanceStart')>=0)lineOpacityUniforms.add(location);
  return location;
 };
 gl.uniform1f=function(location,value){
  if(lineOpacityUniforms.has(location))window.__borderOpacity.push(value);
  setFloat.call(this,location,value);
 };
});
await context.route('**/api/v1/**',async route=>{
 assert.equal(route.request().method(),'GET','desktop reference check only reads public data');
 await route.continue();
});
await context.route('**/*',route=>{
 const url=new URL(route.request().url());
 if(url.origin===new URL(base).origin)return route.fallback();
 external.push(url.href);
 return route.abort();
});
const page=await context.newPage();page.setDefaultTimeout(30000);
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))errors.push(m.text());});
const command=(event,data)=>page.evaluate(({event,data})=>window.YoTripGlobe.receive({bridgeVersion:1,event,data}),{event,data});
// Set the view and tap in a single task so the test uses a deterministic
// point on the spinning globe even under software rendering.
const tapGlobe=(x,y,pov)=>page.evaluate(({x,y,pov})=>{
 if(pov)window.YoTripGlobe.receive({bridgeVersion:1,event:'restoreCamera',data:pov});
 const target=document.querySelector('#globe canvas');
 const proto=Element.prototype,capture=proto.setPointerCapture,release=proto.releasePointerCapture;
 proto.setPointerCapture=function(){};proto.releasePointerCapture=function(){};
 try{for(const type of ['pointerdown','pointerup'])target.dispatchEvent(new PointerEvent(type,{pointerId:41,isPrimary:true,pointerType:'touch',bubbles:true,cancelable:true,clientX:x,clientY:y}));}
 finally{proto.setPointerCapture=capture;proto.releasePointerCapture=release;}
},{x,y,pov});
const tapCountryTwice=async(name,lat,lng)=>{
 const pov={lat,lng,altitude:initialAltitude};
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(195,422,pov);
 const lock=await page.evaluate(()=>window.__events.find(e=>e.event==='countryLocked'));
 assert.equal(lock?.data.geoName,name,`${name}: the first tap announces the country lock during focus`);
 await waitForCountryZoom();
 const focusedAltitude=await page.evaluate(()=>window.__events.filter(e=>e.event==='cameraChanged').at(-1).data.altitude);
 assert.equal(await page.evaluate(()=>window.__events.filter(e=>e.event==='placeSelected').length),0,`${name}: first tap only focuses, with no duplicate selection from the pointer fallback`);
 await tapGlobe(195,422,pov);
 await page.waitForFunction(()=>window.__events.some(e=>e.event==='placeSelected'));
 const selections=await page.evaluate(()=>window.__events.filter(e=>e.event==='placeSelected'));
 assert.equal(selections.length,1,`${name}: second tap opens exactly once`);
 assert.equal(selections[0].data.geoName,name);
 return {...selections[0].data,focusedAltitude};
};
let initialAltitude;
const waitForCountryZoom=()=>page.waitForFunction(overview=>window.__events.some(
 e=>e.event==='cameraChanged'&&e.data.altitude<overview-.1
),initialAltitude);
try{
 await page.goto(base+'/globe/index.html');
 await page.waitForFunction(()=>window.__events.some(e=>e.event==='rendererReady'));
 await page.mouse.click(10,10);
 await page.waitForFunction(()=>window.__events.some(e=>e.event==='cameraChanged'));
 initialAltitude=await page.evaluate(()=>window.__events.find(e=>e.event==='cameraChanged').data.altitude);
 const waitForAltitude=altitude=>page.waitForFunction(altitude=>window.__events.some(
  e=>e.event==='cameraChanged'&&Math.abs(e.data.altitude-altitude)<.01
 ),altitude);
 const chengdu={id:'test-chengdu',kind:'city',parentId:'test-china',name:{zh:'成都',en:'Chengdu'},lat:30.57,lng:104.07};
 const paris={id:'test-paris',kind:'city',parentId:'test-france',name:{zh:'巴黎',en:'Paris'},lat:48.86,lng:2.35};
 await command('setMarkers',{places:[chengdu,paris]});
 assert.equal(await page.locator('button.city-marker').count(),0,'overview has no city markers');
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(250,393);
 await waitForCountryZoom();
 const coldChina=await page.evaluate(()=>window.__events.filter(e=>e.event==='cameraChanged').at(-1).data);
 assert(coldChina.lat>25&&coldChina.lng>95&&coldChina.lng<115,'the opening tap focuses China');
 await page.locator('[data-kind="locked-country"]').waitFor();
 assert.equal(await page.evaluate(()=>window.__events.filter(e=>e.event==='placeSelected').length),0,'the first tap only focuses the country');
 await page.addStyleTag({content:'#twinkle{visibility:hidden}'});
 const canvas=page.locator('#globe canvas');
 const china={id:'test-china',kind:'country',name:{zh:'中国',en:'China'},lat:35,lng:105};
 await command('setMarkers',{places:[china,chengdu,paris],locale:'zh'});
 const cityMarker=page.getByRole('button',{name:'成都',exact:true});
 await cityMarker.waitFor();
 assert.equal(await page.locator('button.city-marker').count(),1,'only cities in the focused country appear');
 await cityMarker.click();
 await page.waitForFunction(id=>window.__events.some(e=>e.event==='placeSelected'&&e.data.place?.id===id),chengdu.id);
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(195,422,{lat:30.57,lng:104.07,altitude:coldChina.altitude});
 const countrySelection=await page.evaluate(()=>window.__events.find(e=>e.event==='placeSelected')?.data);
 assert.equal(countrySelection?.place?.id,china.id,'another tap on the country opens the country');
 await page.evaluate(()=>window.__events=[]);
 await command('focusPlace',{place:china,locateOnly:true});
 assert.equal(await page.evaluate(()=>window.__events.find(e=>e.event==='countryLocked')?.data.place?.id),china.id,'locating a search result announces the country lock');
 assert.equal(await page.evaluate(()=>window.__events.filter(e=>e.event==='placeSelected').length),0,'locating a country from search does not open details');
 const label=page.locator('[data-kind="locked-country"]');
 const offset=await label.evaluate(element=>{
  const text=element.getBoundingClientRect();
  const canvas=document.querySelector('#globe canvas').getBoundingClientRect();
  return [text.x+text.width/2-canvas.x-canvas.width/2,text.y+text.height/2-canvas.y-canvas.height/2];
 });
 assert.ok(offset.every(value=>Math.abs(value)<2),'the country label is centered on its map anchor');
 const searchedChina=await page.evaluate(()=>window.__events.findLast(event=>event.event==='cameraChanged').data);
 assert.ok(Math.abs(searchedChina.lat-coldChina.lat)<.01&&Math.abs(searchedChina.lng-coldChina.lng)<.01,
  'tap and search frame the same geometric center, independent of the catalogue coordinates');
 assert.ok(Math.abs(searchedChina.altitude-coldChina.altitude)<.01,'tap and search use the same fitted zoom');
 await tapGlobe(195,422);
 await page.waitForFunction(id=>window.__events.some(e=>e.event==='placeSelected'&&e.data.place?.id===id),china.id);
 await page.evaluate(()=>window.__events=[]);
 await command('clearCountryFocus',{});
 await waitForAltitude(coldChina.altitude);
 await cityMarker.waitFor({state:'detached'});
 await command('focusPlace',{place:china});
 await command('focusPlace',{place:chengdu});
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(195,422,{lat:0,lng:-140,altitude:.65});
 await waitForAltitude(.65);
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(china=>{
  window.__events=[];
  const send=(event,data)=>window.YoTripGlobe.receive({bridgeVersion:1,event,data});
  send('focusPlace',{place:china});
  send('clearCountryFocus',{});
 },china);
 await waitForAltitude(.65);
 await command('setMarkers',{places:[]});
 // New Zealand anchors inland on the North Island: an archipelago's centroid often
 // falls in open water at 1:110m resolution.
 for(const [name,lat,lng]of [['Germany',51,10],['Belgium',50.7,4.6],['Indonesia',-7.6,110.2],['New Zealand',-38.4,176.0],['Russia',66,179]]){
  const selection=await tapCountryTwice(name,lat,lng);
  countries.push({name,lat,lng,geoId:selection.geoId,focusedAltitude:selection.focusedAltitude,selected:true,tap:true,twoStep:true});
 }
 const focusAltitude=name=>countries.find(country=>country.name===name).focusedAltitude;
 assert(focusAltitude('Russia')>coldChina.altitude&&coldChina.altitude>focusAltitude('Germany'),
  'different country sizes produce different zoom levels');
 assert(focusAltitude('Germany')>focusAltitude('Belgium'),'the closer framing still distinguishes smaller countries');
 // Compare rendered frames after the camera settles, with background twinkles hidden.
 const firstFocus={lat:-38.4,lng:176,altitude:initialAltitude};
 await page.mouse.click(10,10);
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(195,422,firstFocus);
 await waitForCountryZoom();
 // New Zealand has no visible international land borders. Hidden batches
 // don't issue opacity uniforms, so wait for the fitted pose and label.
 const lockedAltitude=focusAltitude('New Zealand');
 await waitForAltitude(lockedAltitude);
 await page.locator('[data-kind="locked-country"]',{hasText:'新西兰'}).waitFor();
 const locked=await canvas.screenshot();
 await page.waitForTimeout(500);
 assert(locked.equals(await canvas.screenshot()),'the first country tap stops rotation after focusing');
 await page.evaluate(()=>window.__events=[]);
 await page.mouse.move(195,422);await page.mouse.down();await page.mouse.move(260,440,{steps:5});await page.mouse.up();
 await waitForAltitude(lockedAltitude);
 const dragged=await canvas.screenshot();
 assert(!locked.equals(dragged),'dragging while locked rotates the globe');
 await page.waitForTimeout(500);
 assert(dragged.equals(await canvas.screenshot()),'locked globe stays still after the drag');
 await page.evaluate(()=>window.__events=[]);
 await page.mouse.click(10,10);
 await waitForAltitude(lockedAltitude);
 const unlocked=await canvas.screenshot();
 await page.waitForTimeout(500);
 assert(!unlocked.equals(await canvas.screenshot()),'clicking the surrounding sky preserves zoom and resumes autorotation');
 const oceanFocus=await tapCountryTwice('New Zealand',-38.4,176.0);
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(195,422,{lat:0,lng:-140,altitude:oceanFocus.focusedAltitude});
 await waitForAltitude(oceanFocus.focusedAltitude);
 const ocean=await canvas.screenshot();
 await page.waitForTimeout(500);
 assert(!ocean.equals(await canvas.screenshot()),'clicking the ocean preserves zoom and resumes autorotation');
 await page.emulateMedia({reducedMotion:'reduce'});
 const reducedFocus=await tapCountryTwice('New Zealand',-38.4,176.0);
 await page.evaluate(()=>window.__events=[]);
 await label.waitFor();
 const islandName=await label.boundingBox();
 const islandX=islandName.x+islandName.width/2,islandY=islandName.y+islandName.height/2;
 assert.ok(Math.hypot(islandX-195,islandY-422)>5,'the island label moves off the open-water midpoint');
 await tapGlobe(islandX,islandY);
 assert.equal(await page.evaluate(()=>window.__events.find(e=>e.event==='placeSelected')?.data.geoName),'New Zealand',
  'tapping the visible inland label opens the locked country');
 await command('clearCountryFocus',{});
 await waitForAltitude(reducedFocus.focusedAltitude);
 const reducedOverview=await canvas.screenshot();
 await page.waitForTimeout(250);
 assert(reducedOverview.equals(await canvas.screenshot()),'reduced motion keeps the unlocked globe still');
 await page.emulateMedia({reducedMotion:'no-preference'});
 for(const [name,lat,lng] of [['Russia',66,179]]){
  await page.evaluate(()=>window.__events=[]);
  await command('focusPlace',{place:{id:`probe-${name.toLowerCase().replace(/ /g,'-')}`,kind:'country',name:{zh:name,en:name},lat,lng}});
  // The catalog point is far to the east. Search should frame the mainland center.
  await page.waitForFunction(()=>window.__events.some(e=>e.event==='cameraChanged'));
  const settled=await page.evaluate(()=>window.__events.filter(e=>e.event==='cameraChanged').at(-1).data);
  const geometry=atlasCountries.features.find(feature=>feature.properties.name===name).geometry;
  const expected=countryFrame(geometry,{...page.viewportSize(),fov:50,surfaceAltitude:.0012});
  for(const key of ['lat','lng','altitude'])assert.ok(Math.abs(settled[key]-expected[key])<.01,
    `${name} settles on its fitted ${key} regardless of the search coordinates`);
  for(const viewport of [{width:844,height:390},{width:390,height:844}]){
   await page.evaluate(()=>window.__events=[]);
   await page.setViewportSize(viewport);
   const resized=countryFrame(geometry,{...viewport,fov:50,surfaceAltitude:.0012});
   await waitForAltitude(resized.altitude);
  }
  countries.push({name,lat,lng,selected:true,focus:true});
 }
 // Taiwan is merged into China in packages/globe/src/atlas.ts, so the same tap must
 // resolve to China instead of an unlisted country.
 const taiwan=await tapCountryTwice('China',23.7,121);
 assert.equal(taiwan.geoName,'China','Taiwan must resolve to China');
 assert.equal(String(taiwan.geoId),'156');
 countries.push({name:'Taiwan',lat:23.7,lng:121,geoId:taiwan.geoId,selected:true,mergedInto:'China'});
 await page.emulateMedia({reducedMotion:'reduce'});
 await command('setMarkers',{places:[],cityDetail:true});
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(195,422,{lat:50.7,lng:4.6,altitude:initialAltitude});
 const fittedBelgium=await page.evaluate(()=>window.__events.findLast(e=>e.event==='cameraChanged').data);
 assert(fittedBelgium.altitude<.34,'small countries can be framed at regional zoom');
 await page.waitForFunction(()=>performance.getEntriesByType('resource').some(entry=>entry.name.includes('/city-detail-')));
 await tapGlobe(195,422);
 assert.equal(await page.evaluate(()=>window.__events.find(e=>e.event==='placeSelected')?.data.geoName),'Belgium',
  'a second tap still opens the country at its fitted zoom');
 await page.evaluate(()=>window.__events=[]);
 await tapGlobe(195,422,{...fittedBelgium,altitude:fittedBelgium.altitude/2});
 assert.equal(await page.evaluate(()=>window.__events.some(e=>e.event==='cityAreaTapped')),true,
  'zooming closer to the country still enables city-area taps');
 await command('clearCountryFocus',{});
 await command('setMarkers',{places:[]});
 await page.emulateMedia({reducedMotion:'no-preference'});
 const city={id:'test-paris',kind:'city',name:{zh:'巴黎',en:'Paris'},lat:48.86,lng:2.35};
 await page.evaluate(city=>{window.__events=[];for(const [event,data]of [['focusPlace',{place:city}],['setActive',{active:false}]])window.YoTripGlobe.receive({bridgeVersion:1,event,data});},city);
 const frozen=await page.evaluate(()=>window.__events.filter(e=>e.event==='cameraChanged').at(-1)?.data);
 assert(frozen);for(const key of ['lat','lng'])assert(Math.abs(frozen[key]-city[key])<1e-6);assert(Math.abs(frozen.altitude-.65)<1e-6);
 await page.mouse.click(195,422);await page.mouse.move(195,422);await page.mouse.down();await page.mouse.move(285,440,{steps:8});await page.mouse.up();
 await new Promise(r=>setTimeout(r,180));assert.equal(await page.evaluate(()=>window.__events.filter(e=>e.event==='placeSelected').length),0);
 await command('setActive',{active:true});await command('restoreCamera',frozen);
 const overview={lat:46,lng:2,altitude:initialAltitude};
 await page.emulateMedia({reducedMotion:'reduce'});
 await command('restoreCamera',overview);
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(pose=>{
  window.__borderOpacity=[];
  window.YoTripGlobe.receive({bridgeVersion:1,event:'restoreCamera',data:pose});
 },{...overview,altitude:.95});
 await page.waitForFunction(()=>window.__borderOpacity.at(-1)>=.969);
 const borderOpacity=await page.evaluate(()=>window.__borderOpacity);
 assert.ok(borderOpacity.length>1&&borderOpacity[0]<.969,'a fast zoom still reveals country lines across several frames');
 assert.ok(borderOpacity.every((opacity,index)=>!index||opacity>=borderOpacity[index-1]-.001),'country lines brighten without a jump back when the detailed atlas takes over');
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto(base+'/globe/index.html');
 await page.waitForFunction(()=>window.__events.some(e=>e.event==='rendererReady'));
 await command('setMarkers',{places:[],cityDetail:true});
 const singapore={id:'test-singapore',kind:'country',name:{zh:'新加坡',en:'Singapore'},lat:1.35,lng:103.82};
 await command('focusPlace',{place:singapore,locateOnly:true});
 await page.waitForFunction(()=>window.__events.some(e=>e.event==='countryLocked'&&e.data.place?.id==='test-singapore'));
 const fittedSingapore=await page.evaluate(()=>window.__events.findLast(e=>e.event==='cameraChanged').data);
 assert(fittedSingapore.altitude<fittedBelgium.altitude,'Singapore loads detailed bounds and fits from a fresh globe');
 for(const viewport of [{width:1440,height:900},{width:768,height:1024}]){
  await page.setViewportSize(viewport);await page.goto(base);await page.waitForFunction(()=>window.__events.some(e=>e.event==='rendererReady'));
  await page.screenshot({path:resolve(output,`earth-ready-${viewport.width}.png`)});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 const report={countries,coldChina,twoStepCountrySelection:true,manualRotationWhileLocked:true,zoomRetainedOnUnlock:true,focusCompletesBeforeFreeze:true,inactiveGlobeIgnoresTouch:true,externalRequests:external,errors,device:false};
 await writeFile(resolve(output,'globe-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(error){await page.screenshot({path:resolve(output,'globe-test-failure.png')}).catch(()=>{});console.error(JSON.stringify({errors,external,countries,events:await page.evaluate(()=>window.__events).catch(()=>null),url:page.url()}));throw error;}finally{await browser.close();await server?.httpServer.close();}
