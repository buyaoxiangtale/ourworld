import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188',out=resolve('artifacts/country-cities');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']});
const checks=[],errors=[];const check=(value,label)=>{assert(value,label);checks.push(label);};
const country={id:'country-france',kind:'country',country:'France',name:{zh:'法国',en:'France'},lat:46,lng:2,image:'/api/v1/fixture/france.svg',description:{zh:'法国的旅行，从城市街巷开始。\n\n留一点时间，发现日常的风景。',en:'Discover the streets of France.\n\nLeave time for everyday life.'}};
const imageCredit={title:{zh:'圣米歇尔山',en:'Mont-Saint-Michel'},author:'Photo fixture',source:'https://example.com/photo',license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0'};
const cities=[['paris','巴黎','Paris'],['lyon','里昂','Lyon'],['nice','尼斯','Nice']].map(([id,zh,en])=>({...country,id:`city-${id}`,kind:'city',parentId:country.id,name:{zh,en},image:`/api/v1/fixture/${id}.svg`,description:{zh:`在${zh}的街头，发现建筑、美食与当地人的日常。`,en:`Discover architecture, food and everyday life in ${en}.`}}));
let currentPage;
try{
 for(const width of [390,1280]){
  let mode='many',fail=false,cityRequests=0;
  const savedIds=new Set(['city-paris']);
  const user={id:'city-browser-fixture',name:'城市测试',avatar:'',bio:'',verified:true,role:'user',cityIds:[],tags:[]};
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:true,locale:'zh-CN'});
  await context.addInitScript(user=>{
   localStorage.setItem('ourworld.locale','zh');
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
  },user);
  await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body>Globe<script>window.__commands=[];window.YoTripGlobe={ready:true,receive:command=>window.__commands.push(command)};addEventListener("message",e=>{if(e.data?.bridgeVersion===1)window.__commands.push(e.data)});setTimeout(()=>parent.postMessage({bridgeVersion:1,event:"rendererReady",data:{texturesReady:true}},location.origin),30)</script>'}));
  await context.route('**/api/v1/**',route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   if(path==='/api/v1/me')return route.fulfill({json:user});
   if(path==='/api/v1/favorites')return route.fulfill({json:{items:cities.filter(city=>savedIds.has(city.id))}});
   if(path.startsWith('/api/v1/favorites/')){
    const cityId=path.split('/').at(-1);
    if(route.request().method()==='PUT')savedIds.add(cityId);
    if(route.request().method()==='DELETE')savedIds.delete(cityId);
    return route.fulfill({json:{ok:true}});
   }
   if(path.startsWith('/api/v1/fixture/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect width="700" height="500" fill="#294969"/><circle cx="500" cy="130" r="70" fill="#dfb76a"/><path d="M0 400V200H80V300H160V160H240V230H320V90H350V230H400V300H480V250H600V180H700V500H0" fill="#172840"/></svg>'});
   if(path===`/api/v1/users/${user.id}`)return route.fulfill({json:{user,layout:null,places:[],posts:[]}});
   if(path.startsWith('/api/v1/users/'))return route.fulfill({status:404,json:{message:'No demo fixture'}});
   if(path==='/api/v1/places'){
    if(url.searchParams.has('parentId')){cityRequests++;if(fail){fail=false;return route.fulfill({status:503,json:{message:'城市暂时无法加载'}});}return route.fulfill({json:{items:mode==='empty'?[]:mode==='single'?cities.slice(0,1):[...cities].reverse()}});}
    return route.fulfill({json:{items:url.searchParams.get('kind')==='country'?[country]:cities}});
   }
   if(path.startsWith('/api/v1/places/')){
    const place=[country,...cities].find(place=>path.endsWith('/'+place.id))||country;
    if(place.kind==='country')return route.fulfill({json:{...place,imageCredit}});
    const description=place.id==='city-lyon'?{...place.description,zh:(place.description.zh+'\n\n').repeat(24)}:place.description;
    return route.fulfill({json:{...place,description}});
   }
   return route.fulfill({json:{items:[]}});
  });
  const page=await context.newPage();currentPage=page;page.on('pageerror',error=>errors.push(error.message));await page.goto(base);
  const frame=page.frameLocator('.globe-frame');await frame.locator('body').waitFor();
  const chooseOnGlobe=place=>frame.locator('body').evaluate((_,place)=>parent.postMessage({bridgeVersion:1,event:'placeSelected',data:{place}},location.origin),place);
  const openCountry=async()=>{await chooseOnGlobe(country);await page.getByRole('dialog',{name:'法国',exact:true}).waitFor();};
  const cards=()=>page.getByRole('dialog',{name:'浏览城市',exact:true});
  const activeCard=()=>cards().locator('.country-city-card.is-active');
  const nav=page.getByRole('navigation',{name:'主导航'});
  const navigationBelow=async dialog=>{
   const panel=await dialog.boundingBox(),bar=await nav.boundingBox();
   return !!panel&&!!bar&&panel.y+panel.height<=bar.y+1&&await nav.getByRole('button').evaluateAll(buttons=>
    buttons.length===4&&buttons.every(button=>{
     const {x,y,width,height}=button.getBoundingClientRect();
     return button.contains(document.elementFromPoint(x+width/2,y+height/2));
    }));
  };
  const position=async index=>page.waitForFunction(value=>{
   const track=document.querySelector('.country-city-track'),card=track?.children[value-1];if(!track||!card)return false;
   const bounds=track.getBoundingClientRect(),city=card.getBoundingClientRect();
   return document.querySelector('.country-city-controls [aria-live]')?.textContent===`${value} / 3`&&Math.abs(city.x+city.width/2-bounds.x-bounds.width/2)<2;
  },index);
  const closeCards=async()=>{await cards().getByRole('button',{name:'返回国家信息',exact:true}).click();await page.locator('.country-cities-page').waitFor({state:'hidden'});await page.getByRole('dialog',{name:'法国',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();};
  await openCountry();const modal=page.getByRole('dialog',{name:'法国',exact:true}),modalBox=await modal.boundingBox();
  check(await modal.evaluate(el=>el.classList.contains('modal'))&&modalBox.y>0,`${width}: country information is a centered modal`);
  check(await navigationBelow(modal),`${width}: the country dialog leaves all four bottom tabs accessible`);
  check(await page.locator('.home-search').isHidden(),`${width}: the home search outline is hidden behind country information`);
  check(await modal.locator('.modal-footer').getByRole('button').count()===1,`${width}: country information has one footer action`);
  check(await modal.getByRole('button',{name:'切换语言'}).count()===0,`${width}: country information uses the interface language`);
  await modal.getByRole('img',{name:imageCredit.title.zh}).waitFor();
  check(await modal.getByRole('link').count()===0&&await modal.getByText(imageCredit.author,{exact:false}).count()===0,`${width}: photo credits stay out of the country dialog`);
  check(await modal.locator('.place-detail-description>p').count()===2&&await modal.locator('.place-result').count()===0,`${width}: modal shows country paragraphs without a city list`);
  check(cityRequests===0,`${width}: cities load only after entering the browser`);
  await modal.getByRole('button',{name:'浏览城市',exact:true}).click();await cards().waitFor();await cards().locator('.country-city-card').first().waitFor();
  check(await navigationBelow(cards())&&await cards().getAttribute('aria-modal')==='false',`${width}: the city browser stays above the usable bottom tabs`);
  assert.deepEqual(await cards().locator('.country-city-card h2').allTextContents(),['巴黎','尼斯','里昂','更多城市待解锁']);
  check(await cards().locator('.country-city-unlock').count()===1,`${width}: the ranked cities are followed by exactly one unlock card`);
  check(await cards().getByRole('button',{name:'上一座城市',exact:true}).isDisabled(),`${width}: previous control is disabled at the beginning`);
  check(await frame.locator('body').evaluate(()=>window.__commands.filter(command=>command.event==='setActive').at(-1)?.data.active===false),`${width}: globe is paused behind the country browser`);
  await page.screenshot({path:resolve(out,`cards-${width}.png`),animations:'disabled'});
  await cards().getByRole('button',{name:'下一座城市',exact:true}).click();await position(2);
  check(await cards().locator('.country-city-card.is-active h2').textContent()==='尼斯',`${width}: next control centers the next city`);
  await cards().locator('.country-city-track').focus();await page.keyboard.press('ArrowRight');await position(3);
  const endCard=cards().locator('.country-city-unlock.is-active');
  await page.keyboard.press('ArrowRight');
  await endCard.waitFor();
  await page.waitForFunction(()=>{const el=document.querySelector('.country-city-track');return el.scrollWidth-el.clientWidth-el.scrollLeft<2;});
  check(await cards().getByRole('button',{name:'更多城市待解锁',exact:true}).isDisabled(),`${width}: keyboard navigation stops at the unlock card`);
  check(await cards().locator('[aria-live]').textContent()==='已收录 3 座城市'&&await endCard.locator('.country-city-tools,.country-city-actions').count()===0,`${width}: the end card is excluded from real city totals and actions`);
  check(await navigationBelow(cards()),`${width}: the end card leaves the navigation accessible`);
  await page.screenshot({path:resolve(out,`unlock-${width}.png`),animations:'disabled'});
  await page.keyboard.press('ArrowLeft');await position(3);
  await activeCard().evaluate(card=>Promise.all(card.getAnimations().map(animation=>animation.finished)));
  const actions=activeCard().locator('.country-city-actions').getByRole('button');
  const tools=activeCard().getByRole('group',{name:'地图与收藏',exact:true});
  assert.deepEqual(await actions.allTextContents(),['寻觅当地人','城市手记']);
  assert.deepEqual(await tools.getByRole('button').allTextContents(),['','']);
  check(await actions.evaluateAll(([first,second])=>first.offsetTop===second.offsetTop&&first.offsetWidth===second.offsetWidth),`${width}: the two main actions share one equal-width row`);
  await activeCard().getByRole('heading',{name:'里昂',exact:true}).click();
  check(await cards().isVisible()&&await page.getByRole('dialog',{name:'里昂',exact:true}).count()===0,`${width}: tapping the city name leaves the carousel open`);
  await tools.getByRole('button',{name:'收藏城市',pressed:false}).click();
  await tools.getByRole('button',{name:'取消收藏',pressed:true}).waitFor();
  check(savedIds.has('city-lyon')&&savedIds.has('city-paris'),`${width}: saving the active city preserves other favorites`);
  const peopleRequest=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/v1/cities/city-lyon/people-feed');
  await activeCard().getByRole('button',{name:'寻觅当地人',exact:true}).click();
  await peopleRequest;
  const people=page.locator('.people-overlay');
  check(await people.getByRole('heading',{name:'里昂',exact:true}).isVisible(),`${width}: people open directly for the active city`);
  await people.getByRole('button',{name:'返回',exact:true}).click();await position(3);
  const storiesRequest=page.waitForRequest(request=>{
   const url=new URL(request.url());
   return url.pathname==='/api/v1/posts'&&url.searchParams.get('cityId')==='city-lyon';
  });
  await activeCard().getByRole('button',{name:'城市手记',exact:true}).click();
  await storiesRequest;
  const stories=page.locator('.community-feed');
  const communityTab=page.getByRole('button',{name:'社区',exact:true});
  const earthTab=page.getByRole('button',{name:'地球',exact:true});
  await stories.getByRole('heading',{name:'社区',exact:true}).waitFor();
  check(await communityTab.getAttribute('aria-current')==='page',`${width}: city stories open the Community tab`);
  check(await stories.getByRole('button',{name:'筛选地点：里昂',exact:true}).isVisible(),`${width}: Community starts with the active city selected`);
  await earthTab.click();await position(3);
  await tools.getByRole('button',{name:'取消收藏',pressed:true}).click();
  await tools.getByRole('button',{name:'收藏城市',pressed:false}).waitFor();
  check(!savedIds.has('city-lyon')&&savedIds.has('city-paris'),`${width}: removing one favorite leaves the current card and other favorites intact`);
  await tools.getByRole('button',{name:'在地图上查看',exact:true}).click();
  await cards().waitFor({state:'hidden'});
  await page.waitForFunction(()=>{
   const commands=document.querySelector('.globe-frame')?.contentWindow?.__commands;
   const lastFocus=commands?.filter(command=>command.event==='focusPlace').at(-1);
   return lastFocus?.data.place.id==='city-lyon'&&lastFocus.data.locateOnly===true;
  });
  check(await page.getByRole('dialog').count()===0,`${width}: the map opens at the active city without showing a details overlay`);
  await communityTab.click();
  await stories.getByRole('button',{name:'筛选地点：里昂',exact:true}).waitFor();
  await earthTab.click();
  await chooseOnGlobe(cities[1]);
  const city=page.getByRole('dialog',{name:'里昂',exact:true});await city.waitFor();check(await city.getByRole('button',{name:'寻觅当地人',exact:true}).isVisible(),`${width}: viewing a city from the map opens the existing city details`);
  const toolbar=city.locator('.place-detail-toolbar');
  check(await toolbar.getByRole('button').count()===1&&await toolbar.getByRole('button',{name:'返回地球',exact:true}).isVisible(),`${width}: the city detail toolbar has a single back control`);
  check(await city.getByRole('button',{name:'切换语言'}).count()===0,`${width}: city information uses the interface language`);
  await page.screenshot({path:resolve(out,`city-details-${width}.png`),animations:'disabled'});
  const cityBounds=await city.boundingBox(),appBounds=await page.locator('.mobile-app').boundingBox();
  check(Math.abs(cityBounds.y-appBounds.y)<3&&await navigationBelow(city),`${width}: city details fill the area above the usable bottom tabs`);
  check(await city.evaluate(el=>el.closest('.city-detail-layer').parentElement.classList.contains('mobile-app')),`${width}: city details are outside the carousel clipping container`);
  if(width===390){
   const description=city.locator('.place-detail-description');
   await description.locator('p').nth(23).waitFor({state:'attached'});
   check(await description.evaluate(el=>el.scrollHeight>el.clientHeight),`${width}: long city descriptions scroll inside their region`);
   const actions=await city.locator('.city-actions').boundingBox();
   check(actions.y+actions.height<=cityBounds.y+cityBounds.height,`${width}: city actions fit on the first screen`);
   const descriptionBounds=await description.boundingBox();
   check(actions.y-descriptionBounds.y-descriptionBounds.height<=16,`${width}: the city actions follow the description`);
   check(await city.locator('.city-actions>.button').evaluateAll(buttons=>buttons.every(button=>{
    const {x,y,width,height}=button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(x+width/2,y+height-2));
   })),`${width}: both city actions are fully exposed for tapping`);
   await description.evaluate(el=>{el.scrollTop=el.scrollHeight;});
   assert.deepEqual(await city.locator('.city-actions').boundingBox(),actions,`${width}: scrolling the description leaves actions in place`);
  }
  await communityTab.click();
  await city.waitFor({state:'hidden'});
  check(await city.isHidden()&&await communityTab.getAttribute('aria-current')==='page',`${width}: the bottom tabs switch sections while city details are open`);
  await earthTab.click();
  await city.waitFor();
  const detailStoriesRequest=page.waitForRequest(request=>{
   const url=new URL(request.url());
   return url.pathname==='/api/v1/posts'&&url.searchParams.get('cityId')==='city-lyon';
  });
  await city.getByRole('button',{name:'城市手记',exact:true}).click();
  await detailStoriesRequest;
  await stories.getByRole('button',{name:'筛选地点：里昂',exact:true}).waitFor();
  check(await communityTab.getAttribute('aria-current')==='page'&&await city.isHidden(),
   `${width}: city details open the same filtered Community tab`);
  await earthTab.click();
  await city.waitFor();
  await city.getByRole('button',{name:'返回地球',exact:true}).click();await city.waitFor({state:'hidden'});
  check(await page.locator('.bottom-nav').isVisible(),`${width}: returning from full-screen details restores navigation`);
  await openCountry();await page.getByRole('button',{name:'浏览城市',exact:true}).click();await position(1);
  await cards().evaluate(panel=>Promise.all(panel.getAnimations().map(animation=>animation.finished)));
  const track=cards().locator('.country-city-track'),box=await track.boundingBox(),cdp=await context.newCDPSession(page);
  const y=box.y+box.height*.3,start=box.x+box.width*.8,end=box.x+box.width*.2;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y}]});
  for(let i=1;i<=10;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start+(end-start)*i/10,y}]});await page.waitForTimeout(35);}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await position(2);
  check(true,`${width}: a native horizontal touch swipe changes cities`);
  await cards().getByRole('button',{name:'上一座城市',exact:true}).click();await position(1);
  await page.mouse.move(start,y);await page.mouse.down();await page.mouse.move(end,y,{steps:16});await page.mouse.up();await position(2);
  check(true,`${width}: desktop mouse dragging changes cities`);
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${width}: carousel causes no page overflow`);
  await closeCards();check(await page.getByRole('dialog').count()===0,`${width}: back returns to country information and close returns to the globe`);
  for(const variant of ['single','empty','error']){
   mode=variant==='error'?'many':variant;fail=variant==='error';await openCountry();await page.getByRole('button',{name:'浏览城市',exact:true}).click();await cards().waitFor();
   if(variant==='single'){
    await activeCard().waitFor();
    check(await cards().getByRole('button',{name:'上一座城市',exact:true}).isDisabled(),`${width}: one city starts at the beginning`);
    await cards().getByRole('button',{name:'更多城市待解锁',exact:true}).click();await endCard.waitFor();
    check(await cards().locator('[aria-live]').textContent()==='已收录 1 座城市',`${width}: one city still has an end card`);
    await cards().getByRole('button',{name:'上一座城市',exact:true}).click();
    await activeCard().getByRole('heading',{name:'巴黎'}).waitFor();
    check(await activeCard().getByRole('button',{name:'取消收藏',pressed:true}).isVisible(),`${width}: the pre-saved city displays its own bookmark state`);
   }
   if(variant==='empty'){await cards().getByText('这里的城市尚未收录',{exact:true}).waitFor();check(await cards().locator('.country-city-card').count()===0,`${width}: an empty country shows a useful empty state`);}
   if(variant==='error'){await cards().getByRole('alert').waitFor();await cards().getByRole('button',{name:'重试',exact:true}).click();await cards().locator('.country-city-card').first().waitFor();check(await cards().locator('.country-city-card').count()===4,`${width}: failed city loading can be retried`);}
   await closeCards();
  }
  await page.emulateMedia({reducedMotion:'reduce'});await openCountry();await page.getByRole('button',{name:'浏览城市',exact:true}).click();await cards().locator('.country-city-card').first().waitFor();await page.keyboard.press('Escape');await page.locator('.country-cities-page').waitFor({state:'hidden'});check(await page.locator('[data-slide-exiting]').count()===0,`${width}: reduced motion closes the browser without an exit overlay`);

  await page.getByRole('dialog',{name:'法国',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
  if(width===390)await page.setViewportSize({width:320,height:844});
  savedIds.add('city-nice');
  const savedCities=page.getByRole('dialog',{name:'收藏的城市',exact:true});
  const parisRow=savedCities.getByRole('button',{name:'查看巴黎详情',exact:true});
  await page.getByRole('button',{name:'我的',exact:true}).click();
  await page.getByRole('button',{name:'收藏的城市',exact:true}).click();
  await parisRow.waitFor();
  check(await savedCities.getByRole('button',{name:'取消收藏',exact:true}).count()===0,`${width}: saved cities offer navigation actions`);
  check(await savedCities.getByRole('listitem').evaluateAll(rows=>rows.every(row=>{
   const [details,map,...extra]=row.querySelectorAll('button');
   if(!details||!map||extra.length)return false;
   const a=details.getBoundingClientRect(),b=map.getBoundingClientRect();
   return a.height>=44&&b.width>=44&&b.height>=44&&a.right<=b.left&&b.right<=innerWidth
    &&Math.abs(b.right-row.getBoundingClientRect().right)<1;
  })),`${width}: a saved city is tappable with a separate full-size map button at the far right`);
  await parisRow.getByText('巴黎',{exact:true}).click();
  const savedCityDetails=page.getByRole('dialog',{name:'巴黎',exact:true});
  await savedCityDetails.getByRole('button',{name:'取消收藏',exact:true}).waitFor();
  await savedCities.waitFor({state:'hidden'});
  await savedCityDetails.getByRole('button',{name:'返回收藏城市',exact:true}).click();
  await savedCityDetails.waitFor({state:'hidden'});
  await parisRow.waitFor();
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='查看巴黎详情');
  check(await page.getByRole('button',{name:'我的',exact:true}).getAttribute('aria-current')==='page',`${width}: Back returns to saved cities and restores focus to the selected city`);
  await parisRow.click();
  await savedCityDetails.waitFor();
  await page.keyboard.press('Escape');
  await savedCities.waitFor();
  check(await savedCityDetails.isHidden()&&savedIds.has('city-paris'),`${width}: dismissing city details with Escape returns to saved cities and keeps the favorite`);
  await parisRow.click();
  await savedCityDetails.getByRole('button',{name:'取消收藏',exact:true}).click();
  await savedCityDetails.getByRole('button',{name:'收藏城市',exact:true}).waitFor();
  await savedCityDetails.getByRole('button',{name:'返回收藏城市',exact:true}).click();
  await savedCities.waitFor();
  await parisRow.waitFor({state:'detached'});
  check(!savedIds.has('city-paris'),`${width}: removing a favorite in details updates the saved list on return`);
  await savedCities.getByRole('button',{name:'在地图上查看尼斯',exact:true}).click();
  await savedCities.waitFor({state:'hidden'});
  await page.waitForFunction(()=>{
   const commands=document.querySelector('.globe-frame')?.contentWindow?.__commands;
   const focus=commands?.filter(command=>command.event==='focusPlace').at(-1);
   return focus?.data.place.id==='city-nice'&&focus.data.locateOnly===true;
  });
  check(await page.getByRole('dialog').count()===0&&savedIds.has('city-nice'),`${width}: opening on the map keeps the favorite`);
  const savedCityFeed=page.waitForRequest(request=>{
   const url=new URL(request.url());
   return url.pathname==='/api/v1/posts'&&url.searchParams.get('cityId')==='city-nice'&&!url.searchParams.has('countryId');
  });
  await communityTab.click();
  await savedCityFeed;
  await stories.getByRole('button',{name:'筛选地点：尼斯',exact:true}).waitFor();
  await context.close();
 }
 check(errors.length===0,`no browser errors: ${errors.join('; ')}`);
 await writeFile(resolve(out,'report.json'),JSON.stringify({passed:true,checks,errors},null,2));console.log(`country-cities: ${checks.length} checks passed`);
}catch(error){await currentPage?.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});await writeFile(resolve(out,'report.json'),JSON.stringify({passed:false,error:error.message,checks,errors},null,2));throw error;}finally{await browser.close();}
