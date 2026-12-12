import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PbfWriter } from 'pbf';
import sharp from 'sharp';

const base = process.env.YOTRIP_WEB_URL || 'http://127.0.0.1:8188';
const browser = await chromium.launch({
  args: ['--no-proxy-server', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const pose = { lat: 35.68, lng: 139.69, altitude: .1 };
const {center,tile}=cityFixture(7);
const retryFixture=cityFixture(6,'Retry Test City');
const coveragePose={lat:32,lng:116};
const closeCoverage=cityFixture(7,'Close Coverage',false,coveragePose);
const wideCoverage=cityFixture(6,'Wide Coverage',false,coveragePose);
const started = () => Promise.withResolvers();

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, reducedMotion: 'reduce',
  });
  const mainWaiting = started();
  const allowMain = started();
  const allowEdges = started();
  const allTilesStarted = started();
  const previewStarted = started();
  const upgradesStarted = started();
  const allowUpgrades = started();
  const allowReloadManifest=started();
  const wideEdgeStarted=started();
  const allowWideEdge=started();
  const wideEdgeRecovered=started();
  let wideEdgeAttempts=0;
  let holdManifest=false;
  const textures = new Map();
  const requests = [];
  let manifestRequests = 0;
  let centerRetries = 0;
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
  await context.route(/\/globe\/textures\/earth-(?:preview|day|topology)[^/]*$/, async route => {
    if(!route.request().frame().url().endsWith('/globe/index.html'))return route.continue();
    const path = new URL(route.request().url()).pathname;
    textures.set(path, (textures.get(path) || 0) + 1);
    if(path.endsWith('/earth-preview.jpg'))previewStarted.resolve();
    else {
      if(textures.size===3)upgradesStarted.resolve();
      await allowUpgrades.promise;
    }
    return route.continue();
  });
  await context.route('https://tiles.openfreemap.org/backup_planet', async route => {
    manifestRequests++;
    if(holdManifest)await allowReloadManifest.promise;
    return route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/speed-fixture/{z}/{x}/{y}.pbf'] } });
  });
  await context.route('https://tiles.openfreemap.org/speed-fixture/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if(path.endsWith('/6/52/27.pbf')){
      wideEdgeStarted.resolve();
      await allowWideEdge.promise;
      wideEdgeAttempts++;
      if(wideEdgeAttempts<=3)return route.fulfill({status:503,body:''});
      await route.fulfill({body:Buffer.alloc(0)});
      wideEdgeRecovered.resolve();
      return;
    }
    if(path.endsWith(closeCoverage.center)||path.endsWith(wideCoverage.center))
      return route.fulfill({body:path.endsWith(closeCoverage.center)?closeCoverage.tile:wideCoverage.tile});
    if(path.endsWith(retryFixture.center)){
      centerRetries++;
      if(centerRetries===1)return route.fulfill({status:503,body:''});
      return route.fulfill({contentType:'application/x-protobuf',body:retryFixture.tile});
    }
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
    await byDeadline(previewStarted.promise, 'the lightweight preview preloads while the script is blocked', 6000);
    assert.equal(textures.size,1,'full textures do not compete with startup assets');
    allowMain.resolve();
    await page.locator('[data-entrance="settled"]').waitFor({ timeout: 40000 });
    await byDeadline(upgradesStarted.promise,'sharp imagery and relief start after the globe is usable');
    assert.deepEqual([...textures.values()], [1, 1, 1], 'the renderer reuses the preview preload and fetches each upgrade once');
    const preview=await frame.locator('#globe canvas').first().screenshot();
    const middle=await sharp(preview).resize(5,5,{fit:'fill'}).removeAlpha().raw().toBuffer();
    assert(middle[36]+middle[37]+middle[38]>30,'the preview alone draws the visible Earth');
    allowUpgrades.resolve();
    const mapLabels=frame.locator('.city-map-label');
    assert.equal(await mapLabels.count(),0,'the unlocked globe starts without overview names');
    const setLocale=locale=>frame.locator('body').evaluate((_,language)=>{
      window.YoTripGlobe.receive({bridgeVersion:1,event:'setMarkers',data:{locale:language,cityDetail:true}});
    },locale);
    await setLocale('en');
    const setAltitude = altitude => frame.locator('body').evaluate((_, next) => {
      window.YoTripGlobe.receive({ bridgeVersion: 1, event: 'restoreCamera', data: next });
    }, { ...pose, altitude });
    await setAltitude(.60);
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

    await setAltitude(.62);
    await credits.waitFor({ state: 'hidden' });
    await setAltitude(pose.altitude);
    await credits.waitFor();
    assert.equal(requests.length, 9, 're-entering the same view reuses decoded tiles');
    await setLocale('zh');
    await frame.getByText('测试城市',{exact:true}).waitFor();
    assert.equal(await frame.getByText('Loading Test City',{exact:true}).count(),0);
    const centerKey=center.replace(/^\//,'').replace(/\.pbf$/,'');
    await page.waitForFunction(async key=>{
      const {indexedDB}=document.querySelector('.globe-frame').contentWindow;
      return new Promise(resolve=>{
        const open=indexedDB.open('ourworld-city-tiles',1);
        open.onsuccess=()=>{
          const db=open.result;
          const transaction=db.transaction('tiles','readwrite');
          const store=transaction.objectStore('tiles');
          const read=store.get(key);
          let hasDecoded=false;
          read.onsuccess=()=>{
            hasDecoded=Boolean(read.result?.decoded);
            // Leave the parsed labels and geometry as the only source for the warmed center tile.
            if(hasDecoded)store.put({...read.result,bytes:new ArrayBuffer(0)});
          };
          transaction.oncomplete=()=>{db.close();resolve(hasDecoded);};
          transaction.onabort=()=>{db.close();resolve(false);};
        };
        open.onerror=()=>resolve(false);
      });
    },centerKey);
    holdManifest=true;
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('[data-entrance="settled"]').waitFor({timeout:40000});
    assert.equal(await mapLabels.count(),0,'the overview stays free of default labels after reloading');
    await setLocale('zh');
    // Load the renderer chunk, then disconnect while its optional tile source is pending.
    const preparing=page.waitForRequest('https://tiles.openfreemap.org/backup_planet');
    await setAltitude(.60);
    await preparing;
    await context.setOffline(true);
    await page.waitForFunction(()=>!document.querySelector('.globe-frame').contentWindow.navigator.onLine);
    await setAltitude(pose.altitude);
    await frame.getByText('测试城市',{exact:true}).waitFor();
    await credits.waitFor();
    assert.equal(requests.length,9,'a reload retrieves previously seen tiles before the tile source responds');
    await setLocale('en');
    await setAltitude(.17);
    await page.waitForTimeout(500);
    assert.equal(manifestRequests,2,'no new source request while offline');
    assert.equal(requests.length,9,'uncached tiles do not trigger requests while offline');
    assert.equal(centerRetries,0);
    allowReloadManifest.resolve();
    await context.setOffline(false);
    await frame.getByText('Retry Test City',{exact:true}).waitFor();
    assert.equal(manifestRequests,3,'reconnection restarts the interrupted source without a camera change');
    assert.equal(centerRetries,2,'a failed central tile retries while the camera is stationary');
    await setLocale('zh');
    console.log('globe-map-loading: progressive textures, early source prep, center-first rendering and decoded tile reuse passed');

    const coverageView=altitude=>frame.locator('body').evaluate((_,data)=>
      window.YoTripGlobe.receive({bridgeVersion:1,event:'restoreCamera',data}),{...coveragePose,altitude});
    await setLocale('en');
    await coverageView(.1);
    await frame.getByText('Close Coverage',{exact:true}).waitFor();
    await coverageView(.20);
    await byDeadline(wideEdgeStarted.promise,'zooming out requests the visible row beyond the center neighborhood');
    assert.equal(await frame.getByText('Wide Coverage',{exact:true}).count(),0,
      'the wider view waits for a visible edge tile');
    await frame.getByText('Close Coverage',{exact:true}).waitFor();
    allowWideEdge.resolve();
    await frame.getByText('Wide Coverage',{exact:true}).waitFor();
    await byDeadline(wideEdgeRecovered.promise,'a still-visible edge tile recovers after repeated temporary failures');
    assert.equal(wideEdgeAttempts,4);
    console.log('globe-map-loading: wider levels load fully and recover from temporary edge failures');
    await setLocale('zh');
    assert.equal(await frame.getByText('中国',{exact:true}).count(),0,'an unlocked country stays unlabeled at regional zoom');
    await frame.locator('body').evaluate(()=>{
      window.YoTripGlobe.receive({bridgeVersion:1,event:'setMarkers',data:{cityDetail:true,locale:'zh',places:[{
        id:'fixture-china',kind:'country',name:{zh:'中国',en:'China'},lat:35,lng:104,
      }]}});
    });
    const countryTapEvents=await frame.locator('body').evaluate(async()=>{
      const events=[];
      window.AndroidGlobe={postMessage:json=>events.push(JSON.parse(json))};
      const send=(event,data={})=>window.YoTripGlobe.receive({bridgeVersion:1,event,data});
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
    assert.deepEqual(countryTapEvents.unlockedClose,['cityAreaTapped'],'a near land tap looks up a city boundary without selecting a country');
    assert(countryTapEvents.firstCountryTap.includes('cameraChanged')&&!countryTapEvents.firstCountryTap.includes('placeSelected'),'country selection still starts with a lock at wider zoom');
    assert.deepEqual(countryTapEvents.lockedClose,['cityAreaTapped'],'a near background tap looks up cities without clearing the country lock');
    assert(countryTapEvents.afterZoomOut.includes('placeSelected'),'zooming out preserves the lock so the next tap opens the country');
    assert.equal(countryTapEvents.lockedName,'中国','the locked country uses its localized map label');
    assert.equal(countryTapEvents.chinaNames,1,'only the locked country name appears');
    assert.equal(countryTapEvents.lockedOpacity,'1','the locked label stays legible in the focused view');
    assert.equal(countryTapEvents.lockedSize,'17px','the locked country label uses the smaller size');

  } finally {
    allowEdges.resolve();
    allowMain.resolve();
    allowUpgrades.resolve();
    allowReloadManifest.resolve();
    allowWideEdge.resolve();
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
  const bathEdgeRequested=started();
  let bathEdgeRequests=0;
  const bathPose={lat:51.38,lng:-2.36};
  const bath=cityFixture(7,'Bath Coverage',false,bathPose);
  const regionalLevels=new Set();
  const city={...pose,lng:pose.lng+.08,id:'city-tokyo',kind:'city',name:{zh:'目录城市',en:'Catalog Test City'},
    aliases:['Loading Test City'],description:{zh:'',en:''},country:'Japan',image:''};
  try{
    await mobile.route('**/api/v1/**',route=>{
      const url=new URL(route.request().url());
      if(url.pathname.startsWith('/api/v1/users/'))return route.fulfill({status:404,json:{message:'No fixture profile'}});
      if(url.pathname==='/api/v1/places/city-tokyo')return route.fulfill({json:city});
      return route.fulfill({json:{items:url.searchParams.get('kind')==='city'?[city]:[]}});
    });
    await mobile.route('**/city-boundaries/tokyo.geojson',route=>route.fulfill({json:{
      type:'Feature',
      properties:{source:'Boundary fixture',sourceUrl:'https://example.com/source',license:'Fixture',licenseUrl:'https://example.com/license'},
      geometry:{type:'Polygon',coordinates:[[[139.45,35.45],[140.12,35.45],[140.12,35.87],[139.45,35.87],[139.45,35.45]]]},
    }}));
    await mobile.route('**/globe/assets/city-tile-worker-*.js',route=>{
      workerRequested.resolve();
      return route.continue();
    });
    await mobile.route('https://tiles.openfreemap.org/backup_planet',route=>route.fulfill({
      json:{tiles:['https://tiles.openfreemap.org/touch-fixture/{z}/{x}/{y}.pbf']},
    }));
    await mobile.route('https://tiles.openfreemap.org/touch-fixture/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path.endsWith('/7/63/45.pbf')){
        bathEdgeRequests++;
        bathEdgeRequested.resolve();
      }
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
      const fixture=path.endsWith(bath.center)?bath:cityFixture(z,z===10?'Close-up Test City':undefined,true);
      await route.fulfill({body:path.endsWith(fixture.center)?fixture.tile:Buffer.alloc(0)});
    });
    await mobile.addInitScript(()=>{
      localStorage.setItem('ourworld.locale','en');
      window.lastGlobePose=null;
      window.addEventListener('message',event=>{
        if(event.data?.event==='cameraChanged'){
          window.lastGlobePose=event.data.data;
          if(event.data.data?.cityAreaActive===false)window.lastCityUnlockPose=event.data.data;
        }
      });
    });
    const phone=await mobile.newPage();
    await phone.goto(base,{waitUntil:'domcontentloaded'});
    await phone.locator('[data-entrance="settled"]').waitFor({timeout:40000});
    const earth=phone.locator('.globe-frame');
    const globe=earth.contentFrame();
    const placeCamera=altitude=>globe.locator('body').evaluate((_,next)=>{
      window.YoTripGlobe.receive({bridgeVersion:1,event:'restoreCamera',data:next});
    },{...pose,altitude});
    await placeCamera(.96);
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
    await placeCamera(.83);
    allowRegionalTiles.resolve();
    const regionalLabel=globe.getByText('Loading Test City',{exact:true});
    await regionalLabel.waitFor();
    assert.equal(await regionalLabel.getAttribute('data-kind'),'capital');
    const majorCity=globe.getByText('Major Test City',{exact:true});
    assert.equal(await majorCity.count(),0,'capitals precede other major cities');
    await placeCamera(.71);
    await majorCity.waitFor();
    assert.equal(await majorCity.getAttribute('data-kind'),'city');
    assert.equal(await globe.getByText('Secondary Test City',{exact:true}).count(),0,'initial regional scale keeps secondary cities hidden');
    assert(regionalLevels.has(5)||regionalLevels.has(6),'the pinch starts at regional tile levels');
    const canvas=globe.locator('#globe canvas').first();
    const pixelCount=()=>canvas.evaluate(element=>element.width*element.height);
    const overviewPixels=await pixelCount();
    assert(overviewPixels<=725000,'a high-density phone stays inside its overview render budget');
    await placeCamera(.63);
    const wideZoomChange=await pinchIn(.63);
    assert(wideZoomChange>.025&&wideZoomChange<.13,'the same two-finger spread stays at a wider zoom');

    await placeCamera(.16);
    await byDeadline(sharperTileRequested.promise,'the renderer requests sharper tiles as zoom increases');
    await regionalLabel.waitFor();
    assert.equal(await phone.getByRole('dialog',{name:'城市地图'}).count(),0);
    allowSharperTiles.resolve();
    const secondaryCity=globe.getByText('Secondary Test City',{exact:true});
    const lowerRankedCity=globe.getByText('Lower Ranked Test City',{exact:true});
    await secondaryCity.waitFor();
    await lowerRankedCity.waitFor();
    const opacityOf=label=>label.evaluate(element=>Number(getComputedStyle(element).opacity));
    assert(await opacityOf(lowerRankedCity)<await opacityOf(secondaryCity),'lower priority labels fade before nearby major labels');
    const regionalOpacity=()=>secondaryCity.evaluate(label=>Number(getComputedStyle(label).opacity));
    const closerOpacity=await regionalOpacity();
    await placeCamera(.185);
    await phone.waitForFunction(closer=>{
      const doc=document.querySelector('.globe-frame').contentDocument;
      const opacity=Number(doc.querySelector('#globe').style.getPropertyValue('--map-label-regional'));
      return opacity>0&&opacity<closer;
    },closerOpacity);
    assert(await regionalOpacity()<closerOpacity,'secondary city labels fade as the view zooms out within the same tile level');
    await placeCamera(.22);
    await lowerRankedCity.waitFor({state:'hidden'});
    await secondaryCity.waitFor();
    const bathCamera=altitude=>globe.locator('body').evaluate((_,data)=>
      window.YoTripGlobe.receive({bridgeVersion:1,event:'restoreCamera',data}),{...bathPose,altitude});
    await bathCamera(.11);
    await globe.getByText('Bath Coverage',{exact:true}).waitFor();
    assert.equal(bathEdgeRequests,0,'the wider edge is outside the close view');
    await touch('touchStart',54);
    try{
      await bathCamera(.165);
      await byDeadline(bathEdgeRequested.promise,'newly visible tiles at the same zoom level start while the pinch is active',6000);
    }finally{await touch('touchEnd',0);}
    await placeCamera(.22);
    await regionalLabel.waitFor();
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
    await placeCamera(.71);
    const catalogCity=globe.getByRole('button',{name:'Loading Test City',exact:true});
    const tapCity=label=>label.tap({force:true});
    await tapCity(catalogCity);
    await globe.locator('#city-boundary-credit').waitFor();
    await phone.waitForFunction(({lat,lng})=>window.lastGlobePose&&
      Math.abs(window.lastGlobePose.lat-lat)<.005&&Math.abs(window.lastGlobePose.lng-lng)<.005,{lat:city.lat,lng:city.lng});
    assert.equal(await phone.getByRole('dialog',{name:city.name.en}).count(),0);
    const lockedPose=await phone.evaluate(()=>window.lastGlobePose);
    await phone.evaluate(()=>{window.lastCityUnlockPose=null;});
    await phone.touchscreen.tap(box.x+box.width*.25,box.y+box.height*.72);
    await globe.locator('#city-boundary-credit').waitFor({state:'hidden'});
    await phone.waitForFunction(()=>window.lastCityUnlockPose);
    const unlockedPose=await phone.evaluate(()=>window.lastCityUnlockPose);
    for(const coordinate of ['lat','lng','altitude'])
      assert(Math.abs(unlockedPose[coordinate]-lockedPose[coordinate])<.001,'unlocking keeps the current viewport');
    await placeCamera(.71);
    await tapCity(catalogCity);
    await globe.locator('#city-boundary-credit').waitFor();
    const lockedCity=globe.locator('button.city-marker:not(.city-map-label)[data-map-city="city-tokyo"]');
    assert.equal(await lockedCity.textContent(),'Loading Test City','the locked city keeps the map name');
    await tapCity(lockedCity);
    await phone.getByRole('dialog',{name:city.name.en,exact:true}).waitFor();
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

function cityFixture(z,name='Loading Test City',withSecondary=false,point=pose){
  const size = 2 ** z;
  const x = (point.lng + 180) / 360 * size;
  const y = (1 - Math.asinh(Math.tan(point.lat * Math.PI / 180)) / Math.PI) / 2 * size;
  const center = `/${z}/${Math.floor(x)}/${Math.floor(y)}.pbf`;
  const exercise = new PbfWriter();
  exercise.writeMessage(3, (_, layer) => {
    layer.writeStringField(1, 'place');
    layer.writeMessage(2, (_, feature) => {
      feature.writePackedVarint(2, [0,0,1,1,2,2]);
      feature.writeVarintField(3, 1);
      feature.writePackedVarint(4, [9, Math.round((x % 1) * 4096) * 2, Math.round((y % 1) * 4096) * 2]);
    }, null);
    if(withSecondary){
      layer.writeMessage(2,(_,feature)=>{
        feature.writePackedVarint(2,[0,3,1,1,3,4]);
        feature.writeVarintField(3,1);
        feature.writePackedVarint(4,[9,Math.round((x%1+.42)*4096)*2,Math.round((y%1)*4096)*2]);
      },null);
      layer.writeMessage(2,(_,feature)=>{
        feature.writePackedVarint(2,[0,5,1,1,3,6]);
        feature.writeVarintField(3,1);
        feature.writePackedVarint(4,[9,Math.round((x%1)*4096)*2,Math.round((y%1+.35)*4096)*2]);
      },null);
      layer.writeMessage(2,(_,feature)=>{
        feature.writePackedVarint(2,[0,7,1,1,3,8]);
        feature.writeVarintField(3,1);
        const offset=Math.round((x%1-.42)*4096);
        feature.writePackedVarint(4,[9,offset>=0?2*offset:-2*offset-1,Math.round((y%1)*4096)*2]);
      },null);
    }
    for (const key of withSecondary?['name','class','capital','rank']:['name','class','name:zh-Hans']) layer.writeStringField(3, key);
    for (const value of withSecondary?[name,'city','2','Secondary Test City','6','Major Test City','4','Lower Ranked Test City','8']:[name,'city','测试城市']) {
      layer.writeMessage(4, (label, field) => field.writeStringField(1, label), value);
    }
    layer.writeVarintField(5, 4096);
    layer.writeVarintField(15, 2);
  }, null);
  return {center, tile: Buffer.from(exercise.finish())};
}
