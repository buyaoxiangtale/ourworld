import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PbfWriter } from 'pbf';

const base = process.env.OURWORLD_WEB_URL || 'http://127.0.0.1:8188';
const browser = await chromium.launch({
  args: ['--no-proxy-server', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const pose = { lat: 35.68, lng: 139.69, altitude: .1 };
const {center,tile}=cityFixture(7);
const started = () => Promise.withResolvers();

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, reducedMotion: 'reduce',
  });
  const mainWaiting = started();
  const allowMain = started();
  const allowEdges = started();
  const allTilesStarted = started();
  const texturesStarted = started();
  const textures = new Map();
  const requests = [];
  let manifestRequests = 0;
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    return path.startsWith('/api/v1/users/')
      ? route.fulfill({ status: 404, json: { message: 'No fixture profile' } })
      : route.fulfill({ json: { items: [] } });
  });
  await context.route('**/globe/assets/index-*.js', async route => {
    mainWaiting.resolve();
    await allowMain.promise;
    await route.continue();
  });
  await context.route(/\/globe\/textures\/earth-(?:day|topology)[^/]*$/, route => {
    if(!route.request().frame().url().endsWith('/globe/index.html'))return route.continue();
    const path = new URL(route.request().url()).pathname;
    textures.set(path, (textures.get(path) || 0) + 1);
    if (textures.size === 2) texturesStarted.resolve();
    return route.continue();
  });
  await context.route('https://tiles.openfreemap.org/backup_planet', route => {
    manifestRequests++;
    return route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/speed-fixture/{z}/{x}/{y}.pbf'] } });
  });
  await context.route('https://tiles.openfreemap.org/speed-fixture/**', async route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (requests.length === 9) allTilesStarted.resolve();
    const isCenter = path.endsWith(center);
    if (!isCenter) await allowEdges.promise;
    await route.fulfill({ contentType: 'application/x-protobuf', body: isCenter ? tile : Buffer.alloc(0) });
  });

  const page = await context.newPage();
  const frame = page.frameLocator('.globe-frame');
  try {
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await byDeadline(mainWaiting.promise, 'globe script started');
    await byDeadline(texturesStarted.promise, 'both textures preload while the script is blocked', 6000);
    allowMain.resolve();
    await page.locator('[data-entrance="settled"]').waitFor({ timeout: 40000 });
    assert.deepEqual([...textures.values()], [1, 1], 'preloads are reused by the renderer');
    const mapLabels=frame.locator('.city-map-label');
    assert.equal(await mapLabels.count(),0,'the unlocked globe starts without overview names');
    const setLocale=locale=>frame.locator('body').evaluate((_,language)=>{
      window.OurworldGlobe.receive({bridgeVersion:1,event:'setMarkers',data:{locale:language,cityDetail:true}});
    },locale);
    await setLocale('en');
    const setAltitude = altitude => frame.locator('body').evaluate((_, next) => {
      window.OurworldGlobe.receive({ bridgeVersion: 1, event: 'restoreCamera', data: next });
    }, { ...pose, altitude });
    await setAltitude(.38);
    await page.waitForFunction(() => performance.getEntriesByName('https://tiles.openfreemap.org/backup_planet').length > 0 ||
      document.querySelector('.globe-frame').contentWindow.performance.getEntriesByName('https://tiles.openfreemap.org/backup_planet').length > 0);
    assert.equal(manifestRequests, 1);
    assert.equal(requests.length, 0, 'approaching the city layer prepares the source without loading tiles');
    await setAltitude(pose.altitude);
    const credits = frame.locator('#city-detail-credits');
    await credits.waitFor();
    await frame.getByText('Loading Test City', { exact: true }).waitFor();
    assert(requests[0].endsWith(center), 'the first request covers the center of the view');
    assert(requests.length < 9, 'the center renders while surrounding tiles are still blocked');
    allowEdges.resolve();
    await byDeadline(allTilesStarted.promise, 'all surrounding tiles load');
    await page.waitForFunction(() => document.querySelector('.globe-frame').contentWindow.performance.getEntriesByType('resource')
      .filter(entry => entry.name.includes('/speed-fixture/')).length === 9);

    await setAltitude(.55);
    await credits.waitFor({ state: 'hidden' });
    await setAltitude(pose.altitude);
    await credits.waitFor();
    assert.equal(requests.length, 9, 're-entering the same view reuses decoded tiles');
    await setLocale('zh');
    await frame.getByText('测试城市',{exact:true}).waitFor();
    assert.equal(await frame.getByText('Loading Test City',{exact:true}).count(),0);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('[data-entrance="settled"]').waitFor({timeout:40000});
    assert.equal(await mapLabels.count(),0,'the overview stays free of default labels after reloading');
    await setAltitude(pose.altitude);
    await frame.getByText('测试城市',{exact:true}).waitFor();
    await credits.waitFor();
    assert.equal(requests.length,9,'a reload retrieves previously seen tiles from IndexedDB');
    console.log('globe-map-loading: parallel textures, early source prep, center-first rendering and decoded tile reuse passed');

    assert.equal(await frame.getByText('中国',{exact:true}).count(),0,'an unlocked country stays unlabeled at regional zoom');
    await frame.locator('body').evaluate(()=>{
      window.OurworldGlobe.receive({bridgeVersion:1,event:'setMarkers',data:{cityDetail:true,locale:'zh',places:[{
        id:'fixture-china',kind:'country',name:{zh:'中国',en:'China'},lat:35,lng:104,
      }]}});
    });
    const countryTapEvents=await frame.locator('body').evaluate(async()=>{
      const events=[];
      window.AndroidGlobe={postMessage:json=>events.push(JSON.parse(json))};
      const send=(event,data={})=>window.OurworldGlobe.receive({bridgeVersion:1,event,data});
      const canvas=document.querySelector('#globe canvas');
      const {x,y,width,height}=canvas.getBoundingClientRect();
      canvas.setPointerCapture=()=>{};
      canvas.releasePointerCapture=()=>{};
      const tap=pose=>{
        send('restoreCamera',pose);
        for(const type of ['pointerdown','pointerup'])canvas.dispatchEvent(new PointerEvent(type,{
          bubbles:true,pointerId:31,isPrimary:true,pointerType:'touch',clientX:x+width/2,clientY:y+height/2,
        }));
        return events.splice(0).map(event=>event.event);
      };
      send('clearCountryFocus');events.length=0;
      const unlockedClose=tap({lat:34,lng:102,altitude:.12});
      const firstCountryTap=tap({lat:34,lng:102,altitude:1.2});
      let label;
      for(let frame=0;frame<30&&!label;frame++){
        await new Promise(resolve=>requestAnimationFrame(resolve));
        label=document.querySelector('[data-kind="locked-country"]');
      }
      const lockedName=label?.textContent;
      const lockedOpacity=label&&getComputedStyle(label).opacity;
      const lockedSize=label&&getComputedStyle(label).fontSize;
      const chinaNames=[...document.querySelectorAll('.city-map-label')].filter(label=>label.textContent==='中国').length;
      events.length=0;
      const lockedClose=tap({lat:0,lng:-140,altitude:.12});
      const afterZoomOut=tap({lat:34,lng:102,altitude:1.2});
      delete window.AndroidGlobe;
      delete canvas.setPointerCapture;
      delete canvas.releasePointerCapture;
      return {unlockedClose,firstCountryTap,lockedClose,afterZoomOut,lockedName,lockedOpacity,lockedSize,chinaNames};
    });
    assert.deepEqual(countryTapEvents.unlockedClose,[],'a near land tap does not zoom out or select a country');
    assert(countryTapEvents.firstCountryTap.includes('cameraChanged')&&!countryTapEvents.firstCountryTap.includes('placeSelected'),'country selection still starts with a lock at wider zoom');
    assert.deepEqual(countryTapEvents.lockedClose,[],'a near background tap does not clear the country lock');
    assert(countryTapEvents.afterZoomOut.includes('placeSelected'),'zooming out preserves the lock so the next tap opens the country');
    assert.equal(countryTapEvents.lockedName,'中国','the locked country uses its localized map label');
    assert.equal(countryTapEvents.chinaNames,1,'only the locked country name appears');
    assert.equal(countryTapEvents.lockedOpacity,'1','the locked label stays legible in the focused view');
    assert.equal(countryTapEvents.lockedSize,'17px','the locked country label uses the smaller size');
  } finally {
    allowEdges.resolve();
    allowMain.resolve();
    await context.close();
  }


  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3,
    isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  const workerRequested=started();
  const allowRegionalTiles=started();
  const allowSharperTiles=started();
  const sharperTileRequested=started();
  const allowCloseTiles=started();
  const closeTileRequested=started();
  const regionalLevels=new Set();
  try{
    await mobile.route('**/api/v1/**',route=>{
      const url=new URL(route.request().url());
      if(url.pathname.startsWith('/api/v1/users/'))return route.fulfill({status:404,json:{message:'No fixture profile'}});
      const city={...pose,id:'city-loading',kind:'city',name:{zh:'目录城市',en:'Catalog Test City'}};
      return route.fulfill({json:{items:url.searchParams.get('kind')==='city'?[city]:[]}});
    });
    await mobile.route('**/globe/assets/city-tile-worker-*.js',route=>{
      workerRequested.resolve();
      return route.continue();
    });
    await mobile.route('https://tiles.openfreemap.org/backup_planet',route=>route.fulfill({
      json:{tiles:['https://tiles.openfreemap.org/touch-fixture/{z}/{x}/{y}.pbf']},
    }));
    await mobile.route('https://tiles.openfreemap.org/touch-fixture/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      const z=Number(path.split('/')[2]);
      if(z===10){
        closeTileRequested.resolve();
        await allowCloseTiles.promise;
      }else if(z>=7){
        sharperTileRequested.resolve();
        await allowSharperTiles.promise;
      }else{
        regionalLevels.add(z);
        await allowRegionalTiles.promise;
      }
      const fixture=cityFixture(z,z===10?'Close-up Test City':undefined,true);
      await route.fulfill({body:path.endsWith(fixture.center)?fixture.tile:Buffer.alloc(0)});
    });
    await mobile.addInitScript(()=>{
      localStorage.setItem('ourworld.locale','en');
      window.lastGlobePose=null;
      window.addEventListener('message',event=>{
        if(event.data?.event==='cameraChanged')window.lastGlobePose=event.data.data;
      });
    });
    const phone=await mobile.newPage();
    await phone.goto(base,{waitUntil:'domcontentloaded'});
    await phone.locator('[data-entrance="settled"]').waitFor({timeout:40000});
    const earth=phone.locator('.globe-frame');
    const globe=earth.contentFrame();
    const placeCamera=altitude=>globe.locator('body').evaluate((_,next)=>{
      window.OurworldGlobe.receive({bridgeVersion:1,event:'restoreCamera',data:next});
    },{...pose,altitude});
    await placeCamera(.63);
    await byDeadline(workerRequested.promise,'the phone prepares its background tile decoder');
    const box=await earth.boundingBox();
    const cdp=await mobile.newCDPSession(phone);
    const touch=(type,halfSpan)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[-1,1].map((direction,index)=>({
      x:box.x+box.width/2+direction*halfSpan,y:box.y+box.height/2,id:index,
    }))});
    const pinchIn=async start=>{
      await phone.evaluate(()=>{window.lastGlobePose=null;});
      await touch('touchStart',54);
      for(let halfSpan=56;halfSpan<=67;halfSpan+=2)await touch('touchMove',halfSpan);
      await touch('touchEnd',0);
      const result=await phone.waitForFunction(altitude=>{
        const current=window.lastGlobePose?.altitude;
        return current<altitude?current:false;
      },start);
      return start-await result.jsonValue();
    };
    const wideZoomChange=await pinchIn(.63);
    assert(wideZoomChange>.025&&wideZoomChange<.13,'the same two-finger spread stays at a wider zoom');
    // Fix the center after exercising the real pinch so the requested fixture
    // is independent of small camera shifts caused by touch emulation.
    await placeCamera(.43);
    allowRegionalTiles.resolve();
    const regionalLabel=globe.getByText('Loading Test City',{exact:true});
    await regionalLabel.waitFor();
    assert.equal(await regionalLabel.getAttribute('data-kind'),'capital');
    assert.equal(await globe.getByText('Secondary Test City',{exact:true}).count(),0,'initial regional scale keeps secondary cities hidden');
    assert(regionalLevels.has(5)||regionalLevels.has(6),'the pinch starts at regional tile levels');
    const canvas=globe.locator('#globe canvas').first();
    const pixelCount=()=>canvas.evaluate(element=>element.width*element.height);
    const overviewPixels=await pixelCount();
    assert(overviewPixels<=725000,'a high-density phone stays inside its overview render budget');

    await placeCamera(.16);
    await byDeadline(sharperTileRequested.promise,'the renderer requests sharper tiles as zoom increases');
    await regionalLabel.waitFor();
    assert.equal(await phone.getByRole('dialog',{name:'城市地图'}).count(),0);
    allowSharperTiles.resolve();
    const secondaryCity=globe.getByText('Secondary Test City',{exact:true});
    await secondaryCity.waitFor();
    const regionalOpacity=()=>secondaryCity.evaluate(label=>Number(getComputedStyle(label).opacity));
    const closerOpacity=await regionalOpacity();
    await placeCamera(.185);
    await phone.waitForFunction(closer=>{
      const doc=document.querySelector('.globe-frame').contentDocument;
      const opacity=Number(doc.querySelector('#globe').style.getPropertyValue('--map-label-regional'));
      return opacity>0&&opacity<closer;
    },closerOpacity);
    assert(await regionalOpacity()<closerOpacity,'secondary cities fade in continuously within the same tile zoom');
    await placeCamera(.024);
    await byDeadline(closeTileRequested.promise,'close zoom requests the level 10 tiles');
    await regionalLabel.waitFor();
    const closePixels=await pixelCount();
    assert(closePixels>=overviewPixels*1.6&&closePixels<=1_350_000,'close zoom draws more pixels within its own budget');
    allowCloseTiles.resolve();
    await globe.getByText('Close-up Test City',{exact:true}).waitFor();
    const closeZoomChange=await pinchIn(.024);
    assert(closeZoomChange/.024<wideZoomChange/.63,'the same gesture changes the view less at close zoom');
    await placeCamera(.024);
    const pan=(type,offset)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{
      x:box.x+box.width/2+offset,y:box.y+box.height/2,id:0,
    }]});
    await phone.evaluate(()=>{window.lastGlobePose=null;});
    await pan('touchStart',-80);
    for(let offset=-60;offset<=80;offset+=20)await pan('touchMove',offset);
    await globe.locator('#city-detail-credits').waitFor();
    await pan('touchEnd',0);
    await phone.waitForFunction(lng=>window.lastGlobePose&&Math.abs(window.lastGlobePose.lng-lng)>.01,pose.lng);
    await globe.locator('#city-detail-credits').waitFor();
    await placeCamera(.55);
    assert.equal(await pixelCount(),overviewPixels,'zooming out restores the overview render budget');
    console.log('globe-map-loading: pinch and pan retain details while sharper tiles load');
  }finally{
    allowRegionalTiles.resolve();
    allowSharperTiles.resolve();
    allowCloseTiles.resolve();
    await mobile.close();
  }
} finally {
  await browser.close();
}

async function byDeadline(task, label, ms = 15000) {
  let timer;
  try {
    await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function cityFixture(z,name='Loading Test City',withSecondary=false){
  const size = 2 ** z;
  const x = (pose.lng + 180) / 360 * size;
  const y = (1 - Math.asinh(Math.tan(pose.lat * Math.PI / 180)) / Math.PI) / 2 * size;
  const center = `/${z}/${Math.floor(x)}/${Math.floor(y)}.pbf`;
  const exercise = new PbfWriter();
  exercise.writeMessage(3, (_, layer) => {
    layer.writeStringField(1, 'place');
    layer.writeMessage(2, (_, feature) => {
      feature.writePackedVarint(2, [0,0,1,1,2,2]);
      feature.writeVarintField(3, 1);
      feature.writePackedVarint(4, [9, Math.round((x % 1) * 4096) * 2, Math.round((y % 1) * 4096) * 2]);
    }, null);
    if(withSecondary)layer.writeMessage(2,(_,feature)=>{
      feature.writePackedVarint(2,[0,3,1,1,3,4]);
      feature.writeVarintField(3,1);
      feature.writePackedVarint(4,[9,Math.round((x%1+.42)*4096)*2,Math.round((y%1)*4096)*2]);
    },null);
    for (const key of withSecondary?['name','class','capital','rank']:['name','class','name:zh-Hans']) layer.writeStringField(3, key);
    for (const value of withSecondary?[name,'city','2','Secondary Test City','6']:[name,'city','测试城市']) {
      layer.writeMessage(4, (label, field) => field.writeStringField(1, label), value);
    }
    layer.writeVarintField(5, 4096);
    layer.writeVarintField(15, 2);
  }, null);
  return {center, tile: Buffer.from(exercise.finish())};
}
