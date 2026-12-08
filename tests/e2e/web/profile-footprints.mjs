import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,expect,webkit} from '@playwright/test';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await (process.env.YOTRIP_BROWSER==='webkit'?webkit.launch({executablePath:process.env.YOTRIP_WEBKIT_BINARY}):chromium.launch());
const city=(slug,zh,en,country,lat,lng)=>({id:`city-${slug}`,kind:'city',name:{zh,en},country:country.en,
 countryName:country,lat,lng,image:`/api/v1/fixture-photo/${slug}.jpg`,description:{zh:'',en:''}});
const cities=[
 city('paris','巴黎','Paris',{zh:'法国',en:'France'},48.86,2.35),
 city('tokyo','东京','Tokyo',{zh:'日本',en:'Japan'},35.68,139.69),
 city('rome','罗马','Rome',{zh:'意大利',en:'Italy'},41.90,12.49),
 city('shanghai','上海','Shanghai',{zh:'中国',en:'China'},31.23,121.47),
 city('sydney','悉尼','Sydney',{zh:'澳大利亚',en:'Australia'},-33.87,151.21),
 city('london','伦敦','London',{zh:'英国',en:'United Kingdom'},51.51,-0.13),
];
const countries=cities.map(place=>({id:`country-${place.id.slice(5)}`,kind:'country',country:place.country,name:place.countryName}));
const photos=new Map(await Promise.all(cities.map(async place=>[place.image,
 await readFile(new URL(`../../../apps/api/assets/photos/places/${place.id.slice(5)}.jpg`,import.meta.url))])));
const owner={id:'footprint-owner',name:'林予',verified:true,role:'user',accountType:'individual',providerStatus:'none',
 avatar:'',bio:'喜欢在旅途中散步。',tags:[],cityIds:[cities[3].id]};
const posts=cities.slice(0,3).map((place,index)=>({id:`footprint-story-${index}`,userId:owner.id,author:owner,cityId:place.id,
 title:['沿塞纳河散步','东京街角','罗马清晨'][index],body:'一段关于城市的手记。',images:[place.image],likes:0,createdAt:'2026-12-06T12:00:00Z'}));
const layout={schemaVersion:1,theme:'nocturne',accent:'#DBB473',blocks:[{id:'gallery',type:'gallery',span:2,size:'expanded',
 refs:cities.slice(0,5).map(place=>place.image),content:'ourworld:photo-wall:1:'+JSON.stringify({
  slogan:'把走过的路留在这里。',featuredPhotos:[cities[1].image],captions:[[cities[1].image,'东京的街角。']]
 })}]};

async function openFixture(width,desktop,guest,mode='mixed'){
 const context=await browser.newContext({viewport:{width,height:844},isMobile:!desktop,hasTouch:!desktop,reducedMotion:'reduce'});
 const storyCities=mode==='mixed'?cities.slice(0,3):[];
 const profilePosts=mode==='mixed'?posts.slice(0,1):[];
 const block=layout.blocks[0];
 const linked=[cities[0],cities[1],cities[0],cities[3],cities[4]];
 let profileLayout=mode==='mixed'||mode==='photo-rail'?{...layout,blocks:[{...block,photoCityIds:Object.fromEntries(block.refs.map((ref,index)=>[ref,linked[index].id]))}]}:
  mode==='photos'?{...layout,blocks:[{...block,refs:[cities[5].image]}]}:null;
 let draftLayout=profileLayout,revision=1,publishedRevision=1;
 let manual=['mixed','manual'].includes(mode)?[cities[3].id,cities[4].id]:[];
 const saves=[],journalQueries=[];
 let failSave=false;
 let uploadCount=0;
 await context.addInitScript(({owner,guest})=>{
  localStorage.setItem('ourworld.locale','zh');
  if(!guest){
   sessionStorage.setItem('ourworld.session',JSON.stringify({user:owner,accessToken:'fixture',refreshToken:'fixture'}));
   sessionStorage.setItem('ourworld.frontend.tab','profile');
  }
 },{owner,guest});
 await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 await context.route('**/globe/index.html*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><p id="current-city"></p><script>
  window.YoTripGlobe={ready:true};
  window.addEventListener('message',event=>{if(event.data.event==='focusPlace')document.querySelector('p').textContent=event.data.data.place.id;});
  parent.postMessage({bridgeVersion:1,event:'rendererReady'},location.origin);
 </script>`}));
 await context.route('**/api/v1/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname.replace('/api/v1','');
  if(photos.has(url.pathname))return route.fulfill({contentType:'image/jpeg',body:photos.get(url.pathname)});
  if(path==='/uploads'){
   const id=`footprint-upload-${++uploadCount}`;
   return route.fulfill({json:{id,url:`/api/v1/media/${id}`}});
  }
  if(path.startsWith('/media/footprint-upload-'))return route.fulfill({contentType:'image/jpeg',body:photos.get(cities[1].image)});
  const photoCityIds=profileLayout?.blocks.flatMap(block=>Object.values(block.photoCityIds??{}))??[];
  const grouped=[...new Set([...storyCities.map(city=>city.id),...manual.slice().reverse(),...photoCityIds])].map(id=>cities.find(place=>place.id===id));
  const footprints={photoCityBinding:true,cities:grouped.map((place,index)=>({city:place,countryName:place.countryName,storyCount:index<storyCities.length?1:0})),
   ...(guest?{}:{manualCityIds:manual})};
  if(path===`/users/${owner.id}`)return route.fulfill({json:{user:owner,places:cities,posts:profilePosts,layout:profileLayout,footprints,
   ...(!guest&&{storyStats:{cityCount:storyCities.length,storyCount:storyCities.length}})}});
  if(path==='/me')return route.fulfill({json:owner});
  if(path==='/profile/draft'){
   if(route.request().method()==='PUT'){
    const input=route.request().postDataJSON();
    assert.equal(input.revision,revision);
    draftLayout=input.layout;
    revision++;
   }
   return route.fulfill({json:{revision,publishedRevision,layout:draftLayout}});
  }
  if(path==='/profile/publish'){
   assert.equal(route.request().postDataJSON().revision,revision);
   profileLayout=draftLayout;
   publishedRevision=revision;
   return route.fulfill({json:{revision,publishedRevision,layout:profileLayout}});
  }
  if(path==='/me/footprint-cities'){
   const {cityIds}=route.request().postDataJSON();
   if(failSave){failSave=false;return route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE',message:'Unavailable'}});}
   saves.push(cityIds);manual=cityIds;
   return route.fulfill({json:{cityIds}});
  }
  if(path==='/places')return route.fulfill({json:{items:url.searchParams.get('kind')==='city'?cities:countries,nextOffset:null}});
  if(path==='/posts'){
   const cityId=url.searchParams.get('cityId');
   if(cityId)journalQueries.push({cityId,userId:url.searchParams.get('userId')});
   return route.fulfill({json:{items:posts.filter(post=>!cityId||post.cityId===cityId),nextCursor:null}});
  }
  return route.fulfill({json:posts.find(post=>path===`/posts/${post.id}`)??{items:[]}});
 });
 const page=await context.newPage();
 await page.goto(base+(guest?`/?story=${posts[0].id}`:''));
 return {page,context,saves,journalQueries,failNextSave:()=>{failSave=true;}};
}

try{
 for(const [width,desktop] of [[390,false],[1280,true]]){
  const {page,context,saves,journalQueries,failNextSave}=await openFixture(width,desktop,false);
  const section=page.getByRole('region',{name:'我的足迹',exact:true});
  const rows=section.locator('.footprint-city-list li');
  await expect(rows).toHaveCount(2);
  await expect(section.locator('.footprint-photo-rail')).toHaveCount(0);
  await expect(section.locator('.photo-wall-header .footprint-summary')).toHaveText('5 座城市 · 3 篇手记 · 5 个瞬间');
  await expect(section.getByText('把走过的路留在这里。',{exact:true})).toHaveCount(0);
  await expect(section.locator('.footprint-album')).toHaveCount(0);
  const parisPhotos=rows.nth(0).getByRole('group',{name:'巴黎的足迹照片',exact:true});
  await expect(parisPhotos.getByRole('button')).toHaveCount(2);
  await expect(rows.nth(1).getByRole('button',{name:'查看东京的足迹照片 1',exact:true})).toBeVisible();
  assert(await parisPhotos.evaluate(group=>group.getBoundingClientRect().top>=group.previousElementSibling.getBoundingClientRect().bottom),
   'City photos are rendered beneath the city summary');
  await expect(page.locator('.profile-journey-stats dd')).toHaveText(['5','3']);
  assert(await section.evaluate(element=>element.clientHeight<=390&&element.scrollWidth<=element.clientWidth),'The compact footprint preview fits the app frame');
  if(!desktop&&process.env.YOTRIP_FOOTPRINT_SCREENSHOT)await section.screenshot({path:process.env.YOTRIP_FOOTPRINT_SCREENSHOT,animations:'disabled'});
  const expand=section.getByRole('button',{name:'查看全部 5 座城市',exact:true});
  await expand.click();
  await expect(rows).toHaveCount(5);
  await section.getByRole('button',{name:'收起城市',exact:true}).click();
  await expect(rows).toHaveCount(2);
  await expand.click();
  const paris=section.getByRole('button',{name:'查看巴黎的手记',exact:true});
  await expect(paris).toHaveText('查看手记');
  await expect(section.getByRole('button',{name:'查看悉尼的手记',exact:true})).toHaveCount(0);
  await paris.click();
  const journal=page.getByRole('dialog',{name:'巴黎的手记',exact:true});
  await expect(journal.getByText(posts[0].title,{exact:true})).toBeVisible();
  await expect(journal.getByText(posts[1].title,{exact:true})).toHaveCount(0);
  assert.deepEqual(journalQueries[0],{cityId:cities[0].id,userId:owner.id});
  await journal.getByRole('button',{name:'返回',exact:true}).click();
  await expect(paris).toBeFocused();
  const photo=parisPhotos.getByRole('button',{name:'查看巴黎的足迹照片 2',exact:true});
  await photo.click();
  const album=page.getByRole('dialog',{name:'巴黎的足迹照片',exact:true});
  await expect(album.getByRole('status')).toHaveText('2 / 2');
  await album.getByRole('button',{name:'上一张',exact:true}).click();
  await expect(album.getByRole('status')).toHaveText('1 / 2');
  await album.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(photo).toBeFocused();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  const edit=section.getByRole('button',{name:'编辑我的足迹',exact:true});
  await edit.click();
  const editor=page.getByRole('dialog',{name:'编辑我的足迹',exact:true});
  const albums=editor.getByRole('combobox',{name:'足迹城市',exact:true});
  const editingPhotos=editor.locator('.footprint-editor-album article');
  await expect(albums).toHaveValue(cities[0].id);
  await expect(editingPhotos).toHaveCount(2);
  await albums.selectOption(cities[1].id);
  await expect(editingPhotos).toHaveCount(1);
  await expect(editingPhotos.getByRole('textbox')).toHaveValue('东京的街角。');
  await editor.getByRole('button',{name:'返回',exact:true}).click();
  await expect(edit).toBeFocused();
  const manage=section.getByRole('button',{name:'管理足迹城市',exact:true});
  await manage.click();
  const picker=page.getByRole('dialog',{name:'管理足迹城市',exact:true});
  await expect(picker.getByText(/公开展示/)).toBeVisible();
  await picker.getByRole('checkbox',{name:'悉尼 · 澳大利亚'}).click();
  await picker.getByRole('searchbox').fill('London');
  await picker.getByRole('checkbox',{name:'伦敦 · 英国'}).click();
  const save=picker.getByRole('button',{name:'保存所选城市（2）',exact:true});
  failNextSave();
  await save.click();
  await expect(picker.getByRole('alert')).toBeVisible();
  await expect(picker.getByRole('checkbox',{name:'伦敦 · 英国'})).toHaveAttribute('aria-checked','true');
  await save.click();
  await expect(picker).toBeHidden();
  await expect(manage).toBeFocused();
  assert.deepEqual(saves,[[cities[3].id,cities[5].id]]);
  await expect(rows).toContainText(['巴黎','东京','罗马','伦敦','上海','悉尼']);
  await expect(section.locator('.footprint-summary')).toHaveText('6 座城市 · 3 篇手记 · 5 个瞬间');
  await section.getByRole('button',{name:'在地图上查看伦敦',exact:true}).click();
  await expect(page.locator('.bottom-nav [data-tab="earth"]')).toHaveAttribute('aria-current','page');
  await expect(page.frameLocator('iframe[src^="/globe/"]').locator('#current-city')).toHaveText(cities[5].id);
  await context.close();
 }
 const {page,context,journalQueries}=await openFixture(390,false,true);
 await page.locator('.story-detail-modal .story-author').click();
 const visitor=page.getByRole('dialog',{name:'个人主页',exact:true});
 const footprints=visitor.getByRole('region',{name:'旅行足迹',exact:true});
 await expect(footprints.locator('.photo-wall-header .footprint-summary')).toHaveText('5 座城市 · 3 篇手记 · 5 个瞬间');
 await expect(footprints.getByText('把走过的路留在这里。',{exact:true})).toHaveCount(0);
 await expect(footprints.getByRole('button',{name:'管理足迹城市',exact:true})).toHaveCount(0);
 await footprints.getByRole('button',{name:'查看东京的足迹照片 1',exact:true}).click();
 const tokyoAlbum=page.getByRole('dialog',{name:'东京的足迹照片',exact:true});
 await expect(tokyoAlbum.getByText('东京的街角。',{exact:true})).toBeVisible();
 await tokyoAlbum.getByRole('button',{name:'关闭',exact:true}).click();
 const tokyoStories=footprints.getByRole('button',{name:'查看东京的手记',exact:true});
 await tokyoStories.click();
 const journal=page.getByRole('dialog',{name:'东京的手记',exact:true});
 await expect(journal.getByText(posts[1].title,{exact:true})).toBeVisible();
 assert.deepEqual(journalQueries[0],{cityId:cities[1].id,userId:owner.id});
 await journal.getByRole('button',{name:'返回',exact:true}).click();
 await expect(tokyoStories).toBeFocused();
 await context.close();
 for(const [width,desktop,guest] of [[390,false,false],[1280,true,false],[390,false,true]]){
  const {page,context}=await openFixture(width,desktop,guest,'photo-rail');
  if(guest)await page.locator('.story-detail-modal .story-author').click();
  const section=page.getByRole('region',{name:guest?'旅行足迹':'我的足迹',exact:true});
  const rail=section.getByRole('region',{name:'足迹照片',exact:true});
  const summary=section.getByText('4 座城市 · 0 篇手记 · 5 个瞬间',{exact:true});
  await expect(summary).toBeVisible();
  assert(await summary.evaluate(element=>{
   const title=element.previousElementSibling.getBoundingClientRect();
   const detail=element.getBoundingClientRect();
   return detail.left>=title.right && Math.abs((detail.top+detail.bottom-title.top-title.bottom)/2)<1;
  }));
  await expect(section.locator('.footprint-city-list')).toHaveCount(0);
  await expect(rail.locator('.footprint-rail-location')).toHaveText([
   '法国 · 巴黎','日本 · 东京','法国 · 巴黎','中国 · 上海','澳大利亚 · 悉尼',
  ]);
  await expect(rail.getByRole('button',{name:'上传照片',exact:true})).toHaveCount(0);
  assert(await rail.evaluate(track=>track.scrollWidth>track.clientWidth&&track.getBoundingClientRect().right<=track.parentElement.getBoundingClientRect().right));
  if(!desktop&&process.env.YOTRIP_PHOTO_RAIL_SCREENSHOT)await section.screenshot({path:process.env.YOTRIP_PHOTO_RAIL_SCREENSHOT,animations:'disabled'});
  if(desktop||process.env.YOTRIP_BROWSER==='webkit'){
   await rail.press('ArrowRight');
  }else{
   await rail.scrollIntoViewIfNeeded();
   const box=await rail.boundingBox(),touch=await context.newCDPSession(page);
   const send=(type,step)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:step===undefined?[]:
    [{x:box.x+box.width*(.85-step*.062),y:box.y+box.height*.4}]});
   await send('touchStart',0);
   for(let step=1;step<=10;step++)await send('touchMove',step);
   await send('touchEnd');
   await touch.detach();
  }
  await expect.poll(()=>rail.evaluate(track=>track.scrollLeft)).toBeGreaterThan(0);
  const photo=rail.getByRole('button',{name:'查看东京的足迹照片 2',exact:true});
  await photo.click();
  const viewer=page.getByRole('dialog',{name:'足迹照片',exact:true});
  await expect(viewer.getByRole('status')).toHaveText('2 / 5');
  await expect(viewer.getByText('东京的街角。',{exact:true})).toBeVisible();
  await viewer.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(photo).toBeFocused();
  if(guest){
   await context.close();
   continue;
  }
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  await expect(section.getByRole('button',{name:'管理足迹城市',exact:true})).toBeVisible();
  await rail.getByRole('button',{name:'上传照片',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'编辑我的足迹',exact:true});
  await expect(editor.getByRole('combobox',{name:'足迹城市'})).toHaveValue(cities[0].id);
  await editor.getByRole('button',{name:'返回',exact:true}).click();
  await rail.getByRole('button',{name:'在地图上查看日本 · 东京',exact:true}).click();
  await expect(page.frameLocator('iframe[src^="/globe/"]').locator('#current-city')).toHaveText(cities[1].id);
  await context.close();
 }
 for(const [mode,width,desktop] of [['manual',390,false],['photos',390,false],['photos',1280,true],['empty',390,false]]){
  const {page,context}=await openFixture(width,desktop,false,mode);
  const section=page.getByRole('region',{name:'我的足迹',exact:true});
  await expect(page.locator('.profile-journey-stats dd')).toHaveText([mode==='manual'?'2':'0','0']);
  await expect(section).toHaveCount(mode==='manual'?1:0);
  await expect(section.locator('.footprint-city-list li')).toHaveCount(mode==='manual'?2:0);
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  await expect(section.locator('.footprint-summary')).toHaveText(mode==='manual'?'2 座城市 · 0 篇手记 · 0 个瞬间':'0 座城市 · 0 篇手记 · 0 个瞬间');
  await expect(section.getByRole('button',{name:'管理足迹城市',exact:true})).toBeVisible();
  if(mode==='manual'||mode==='empty'){
   await section.getByRole('button',{name:'编辑我的足迹',exact:true}).click();
   const editor=page.getByRole('dialog',{name:'编辑我的足迹',exact:true});
   const albums=editor.getByRole('combobox',{name:'足迹城市',exact:true});
   const upload=editor.getByRole('button',{name:'添加照片',exact:true});
   if(mode==='manual'){
    await expect(albums).toHaveValue(cities[4].id);
    await expect(upload).toBeVisible();
   }else{
    await expect(editor.getByRole('button',{name:'选择城市',exact:true})).toBeVisible();
    await expect(albums).toHaveCount(0);
    await expect(upload).toHaveCount(0);
   }
  }
  if(mode==='photos'){
   const edit=section.getByRole('button',{name:'编辑我的足迹',exact:true});
   await expect(edit).toHaveText('编辑');
   await edit.click();
   const editor=page.getByRole('dialog',{name:'编辑我的足迹',exact:true});
   const editorPage=page.locator('.app-frame > .profile-gallery-editor');
   await expect(editor).toBeVisible();
   const frame=desktop?await page.locator('.app-frame').evaluate(element=>{
    const {x,y}=element.getBoundingClientRect();
    return {x:x+element.clientLeft,y:y+element.clientTop,width:element.clientWidth,height:element.clientHeight};
   }):{x:0,y:0,...page.viewportSize()};
   assert.deepEqual(await editor.boundingBox(),frame);
   await expect(page.locator('.app-shell')).toHaveCSS('visibility','hidden');
   await expect(editor.locator('.profile-edit-scroll')).toHaveCSS('overflow-y','auto');
   const save=editor.getByRole('button',{name:'保存',exact:true});
   await expect(save).toBeDisabled();
   await expect(editor.getByRole('button',{name:'添加照片',exact:true})).toHaveCount(0);
   const choose=editor.getByRole('button',{name:'选择城市',exact:true});
   await choose.click();
   const picker=page.getByRole('dialog',{name:'选择足迹城市',exact:true});
   const pickerLayer=page.locator('.app-frame > .profile-editor-backdrop');
   await expect(pickerLayer).toHaveCount(1);
   await expect(editorPage).toHaveAttribute('inert','');
   await expect(picker).toBeVisible();
   await picker.getByRole('button',{name:'返回',exact:true}).click();
   await expect(choose).toBeFocused();
   await expect(choose).toHaveText('选择城市');
   await choose.click();
   await picker.getByRole('searchbox').fill('Tokyo');
   await picker.getByRole('button',{name:'东京 · 日本',exact:true}).click();
   await picker.getByRole('button',{name:'确认选择',exact:true}).click();
   await expect(editor.getByRole('button',{name:'搜索城市',exact:true})).toBeFocused();
   const albums=editor.getByRole('combobox',{name:'足迹城市',exact:true});
   await expect(albums).toHaveValue(cities[1].id);
   const uploadedPhoto=name=>({name:`${name}.jpg`,mimeType:'image/jpeg',buffer:photos.get(cities[1].image)});
   const fileInput=editor.locator('input[type=file]');
   await fileInput.setInputFiles([uploadedPhoto('tokyo-one'),uploadedPhoto('tokyo-two')]);
   const cards=editor.locator('.footprint-editor-album article');
   await expect(cards).toHaveCount(2);
   await expect(cards.getByRole('button',{name:/照片.*城市/})).toHaveCount(0);
   await cards.first().getByRole('textbox').fill('东京第一张');
   await cards.last().getByRole('textbox').fill('东京第二张');
   await cards.first().getByRole('button',{name:'设为主照片',exact:true}).click();
   await cards.first().getByRole('button',{name:'后移照片',exact:true}).click();
   await expect(cards.first().getByRole('textbox')).toHaveValue('东京第二张');
   await editor.getByRole('button',{name:'待绑定城市的照片（1）',exact:true}).click();
   await expect(cards).toHaveCount(1);
   await expect(editor.getByRole('button',{name:'添加照片',exact:true})).toHaveCount(0);
   await cards.first().getByRole('textbox').fill('伦敦原始介绍');
   await cards.first().getByRole('button',{name:'绑定照片 1 的城市',exact:true}).click();
   const bind=page.getByRole('dialog',{name:'选择照片城市',exact:true});
   await bind.getByRole('searchbox').fill('London');
   await bind.getByRole('button',{name:'伦敦 · 英国',exact:true}).click();
   await bind.getByRole('button',{name:'确认选择',exact:true}).click();
   await expect(albums).toHaveValue(cities[5].id);
   const fileChooser=page.waitForEvent('filechooser');
   await cards.first().getByRole('button',{name:'更换照片 1',exact:true}).click();
   await (await fileChooser).setFiles(uploadedPhoto('london-replacement'));
   await expect(cards.first().getByRole('img',{name:'照片 1',exact:true})).toHaveAttribute('src','/api/v1/media/footprint-upload-3');
   await expect(cards.first().getByRole('textbox')).toHaveValue('伦敦原始介绍');
   await albums.selectOption(cities[1].id);
   await expect(cards).toHaveCount(2);
   await expect(cards.first().getByRole('textbox')).toHaveValue('东京第二张');
   await expect(cards.last().getByRole('textbox')).toHaveValue('东京第一张');
   await save.click();
   await expect(editor).toHaveCount(0);
   await expect(section.getByRole('button',{name:'查看伦敦的足迹照片 1',exact:true})).toBeVisible();
   await expect(edit).toBeFocused();
   await expect(page.locator('.profile-journey-stats dd')).toHaveText(['2','0']);
   await expect(section.getByText('2 座城市 · 0 篇手记 · 3 个瞬间',{exact:true})).toBeVisible();
   await section.getByRole('button',{name:'查看东京的足迹照片 2',exact:true}).click();
   await expect(page.getByRole('dialog',{name:'足迹照片',exact:true}).getByText('东京第二张',{exact:true})).toBeVisible();
  }
  await context.close();
 }
 console.log('Profile footprints passed on mobile and desktop, including guest journals, photo navigation, saved cities and map focus.');
}finally{await browser.close();}
