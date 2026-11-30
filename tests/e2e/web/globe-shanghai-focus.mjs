import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {PbfWriter} from 'pbf';

const base=process.env.OURWORLD_WEB_URL||'http://127.0.0.1:8188';
const city={id:'city-shanghai',kind:'city',country:'China',name:{zh:'上海',en:'Shanghai'},lat:31.23,lng:121.47,
 description:{zh:'',en:''},image:''};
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
 await context.route('**/city-boundaries/shanghai.geojson',async route=>{
  boundaryRequests++;
  await releaseBoundary.promise;
  await route.continue();
 });
 await context.route('**/api/v1/**',route=>{
  const url=new URL(route.request().url());
  return route.fulfill({json:{items:url.searchParams.get('kind')==='city'?[city]:[]}});
 });
 await context.route('https://tiles.openfreemap.org/backup_planet',route=>route.fulfill({
  json:{tiles:['https://tiles.openfreemap.org/shanghai-focus/{z}/{x}/{y}.pbf']},
 }));
 await context.route('https://tiles.openfreemap.org/shanghai-focus/**',route=>{
  const [z,x,y]=new URL(route.request().url()).pathname.split('/').slice(2).map(parseFloat);
  const n=2**z;
  const xCity=(city.lng+180)/360*n;
  const yCity=(1-Math.asinh(Math.tan(city.lat*Math.PI/180))/Math.PI)*n/2;
  if(x!==Math.floor(xCity)||y!==Math.floor(yCity))return route.fulfill({body:Buffer.alloc(0)});
  const tile=new PbfWriter();
  tile.writeMessage(3,(_,layer)=>{
   layer.writeStringField(1,'place');
   layer.writeMessage(2,(_,feature)=>{
    feature.writePackedVarint(2,[0,0,1,1,2,2]);
    feature.writeVarintField(3,1);
    feature.writePackedVarint(4,[9,Math.round((xCity-x)*4096)*2,Math.round((yCity-y)*4096)*2]);
   },null);
   for(const key of ['name','class','name:zh-Hans'])layer.writeStringField(3,key);
   for(const value of ['Shanghai','city','上海市'])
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
 const box=await label.boundingBox();
 await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
 await page.waitForFunction(({lat,lng})=>window.cameraPoses.some(pose=>
  Math.abs(pose.lat-lat)<.001&&Math.abs(pose.lng-lng)<.001),city,{timeout:5000});
 assert.equal(boundaryRequests,1,'the boundary is requested in parallel');
 assert.equal(await frame.locator('#city-boundary-credit').isVisible(),false,'Shanghai centers before the boundary response');
 releaseBoundary.resolve();
 await frame.locator('#city-boundary-credit').waitFor();
 const marker=await frame.getByRole('button',{name:'上海',exact:true}).boundingBox();
 const viewport=await page.locator('.globe-frame').boundingBox();
 assert.ok(Math.abs(marker.x+marker.width/2-(viewport.x+viewport.width/2))<4);
 assert.ok(Math.abs(marker.y-(viewport.y+viewport.height/2))<5);
 assert.equal(await page.getByRole('dialog').count(),0);
 console.log('Shanghai centers with motion enabled before its real boundary is displayed.');
}finally{
 releaseBoundary.resolve();
 await browser.close();
}
