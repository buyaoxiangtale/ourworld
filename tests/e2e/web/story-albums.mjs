import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const user={id:'story-author',name:'林溪',verified:true,role:'user',avatar:''};
const city={id:'city-shanghai',kind:'city',country:'China',name:{zh:'上海',en:'Shanghai'}};
const country={...city,id:'country-china',kind:'country',name:{zh:'中国',en:'China'}};
const picture=index=>'/api/v1/fixture/photo-'+index;
const detailPreview=src=>src+'?preview=detail';
const file=index=>({name:'photo-'+index+'.png',mimeType:'image/png',buffer:Buffer.from('fixture')});

async function exercise(width,height,mobile){
 const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',reducedMotion:'reduce'});
 try{
  const errors=[],writes=[],comments=[];
  let failCommentDelete=false;
  let holdUpload;
  const note={id:'existing',userId:user.id,author:user,cityId:city.id,title:'沿江散步',body:'从渡口出发。\n傍晚再坐船返回。',images:[],likes:0,liked:false,createdAt:'2026-11-25T04:00:00Z',editedAt:null};
  const posts=[note];
  await context.addInitScript(user=>{
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
   localStorage.setItem('ourworld.locale','zh');
  },user);
  if(mobile)await context.addInitScript(()=>{
   const supports=CSS.supports.bind(CSS);
   CSS.supports=(...args)=>args[0]==='-webkit-touch-callout'&&args[1]==='none'||supports(...args);
  });
  await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
  await context.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname.slice('/api/v1'.length),method=req.method();
   const payload=()=>req.postDataJSON();
   const post=posts.find(p=>path==='/posts/'+p.id||path.startsWith('/posts/'+p.id+'/'));
   let json={items:[]};
   if(path.startsWith('/fixture/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450"><rect width="600" height="450" fill="teal"/></svg>'});
   if(path==='/me')json=user;
   else if(path==='/places')json={items:url.searchParams.get('kind')==='country'?[country]:[city]};
   else if(path==='/places/'+city.id)json=city;
   else if(path==='/uploads'){
    const match=req.postData()?.match(/filename="photo-(\d+)\.png"/);
    assert.ok(match,'upload includes the selected photo');
    if(match[1]==='98'&&holdUpload)await holdUpload.promise;
    if(match[1]==='99')return route.fulfill({status:400,json:{error:{code:'INVALID_FILE',message:'Invalid file'}}});
    json={id:match[1],url:picture(match[1])};
   }else if(path==='/posts'&&method==='POST'){
    const saved={...note,...payload(),id:'note-'+posts.length,translations:{}};posts.unshift(saved);writes.push(saved);json=saved;
   }else if(path==='/posts')json={items:posts,nextCursor:null};
   else if(post&&path.endsWith('/comments')){
    if(method==='POST'){
     json={id:'comment-'+comments.length,body:payload().body,createdAt:note.createdAt,editedAt:null,author:user,liked:false,likes:0};
     comments.push(json);
    }else json={items:comments,nextCursor:null,total:comments.length};
   }
   else if(post&&path.startsWith('/posts/'+post.id+'/comments/')){
    const [commentId,action]=path.slice(('/posts/'+post.id+'/comments/').length).split('/');
    const index=comments.findIndex(comment=>comment.id===commentId);
    assert.ok(index>=0);
    if(action==='like'){
     assert.ok(method==='PUT'||method==='DELETE');
     const liked=method==='PUT',likes=Number(liked);
     Object.assign(comments[index],{liked,likes});
     return route.fulfill({json:{ok:true,liked,likes}});
    }
    if(method!=='DELETE')return route.fulfill({status:404});
    if(failCommentDelete){
     failCommentDelete=false;
     return route.fulfill({status:503,json:{message:'Temporary failure'}});
    }
    comments.splice(index,1);return route.fulfill({status:204});
   }
   else if(post&&path.endsWith('/like')){
    post.liked=method==='PUT';post.likes=Number(post.liked);json={liked:post.liked,likes:post.likes};
   }else if(post){
    if(method==='PATCH')Object.assign(post,payload());
    json=method==='GET'?{...post,imagePreviews:{details:post.images.map(detailPreview)}}:post;
   }
   return route.fulfill({json});
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);
  await page.locator('[data-tab="community"]').click();
  if(mobile){
   const input=page.getByRole('searchbox',{name:'搜索社区手记'});
   const nav=page.getByRole('navigation',{name:'主导航'});
   const restingNav=await nav.boundingBox();
   const position=()=>input.evaluate(el=>[el.closest('.mobile-app').getBoundingClientRect().top,
    el.getBoundingClientRect().top].map(top=>Math.round(top-visualViewport.offsetTop)));
   const resting=await position();
   const viewport=async(h,y)=>page.evaluate(([h,y])=>{
    Object.defineProperties(visualViewport,{height:{configurable:true,value:h},offsetTop:{configurable:true,value:y}});
    visualViewport.dispatchEvent(new Event('resize'));
    visualViewport.dispatchEvent(new Event('scroll'));
   },[h,y]);
   const searchRequests=[];
   page.on('request',req=>{const url=new URL(req.url());if(url.pathname==='/api/v1/posts'&&url.searchParams.has('q'))searchRequests.push(url.searchParams.get('q'));});
   const ime=await context.newCDPSession(page);
   for(let round=0;round<3;round++){
    await input.tap();
    for(const [h,y] of [[height-140,0],[330,40],[305,64]]){
     await viewport(h,y);
     await expect.poll(position).toEqual(resting);
     await expect(input).toBeInViewport();
     await expect(input).toBeFocused();
     await expect(input).toHaveCSS('outline-style','none');
     await expect(nav).toBeVisible();
     assert.deepEqual(await nav.boundingBox(),restingNav,'the search keyboard leaves navigation at its original position');
    }
    if(round===0){
     await ime.send('Input.imeSetComposition',{text:'beijing',selectionStart:7,selectionEnd:7});
     await input.dispatchEvent('keydown',{key:'Enter',isComposing:true,keyCode:229});
     await ime.send('Input.insertText',{text:'北京'});
     await expect(input).toHaveValue('北京');
     assert.deepEqual(searchRequests,[]);
    }
    if(round===2){await input.press('Enter');await expect.poll(()=>[...new Set(searchRequests)]).toEqual(['北京']);}
    await viewport(height,0);
    await expect.poll(position).toEqual(resting);
    await expect(page.getByRole('navigation',{name:'主导航'})).toBeVisible();
   }
   await input.fill('');await input.blur();await ime.detach();
  }
  const composer=page.locator('.story-composer-modal'),detail=page.locator('.story-detail-modal');
  const nav=page.getByRole('navigation',{name:'主导航'});
  const editorButton=page.getByRole('button',{name:'写手记',exact:true});
  await expect(editorButton).toHaveText('');
  const openEditor=()=>editorButton.click();
  const pickCity=async(switchTabs=false)=>{
   await composer.getByRole('button',{name:/关于哪个城市/}).click();
   const picker=page.getByRole('dialog',{name:'选择城市',exact:true});
   if(switchTabs){
    await expect(picker).toBeVisible();
    const pickerBox=await picker.boundingBox(),navBox=await nav.boundingBox();
    assert.ok(pickerBox.y+pickerBox.height<=navBox.y+1,'the story city picker fits above navigation');
    await nav.getByRole('button',{name:'地球',exact:true}).click();
    await expect(picker).toBeHidden();
    await expect(composer).toBeHidden();
    await nav.getByRole('button',{name:'社区',exact:true}).click();
    await expect(picker).toBeVisible();
    if(mobile){
     const search=picker.getByRole('searchbox');
     const visibleHeight=height-300,viewportTop=40;
     const setViewport=(visibleHeight,top)=>page.evaluate(([visibleHeight,top])=>{
      Object.defineProperties(visualViewport,{
       height:{configurable:true,value:visibleHeight},offsetTop:{configurable:true,value:top},pageTop:{configurable:true,value:top},
      });
      visualViewport.dispatchEvent(new Event('resize'));
     },[visibleHeight,top]);
     await search.focus();
     await setViewport(visibleHeight,viewportTop);
     await expect.poll(async()=>{
      const footer=await picker.locator('.service-cities-footer').boundingBox();
      return footer.y+footer.height;
     }).toBeLessThanOrEqual(visibleHeight+viewportTop+1);
     assert.deepEqual(await nav.boundingBox(),navBox,'the city picker keyboard leaves navigation in place');
     await search.blur();
     await setViewport(height,0);
    }
   }
   await picker.getByRole('searchbox').fill('Shanghai');await picker.getByRole('button',{name:/上海/}).click();
   await picker.getByRole('button',{name:'确认选择'}).click();await expect(picker).toBeHidden();
  };
  const publish=async(title,body)=>{
   await composer.getByLabel('标题',{exact:true}).fill(title);
   await composer.getByLabel('正文',{exact:true}).fill(body);await pickCity();
   await composer.getByRole('button',{name:'发布手记'}).click();await expect(composer).toBeHidden();
  };

  await openEditor();
  await page.keyboard.press('Escape');
  await expect(composer).toBeHidden();
  await openEditor();
  const titleField=composer.getByLabel('标题',{exact:true});
  const bodyField=composer.getByLabel('正文',{exact:true});
  const navAtRest=await nav.boundingBox();
  const composerBox=await composer.boundingBox();
  assert.ok(composerBox.y+composerBox.height<=navAtRest.y+1,'the composer fits above navigation');
  await expect(nav.getByRole('button')).toHaveCount(4);
  await titleField.fill('切换时保留的草稿');
  await bodyField.fill('还没写完的正文');
  await nav.getByRole('button',{name:'地球',exact:true}).click();
  await expect(composer).toBeHidden();
  await nav.getByRole('button',{name:'社区',exact:true}).click();
  await expect(titleField).toHaveValue('切换时保留的草稿');
  await expect(bodyField).toHaveValue('还没写完的正文');
  await pickCity(true);
  await expect(titleField).toHaveValue('切换时保留的草稿');
  await titleField.fill('');
  const publishLayout=await composer.evaluate(el=>{
   const bounds=el.getBoundingClientRect();
   const writing=el.querySelector('.story-writing').getBoundingClientRect();
   const photos=el.querySelector('.story-add-photo').getBoundingClientRect();
   const publish=el.querySelector('.story-publish-actions > .button').getBoundingClientRect();
   return {
    photos:photos.height,publish:publish.height,
    fits:photos.top>=bounds.top&&photos.bottom<=writing.top&&writing.bottom<=publish.top&&publish.bottom<=bounds.bottom,
   };
  });
  assert.ok(publishLayout.fits&&publishLayout.photos>=44&&publishLayout.publish>=50,
   'photos sit above the writing fields and the publish action fits below them');
  await expect(composer.getByText(/MyMemory/)).toHaveCount(0);
  const checkFixedEditor=async()=>{
   const layout=await composer.evaluate(el=>{
    const area=el.querySelector('.modal-body');
    const text=area.querySelector('textarea');
    area.scrollTop=200;
    text.scrollTop=200;
    return {outer:area.scrollTop,overflow:area.scrollHeight-area.clientHeight,inner:text.scrollTop};
   });
   assert.equal(layout.outer,0,'composer body cannot scroll');
   assert.ok(layout.overflow<=1,'editor fits the available height');
   assert.ok(layout.inner>0,'long story scrolls within its text field');
  };
  const longStory='沿河散步，记录今天的见闻。\n'.repeat(100);
  await bodyField.fill(longStory);
  await checkFixedEditor();
  await bodyField.fill('沿河散步');
  await titleField.focus();
  const ime=await context.newCDPSession(page);
  await ime.send('Input.imeSetComposition',{text:'beijing',selectionStart:7,selectionEnd:7});
  await titleField.dispatchEvent('keydown',{key:'Escape',code:'Escape',isComposing:true});
  await titleField.dispatchEvent('keydown',{key:'Escape',keyCode:229});
  await expect(page.getByRole('dialog',{name:'放弃未保存的更改？'})).toBeHidden();
  await ime.send('Input.insertText',{text:'北京'});
  await ime.detach();
  await expect(titleField).toHaveValue('北京');
  await titleField.press('Enter');
  await expect(composer).toBeVisible();
  assert.equal(writes.length,0,'committing a title cannot publish a complete draft');
  await bodyField.press('End');await bodyField.press('Enter');await page.keyboard.insertText('第二天');
  await expect(bodyField).toHaveValue('沿河散步\n第二天');
  if(mobile){
   const resize=async(height,top,event,scale=1,layoutHeight,pageTop=top)=>page.evaluate(([height,top,event,scale,layoutHeight,pageTop])=>{
    if(layoutHeight)Object.defineProperty(window,'innerHeight',{configurable:true,value:layoutHeight});
    Object.defineProperties(visualViewport,{height:{configurable:true,value:height},offsetTop:{configurable:true,value:top},pageTop:{configurable:true,value:pageTop},
     scale:{configurable:true,value:scale},width:{configurable:true,value:innerWidth/scale}});
    visualViewport.dispatchEvent(new Event(event));
   },[height,top,event,scale,layoutHeight,pageTop]);
   await bodyField.fill(longStory);
   await bodyField.blur();
   await bodyField.evaluate(el=>el.scrollTop=0);
   const typedTitle=await titleField.inputValue();
   await titleField.fill('');
   await titleField.blur();
   const editorSelectors=['.modal-header','.story-editor-photos','.story-title-input','.story-writing-body'];
   const editorPositions=()=>composer.evaluate((el,selectors)=>selectors.map(selector=>{
    const bounds=el.querySelector(selector).getBoundingClientRect();
    return bounds.height===0?null:Math.round(bounds.top);
   }),editorSelectors);
   const restingPositions=await editorPositions();
   const dockPixels=()=>composer.evaluate(el=>{
    const footer=el.querySelector('.modal-footer').getBoundingClientRect(),frame=el.getBoundingClientRect();
    return Math.max(0,Math.round(Math.min(footer.bottom,frame.bottom)-Math.max(footer.top,frame.top)));
   });
   const editorRestored=()=>composer.evaluate(el=>new Promise(resolve=>{
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
     const footer=el.querySelector('.modal-footer');
     const navigation=el.closest('.mobile-app').querySelector('.bottom-nav').getBoundingClientRect();
     resolve(!footer.querySelector('[inert]')&&Math.abs(footer.getBoundingClientRect().bottom-navigation.top)<=1&&
      Math.abs(navigation.bottom-visualViewport.height)<=1);
    }));
   }));
   const tapNativeField=async(field,position)=>{
    const previousBounds=await field.evaluate((el,point)=>{
     delete el.dataset.nativeTap;
     delete el.dataset.nativeFocusPreview;
     const eventName=document.activeElement===el?'touchend':'focusin';
     window.addEventListener(eventName,()=>{
      const bounds=el.getBoundingClientRect();
      const preview=el.nextElementSibling;
      const inputStyle=getComputedStyle(el),previewStyle=getComputedStyle(preview);
      const titleMirror=preview instanceof HTMLInputElement;
      const mirroredText=titleMirror?preview.value||preview.placeholder:preview.textContent;
      const stableTitleText=el.tagName!=='INPUT'||titleMirror&&preview.readOnly&&preview.inert&&
       preview.getBoundingClientRect().height===bounds.height&&[
       'paddingTop','paddingBottom','borderTopWidth','borderBottomWidth','font','letterSpacing',
      ].every(property=>inputStyle[property]===previewStyle[property]);
      el.dataset.nativeFocusPreview=JSON.stringify({bounds:bounds.toJSON(),
       transparent:inputStyle.opacity==='0',stableTitleText,
       textVisible:previewStyle.display!=='none'&&mirroredText===(el.value||el.placeholder),
       hit:document.elementFromPoint(bounds.left+point.x,bounds.top+point.y)===el});
     },{once:true});
     el.addEventListener('click',event=>{
      el.dataset.nativeTap=String(event.isTrusted&&!event.defaultPrevented);
     },{once:true});
     return el.getBoundingClientRect().toJSON();
    },position);
    await field.tap({position});
    await expect(field).toHaveAttribute('data-native-tap','true');
    await expect(field).toBeFocused();
    assert.deepEqual(JSON.parse(await field.getAttribute('data-native-focus-preview')),
     {bounds:previousBounds,transparent:true,stableTitleText:true,textVisible:true,hit:true},'focus preview preserves text position, field geometry and native hit testing');
    await expect(field).toHaveCSS('opacity','1');
   };
   // Script focus can succeed even when WebKit leaves the soft keyboard closed.
   // Both taps must reach the real control without replacing browser activation.
   const nativeFocus=await page.evaluateHandle(()=>{
    const focus=HTMLElement.prototype.focus;
    window.scriptedWritingFocus=0;
    HTMLElement.prototype.focus=function(...args){
     if(this.matches('.story-writing input,.story-writing textarea'))window.scriptedWritingFocus++;
     focus.apply(this,args);
    };
    return focus;
   });
   try{
    const done=composer.getByRole('button',{name:'收起键盘'});
    for(const field of [titleField,bodyField,titleField,bodyField]){
     await tapNativeField(field,{x:20,y:12});
     await tapNativeField(field,{x:20,y:12});
     await expect(composer.locator('.story-editor-photos')).toBeVisible();
     assert.deepEqual(await editorPositions(),restingPositions,'tapping a field keeps the photos and fields in place');
     assert.equal(await page.evaluate(()=>window.scriptedWritingFocus),0,'opening the keyboard leaves focus up to the browser');
     await resize(height-12,90,'resize');
     assert.deepEqual(await editorPositions(),restingPositions,'an early browser offset keeps the editor at the top');
     // The recording shows minor panning when opening the title and a larger,
     // sustained offset when reopening the body after dismissing the keyboard.
     const opening=field===titleField?[[365,20],[335,12],[330,10]]:
      [[height-100,156],[445,101],[410,92],[390,89]];
     for(const [visibleHeight,offset] of opening){
      await resize(visibleHeight,offset,'resize');
      assert.deepEqual(await editorPositions(),restingPositions,'the keyboard cannot move the header, photos, or writing fields');
      assert.deepEqual(await nav.boundingBox(),navAtRest,'the writing keyboard leaves navigation in place');
     }
     await expect(done).toBeVisible();
     await expect(field).toBeFocused();
     await expect.poll(dockPixels).toBe(0);
     await done.tap();
     await resize(height-55,field===titleField?12:89,'resize');
     assert.deepEqual(await editorPositions(),restingPositions,'closing the keyboard keeps the editor at the top');
     await resize(height,0,'resize');
     assert.ok(await editorRestored());
    }
   }finally{
    await nativeFocus.evaluate(focus=>{HTMLElement.prototype.focus=focus;});
    await nativeFocus.dispose();
   }
   await titleField.fill(typedTitle);
   await titleField.blur();
   await tapNativeField(titleField,{x:20,y:12});
   await titleField.blur();
   // The title keyboard can fully close after the tap has already focused
   // the body, before the native keyboard starts opening for that field.
   await titleField.tap({position:{x:16,y:9}});
   await resize(330,0,'resize');
   await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
   await expect(composer.getByRole('button',{name:/添加照片/})).toBeEnabled();
   assert.deepEqual(await editorPositions(),restingPositions,'opening the keyboard keeps the photo row and text fields in place');
   await bodyField.tap({position:{x:20,y:18}});
   await expect(bodyField).toBeFocused();
   await resize(height,0,'resize');
   await expect(composer.getByRole('button',{name:'关闭',exact:true})).toBeVisible();
   await expect(bodyField).toBeFocused({timeout:500});
   await resize(330,0,'resize');
   await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
   await composer.getByRole('button',{name:'收起键盘'}).tap();
   await resize(height,0,'resize');
   assert.ok(await editorRestored());
   // iOS can finish closing the title keyboard between the start and end of
   // the next tap. The body must handle that same touch through completion.
   await titleField.tap({position:{x:16,y:9}});
   await resize(330,0,'resize');
   await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
   const bodyTap=await context.newCDPSession(page);
   const bodyDuringDismissal=await bodyField.boundingBox();
   await bodyField.evaluate(el=>el.addEventListener('touchend',event=>{
    el.dataset.tapAfterTitle=String(event.isTrusted&&!event.defaultPrevented);
   },{once:true}));
   await bodyTap.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:bodyDuringDismissal.x+20,y:bodyDuringDismissal.y+18}]});
   await resize(height,0,'resize');
   await expect(titleField).toBeFocused();
   await expect(composer.getByRole('button',{name:'关闭',exact:true})).toBeVisible();
   await bodyTap.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await bodyTap.detach();
   await expect(bodyField).toHaveAttribute('data-tap-after-title','true');
   await expect(bodyField).toBeFocused();
   await resize(330,0,'resize');
   await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
   await composer.getByRole('button',{name:'收起键盘'}).tap();
   await resize(height,0,'resize');
   assert.ok(await editorRestored());
   // WebKit can keep text focus after dismissal. Reopening must still deliver
   // a native tap to the same visible control.
   for(const field of [titleField,bodyField]){
    await field.tap({position:{x:16,y:9}});
    await resize(330,0,'resize');
    await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
    await resize(height,0,'resize');
    await expect(composer.getByRole('button',{name:'关闭',exact:true})).toBeVisible();
    await expect(field).toBeFocused();
    if(field===bodyField)await page.waitForTimeout(950);
    await tapNativeField(field,{x:20,y:18});
    assert.deepEqual(await editorPositions(),restingPositions,'reopening the keyboard keeps the draft in place');
    // Wait for the previous animation to expire, then replay a native pan
    // that starts before resize/scroll and does not dispatch another focusin.
    if(field===bodyField){
     await resize(330,46,'pending',1,height,0);
     await expect.poll(editorPositions).toEqual(restingPositions);
    }
    await resize(330,0,'resize');
    await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
    await expect(field).toBeFocused();
    await composer.getByRole('button',{name:'收起键盘'}).tap();
    await resize(height,0,'resize');
    assert.ok(await editorRestored());
   }
   await bodyField.tap({position:{x:16,y:9}});
   await expect(bodyField).toBeFocused();
   await resize(330,0,'resize');
   await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
   // The surrounding browser toolbar can consume a little more space after
   // native dismissal. The whole publish bar should still become reachable.
   await resize(height-55,0,'resize');
   await expect.poll(()=>composer.evaluate(el=>el.closest('.story-composer-layer').style.getPropertyValue('--story-composer-overlap'))).toBe('0px');
   await expect(bodyField).toBeFocused();
   await bodyField.blur();
   await resize(height,0,'resize');
   await titleField.tap({position:{x:16,y:9}});
   await resize(150,0,'resize');
   await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
   const visibleBodyHeight=await bodyField.evaluate(el=>{
    const body=el.getBoundingClientRect(),editor=el.closest('.modal-body').getBoundingClientRect();
    return Math.min(body.bottom,editor.bottom)-Math.max(body.top,editor.top);
   });
   assert.ok(visibleBodyHeight>=32,'the body can receive a tap with a short keyboard viewport');
   await bodyField.tap({position:{x:20,y:12}});
   await expect(bodyField).toBeFocused();
   await composer.getByRole('button',{name:'收起键盘'}).tap();
   await resize(height,0,'resize');
   // A focus offset can arrive before, after, or without the document offset.
   await bodyField.tap({position:{x:20,y:12}});
   assert.ok(await bodyField.evaluate(field=>{
    for(let element=field;element;element=element.parentElement){
     if(getComputedStyle(element).position==='fixed')return false;
    }
    return true;
   }),'native input has no fixed-position ancestor');
   for(const [visibleHeight,offset,pageTop] of [
    [height,0,142],[330,0,142],[330,142,0],[330,-48,-48],
    [330,38,38],[330,38,76],[330,56,38],[330,56,56],[330,0,56],
   ]){
    await resize(visibleHeight,offset,'resize',1,height,pageTop);
    await expect.poll(editorPositions,{message:'keyboard focus offsets do not move the editor'}).toEqual(restingPositions);
    await expect(bodyField).toBeFocused();
   }
   await composer.getByRole('button',{name:'收起键盘'}).tap();
   await resize(height,0,'resize');
   for(let attempt=0;attempt<2;attempt++){
    // The native field is tappable below the first lines as well as at the top.
    const heightBeforeTouch=await bodyField.evaluate(el=>el.offsetHeight);
    assert.ok(heightBeforeTouch>120);
    await bodyField.tap({position:{x:20,y:attempt===0?heightBeforeTouch-20:18}});
    await expect(bodyField).toBeFocused();
    await expect.poll(editorPositions).toEqual(restingPositions);
    await resize(height,40,'pending');
    await expect.poll(()=>composer.locator('.modal-header').evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(0);
    let previousBodyHeight=await composer.locator('.story-writing-body').evaluate(el=>el.clientHeight);
    const restingDock=await dockPixels();
    for(const overlap of [35,75,105,150]){
     await resize(height-overlap,40,'resize');
     const next=await composer.locator('.story-writing-body').evaluate(el=>el.clientHeight);
     const dock=await dockPixels();
     assert.ok(next<=previousBodyHeight+1,'the writing area does not expand when the keyboard crosses the dock');
     assert.equal(dock,Math.max(0,restingDock-Math.max(0,overlap-navAtRest.height)),
      'the keyboard covers navigation before cropping the publish dock');
     previousBodyHeight=next;
     assert.ok(await page.evaluate(navTop=>{
      const layer=document.querySelector('.story-composer-layer');
      const frame=layer.querySelector('.story-composer-viewport').getBoundingClientRect();
      const color=getComputedStyle(layer).backgroundColor;
      return frame.bottom>=navTop-1||document.elementFromPoint(frame.left+5,frame.bottom+1)===layer&&color!=='rgba(0, 0, 0, 0)'&&color!=='transparent';
     },navAtRest.y),'the opaque editor backdrop covers the area between the resized frame and navigation');
    }
    await resize(330,55,'resize');
    if(attempt===0){
     const nextFrameWithLayerOrigin=(top,left)=>composer.evaluate((el,[top,left])=>{
      const layer=el.closest('.story-composer-layer');
      layer.style.top=top===null?'':`${top}px`;
      layer.style.left=left===null?'':`${left}px`;
      return new Promise(resolve=>requestAnimationFrame(()=>{
       const header=el.querySelector('.modal-header').getBoundingClientRect();
       resolve([Math.round(header.top),Math.round(header.left-visualViewport.offsetLeft)]);
      }));
     },[top,left]);
     // The native layout origin can move even with unchanged visual viewport metrics.
     for(const origin of [[20,8],[-22,-6],[null,null]]){
      assert.deepEqual(await nextFrameWithLayerOrigin(...origin),[0,0],'native page movement does not move the editor a second time');
     }
    }
    await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
    await expect.poll(()=>bodyField.evaluate(el=>el.offsetHeight)).toBeGreaterThanOrEqual(44);
    await expect.poll(editorPositions).toEqual(restingPositions);
    await checkFixedEditor();
    if(attempt===1)await bodyField.blur();
    await resize(490,30,'resize');
    await expect.poll(dockPixels).toBe(0);
    assert.equal(await composer.evaluate(el=>el.clientHeight),490,'the composer expands with the native keyboard animation');
    const openDockHeight=await composer.locator('.modal-footer').evaluate(el=>Math.round(el.getBoundingClientRect().height));
    await resize(height-60,22,'resize');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await dockPixels(),openDockHeight-Math.max(0,60-navAtRest.height),
     'the publish dock returns when the closing keyboard moves below it');
    await resize(height,20,'resize');
    // Check both native focus behaviors and a missing final scroll event.
    await resize(height,0,'pending');
    assert.ok(await editorRestored(),'native dismissal restores the controls as soon as the viewport recovers');
    if(attempt===0)await expect(bodyField).toBeFocused();
    else await expect(bodyField).not.toBeFocused();
    await expect.poll(dockPixels).toBeGreaterThan(0);
    await expect.poll(editorPositions).toEqual(restingPositions);
    await expect(bodyField).toHaveValue(longStory);
   }
   await titleField.tap({position:{x:16,y:9}});
   for(const [h,y,event,scale] of [[350,0,'resize',1],[350,65,'scroll',1],[240,65,'resize',1.15]]){
    await resize(h,y,event,scale);
    await expect.poll(()=>composer.locator('.modal-header').evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(scale===1?0:y);
    const photos=composer.locator('.story-editor-photos');
    if(h===240)await expect(photos).toBeHidden();
    else{
     await expect(photos).toBeVisible();
     await expect.poll(editorPositions).toEqual(restingPositions);
    }
    await expect.poll(dockPixels).toBe(0);
    await expect(composer.getByRole('button',{name:'收起键盘'})).toBeVisible();
    await expect(composer.locator('.story-publish-dock')).toHaveAttribute('inert','');
    await expect(titleField).toBeFocused();
    await checkFixedEditor();
    await expect.poll(()=>bodyField.evaluate(el=>{
     const field=el.getBoundingClientRect();
     const area=el.closest('.modal-body').getBoundingClientRect();
     return Math.min(field.bottom,area.bottom)-Math.max(field.top,area.top);
    })).toBeGreaterThanOrEqual(40);
   }
   await resize(300,0,'resize',1,300);
   await titleField.tap({position:{x:16,y:9}});
   await page.evaluate(()=>new Promise(requestAnimationFrame));
   await expect.poll(dockPixels).toBe(0);
   const initialPositions=await editorPositions();
   // A real tap transfers focus directly between fields with the keyboard
   // already open. Observe the editor position throughout the handoff.
   await composer.evaluate((el,selectors)=>{
    window.editorFrames=[];
    const sample=()=>{
     window.editorFrames.push(selectors.map(q=>Math.round(el.querySelector(q).getBoundingClientRect().top)));
     window.editorFrame=requestAnimationFrame(sample);
    };
    sample();
   },editorSelectors);
   for(const [field,h] of [[bodyField,350],[titleField,300]]){
    await field.tap({position:{x:16,y:9}});
    await expect(field).toBeFocused();
    const writingHeight=await composer.evaluate(el=>el.clientHeight);
    // WebKit can briefly report the keyboard as closed while switching fields.
    await resize(height,0,'resize',1,height);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await composer.evaluate(el=>el.clientHeight),writingHeight,'transient keyboard dismissal resized the editor');
    await expect.poll(dockPixels).toBe(0);
    await resize(h,0,'resize',1,h);
    await expect.poll(editorPositions).toEqual(initialPositions);
   }
   const frames=await page.evaluate(()=>{cancelAnimationFrame(window.editorFrame);return window.editorFrames;});
   assert.ok(frames.length>1);
   for(const frame of frames)assert.deepEqual(frame,initialPositions,'switching fields moved the editor for a frame');
   // Replay the recording: switching from body to title pans the visible
   // viewport with the keyboard left open, then it settles back down.
   const originalFocus=await page.evaluateHandle(()=>{
    const focus=HTMLElement.prototype.focus;
    window.writingFocus=[];
    HTMLElement.prototype.focus=function(options){
     if(this.matches('.story-writing :is(input,textarea)'))window.writingFocus.push([this.tagName,options?.preventScroll]);
     focus.call(this,options);
    };
    return focus;
   });
   for(const field of [bodyField,titleField,bodyField,titleField]){
    await field.tap({position:{x:4,y:9}});
    await expect(field).toBeFocused();
    if(field===titleField)assert.equal(await field.evaluate(el=>el.selectionStart),0,'a tap still places the title caret');
    for(const [top,pageTop,event] of [[48,0,'scroll'],[35,48,'pending'],[8,35,'scroll'],[0,8,'pending'],[0,0,'scroll']]){
     await resize(300,top,event,1,300,pageTop);
     await page.evaluate(()=>new Promise(requestAnimationFrame));
     const frame=await editorPositions();
     assert.deepEqual(frame,initialPositions,'a delayed page offset moved the heading or a writing field');
     assert.equal(await dockPixels(),0,'switching fields keeps the publish dock behind the keyboard');
    }
    await expect(field).toBeFocused();
   }
   assert.deepEqual(await page.evaluate(()=>window.writingFocus),[['TEXTAREA',true],['INPUT',true],['TEXTAREA',true],['INPUT',true]]);
   await originalFocus.evaluate(focus=>{HTMLElement.prototype.focus=focus;});
   await originalFocus.dispose();
   for(const field of [bodyField,titleField,bodyField]){
    // WebKit can leave focus on the document during the handoff and pan
    // before it notifies listeners of the new visual viewport offset.
    await page.evaluate(()=>document.activeElement.blur());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect.poll(dockPixels).toBe(0);
    await field.tap({position:{x:20,y:10}});
    await expect(field).toBeFocused();
    await resize(300,field===bodyField?35:10,'pending',1,300);
    await expect(field).toBeFocused();
    await expect.poll(editorPositions).toEqual(initialPositions);
   }
   for(const field of [bodyField,titleField]){
    if(field===titleField){
     await field.tap({position:{x:16,y:9}});
     await resize(300,35,'resize',1,300);
     await expect(field).toBeFocused();
    }
    await composer.getByRole('button',{name:'收起键盘'}).tap();
    await expect(field).not.toBeFocused();
    await resize(430,18,'resize',1,430);
    await expect.poll(dockPixels).toBe(0);
    await expect.poll(editorPositions).toEqual(restingPositions);
    await resize(height,0,'resize',1,height);
    assert.ok(await editorRestored(),'the Done action restores the editor and footer with the recovered viewport, without a settle delay');
    await expect.poll(editorPositions).toEqual(restingPositions);
   }
   await bodyField.evaluate(el=>el.scrollTop=0);
   const scrollGesture=await context.newCDPSession(page);
   const bodyBox=await bodyField.boundingBox();
   const touchX=bodyBox.x+32,touchY=bodyBox.y+bodyBox.height*.8;
   await scrollGesture.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchX,y:touchY}]});
   for(const step of [1,2,3,4]){
    await scrollGesture.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:touchX,y:touchY-step*16}]});
   }
   await scrollGesture.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await scrollGesture.detach();
   await expect.poll(()=>bodyField.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
   await expect(bodyField).not.toBeFocused();
   await expect(titleField).toHaveValue('北京');
   await expect(composer.getByRole('button',{name:'发布手记'})).toBeVisible();
   await pickCity();
   await expect.poll(editorPositions).toEqual(restingPositions);
   await expect(bodyField).toHaveValue(longStory);
  }
  await composer.getByLabel('标题',{exact:true}).fill('未完成的手记');
  await page.keyboard.press('Escape');
  const discard=page.getByRole('dialog',{name:'放弃未保存的更改？'});
  await discard.getByRole('button',{name:'继续编辑'}).click();
  await expect(composer.getByLabel('标题',{exact:true})).toHaveValue('未完成的手记');
  await expect(composer.getByRole('button',{name:/关于哪个城市/})).toContainText('上海');
  await composer.getByRole('button',{name:'关闭'}).click();
  await page.keyboard.press('Escape');await expect(discard).toBeHidden();
  await composer.getByRole('button',{name:'关闭'}).click();
  await discard.getByRole('button',{name:'放弃草稿'}).click();await expect(composer).toBeHidden();
  await openEditor();
  await expect(composer.getByLabel('标题',{exact:true})).toHaveValue('');
  holdUpload=Promise.withResolvers();
  const uploadStarted=page.waitForRequest(req=>req.url().endsWith('/uploads'));
  await composer.locator('input[type=file]').setInputFiles(file(98));
  await uploadStarted;
  await composer.getByRole('button',{name:'关闭'}).click();
  await discard.getByRole('button',{name:'放弃草稿'}).click();
  holdUpload.resolve();await expect(composer).toBeHidden();
  await openEditor();await expect(composer.locator('.story-photo-thumb')).toHaveCount(0);
  await composer.locator('input[type=file]').setInputFiles(Array.from({length:10},(_,i)=>file(i)));
  await expect(composer.getByRole('alert')).toContainText('最多添加 9 张');
  await expect(composer.locator('.story-photo-thumb')).toHaveCount(0);
  await composer.locator('input[type=file]').setInputFiles([file(1),file(99),file(2),file(3)]);
  await expect(composer.getByRole('alert')).toContainText('photo-99.png');
  await expect(composer.locator('.story-photo-thumb')).toHaveCount(3);
  await composer.getByRole('button',{name:'将照片 3 设为封面'}).click();
  await composer.getByRole('button',{name:'移除照片 2'}).click();
  await publish('河岸相册',Array(16).fill('雨后的码头。\n晚霞里的桥。').join('\n'));
  assert.deepEqual(writes[0].images,[picture(3),picture(2)]);
  const tile=page.locator('.story-tile').filter({has:page.getByRole('button',{name:/河岸相册/})});
  await expect(tile.locator('.story-card-cover img')).toHaveAttribute('src',picture(3));
  await expect(tile.locator('.story-album-count')).toHaveText('2');
  await tile.locator('.story-open').click();await expect(detail.locator('.story-photo-count')).toHaveText('1 / 2');
  const bounds=await page.locator('.mobile-app').boundingBox(),reader=await detail.boundingBox();
  assert.ok(reader.x>=bounds.x&&reader.y>=bounds.y&&reader.x+reader.width<=bounds.x+bounds.width+1&&reader.y+reader.height<=bounds.y+bounds.height+1);
  const share=detail.getByRole('button',{name:'转发手记'});
  const shareBox=await share.boundingBox();
  assert.ok(shareBox.x>reader.x+reader.width*.7&&shareBox.y<reader.y+30);
  await page.evaluate(()=>{Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.sharedStory=data;}});});
  await share.click();
  const shared=await page.evaluate(()=>window.sharedStory);
  assert.equal(shared.title,'河岸相册');
  assert.equal(new URL(shared.url).searchParams.get('story'),posts[0].id);
  await page.evaluate(()=>{
   Object.defineProperty(navigator,'share',{value:undefined});
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedStory=text;}}});
  });
  await share.click();
  const links=page.getByRole('dialog',{name:'转发手记'});
  await expect(links.getByLabel('手记链接')).toHaveValue(shared.url);
  await links.getByRole('button',{name:'复制链接'}).click();
  const copiedToast=page.getByRole('status').filter({hasText:'手记链接已复制'});
  await expect(copiedToast).toBeVisible();
  await expect(links).toBeHidden();
  assert.equal(await page.evaluate(()=>window.copiedStory),shared.url);
  await expect(copiedToast).toBeHidden({timeout:2500});
  const receiver=await context.newPage();
  await receiver.route('**/api/v1/posts?*',route=>route.fulfill({json:{items:[]}}));
  await receiver.goto(shared.url);
  const received=receiver.getByRole('dialog',{name:shared.title});
  await expect(received.getByRole('heading',{name:shared.title})).toBeVisible();
  await received.getByRole('button',{name:'查看第 1 张手记原图',exact:true}).click();
  const sharedPhotos=receiver.getByRole('dialog',{name:'手记原图',exact:true});
  await expect(sharedPhotos.getByRole('img',{name:'手记原图 1',exact:true})).toHaveAttribute('src',picture(3));
  await receiver.keyboard.press('Escape');
  await expect(sharedPhotos).toHaveCount(0);
  assert.equal(new URL(receiver.url()).searchParams.get('story'),posts[0].id);
  await received.getByRole('button',{name:'返回'}).click();
  assert.equal(new URL(receiver.url()).searchParams.has('story'),false);
  await receiver.close();
  await page.bringToFront();
  const track=detail.locator('.story-photo-track');
  if(mobile){
   const devtools=await context.newCDPSession(page);
   const box=await track.boundingBox(),y=box.y+box.height/2;
   const swipe=async(type,offset)=>devtools.send('Input.dispatchTouchEvent',{type,touchPoints:offset===null?[]:[{x:box.x+box.width*offset,y}]});
   await swipe('touchStart',0.82);
   for(const offset of [0.7,0.55,0.4,0.25,0.15])await swipe('touchMove',offset);
   await swipe('touchEnd',null);await devtools.detach();
  }else await detail.getByRole('button',{name:'下一张'}).click();
  await expect(detail.locator('.story-photo-count')).toHaveText('2 / 2');
  const originals=page.getByRole('dialog',{name:'手记原图',exact:true});
  await expect(originals).toHaveCount(0);
  const secondPhoto=detail.getByRole('button',{name:'查看第 2 张手记原图',exact:true});
  await expect(secondPhoto.locator('img')).toHaveAttribute('src',detailPreview(picture(2)));
  const photoReaderBody=detail.locator('.modal-body');
  const readerScroll=await photoReaderBody.evaluate(el=>el.scrollTop);
  if(mobile)await secondPhoto.tap();else await secondPhoto.press('Enter');
  await expect(originals.getByRole('status')).toHaveText('2 / 2');
  await expect(originals.getByRole('img',{name:'手记原图 2',exact:true})).toHaveAttribute('src',picture(2));
  await expect(originals.getByRole('heading',{name:shared.title,exact:true})).toBeVisible();
  const originalNotes=originals.getByRole('region',{name:'图片说明',exact:true});
  await expect(originalNotes).toContainText('晚霞里的桥。');
  const originalCaption=originalNotes.locator('p');
  await expect(originalCaption).toHaveCSS('font-size','16px');
  await expect(originalCaption).toHaveCSS('white-space','pre-wrap');
  await expect.poll(()=>originalNotes.evaluate(element=>{
   element.scrollTop=element.scrollHeight;
   return element.scrollTop;
  })).toBeGreaterThan(0);
  const originalBounds=await originals.boundingBox();
  assert.ok(originalBounds.x>=bounds.x&&originalBounds.y>=bounds.y&&originalBounds.x+originalBounds.width<=bounds.x+bounds.width+1&&originalBounds.y+originalBounds.height<=bounds.y+bounds.height+1);
  if(mobile){
   const devtools=await context.newCDPSession(page);
   const box=await originals.locator('.puzzle-photo-track').boundingBox(),y=box.y+box.height/2;
   const swipe=async(type,offset)=>devtools.send('Input.dispatchTouchEvent',{type,touchPoints:offset===null?[]:[{x:box.x+box.width*offset,y}]});
   await swipe('touchStart',0.16);
   for(const offset of [0.3,0.45,0.6,0.75,0.85])await swipe('touchMove',offset);
   await swipe('touchEnd',null);await devtools.detach();
  }else await originals.getByRole('button',{name:'上一张',exact:true}).click();
  await expect(originals.getByRole('status')).toHaveText('1 / 2');
  await expect(originals.getByRole('img',{name:'手记原图 1',exact:true})).toHaveAttribute('src',picture(3));
  await expect(originalNotes).toContainText('晚霞里的桥。');
  await originals.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(secondPhoto).toBeFocused();
  await expect(detail.locator('.story-photo-count')).toHaveText('2 / 2');
  assert.equal(await photoReaderBody.evaluate(el=>el.scrollTop),readerScroll);
  await track.focus();await page.keyboard.press('ArrowLeft');await expect(detail.locator('.story-photo-count')).toHaveText('1 / 2');
  await detail.getByRole('button',{name:'喜欢'}).click();await expect(detail.getByRole('button',{name:'喜欢'})).toHaveAttribute('aria-pressed','true');
  await detail.getByRole('button',{name:'返回'}).click();await expect(tile.getByRole('button',{name:'喜欢'})).toHaveText('1');
  await tile.locator('.story-open').click();await detail.getByRole('button',{name:'评论',exact:true}).click();await expect(detail.getByRole('heading',{name:'评论'})).toBeFocused();
  const commentCount=detail.getByRole('button',{name:'评论',exact:true});
  await expect(commentCount).toHaveText('0');
  assert.equal(await commentCount.locator('svg').evaluate(el=>getComputedStyle(el).color),
   await detail.locator('.story-body').evaluate(el=>getComputedStyle(el).color));
  const field=detail.getByRole('textbox',{name:'写评论'});
  await detail.locator('.modal-body').evaluate(el=>{el.scrollTop=130;});
  const readingPosition=()=>detail.evaluate(el=>{
   const screenTop=innerWidth<=800?visualViewport.offsetTop:0;
   return [el.offsetHeight,el.querySelector('.modal-body').scrollTop,el.querySelector('.story-photo-track').clientHeight,
    el.querySelector('.story-body').getBoundingClientRect().top-screenTop].map(Math.round);
  });
  const restingPosition=await readingPosition();
  assert.equal(restingPosition[1],130);
  const trigger=detail.getByRole('button',{name:'写评论',exact:true});
  if(mobile){
   // Record the actual caret position during native focus and several frames
   // afterwards, before the OS sends its first keyboard resize event.
   await detail.evaluate(el=>{
    window.commentFocusRects=[];
    el.addEventListener('focusin',e=>{
     if(!e.target.matches('.story-comment-field input'))return;
     const rect=e.target.getBoundingClientRect();
     window.commentFocusRects.push([rect.top,rect.bottom]);
    });
   });
   await trigger.tap();
   await expect(field).toBeFocused();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const rect=await field.boundingBox();
   assert.ok(rect.y>=0&&rect.y+rect.height<120,'the focused caret stays in the visible area while the keyboard starts');
   await expect.poll(readingPosition).toEqual(restingPosition);
  }else await field.focus();
  const frame=()=>detail.evaluate(el=>[el.querySelector('.modal-header').getBoundingClientRect().top,el.querySelector('.modal-footer').getBoundingClientRect().bottom].map(Math.round));
  const restingFrame=await frame();
  const viewport=async(h,top,event)=>page.evaluate(([h,top,event])=>{
   Object.defineProperties(visualViewport,{height:{configurable:true,value:h},offsetTop:{configurable:true,value:top}});
   visualViewport.dispatchEvent(new Event(event));
  },[h,top,event]);
  for(const [h,top,event] of [[350,0,'resize'],[350,92,'scroll'],[304,92,'resize']]){
   await viewport(h,top,event);
   await expect.poll(frame).toEqual(mobile?[top,top+h]:restingFrame);
   await expect.poll(readingPosition).toEqual(restingPosition);
   await expect(field).toBeFocused();
   if(mobile){
    // iOS can show the page through its keyboard accessory strip below the visual viewport.
    const covered=await detail.evaluate(el=>{
     const layer=el.closest('.story-reader-layer');
     const bottom=el.querySelector('.modal-footer').getBoundingClientRect().bottom;
     return [8,32,60].every(offset=>document.elementFromPoint(innerWidth/2,bottom+offset)===layer)
      && getComputedStyle(layer).backgroundColor===getComputedStyle(el).backgroundColor;
    });
    assert.ok(covered,'the area under the keyboard accessory strip stays opaque and blocks the feed');
   }
  }
  if(mobile){
   await field.fill('桥边的草稿');
   for(let cycle=2;cycle<=4;cycle++){
    // Alternate a native blur with dismissal that initially retains focus.
    await field.evaluate(el=>el.setSelectionRange(2,2));
    if(cycle%2)await field.blur();
    await viewport(height,0,'resize');
    await expect(trigger).toBeVisible();
    await expect.poll(frame).toEqual(restingFrame);
    await trigger.tap();
    await expect(field).toBeFocused();
    const rects=await page.evaluate(()=>window.commentFocusRects);
    assert.equal(rects.length,cycle);
    assert.ok(rects.at(-1)[0]>=0&&rects.at(-1)[1]<120);
    // Change geometry without dispatching an event, like a delayed iOS notification.
    await viewport(340,55,'pending');
    await expect.poll(frame).toEqual([55,395]);
    await expect.poll(readingPosition).toEqual(restingPosition);
    await expect(field).toHaveValue('桥边的草稿');
    assert.equal(await field.evaluate(el=>el.selectionStart),2);
    await expect.poll(()=>field.evaluate(el=>getComputedStyle(el).opacity)).toBe('1');
    await field.tap();
    assert.equal(await page.evaluate(()=>window.commentFocusRects.length),cycle,'native caret selection keeps focus');
   }
   // Some browsers also shrink CSS viewport units when the keyboard appears.
   await page.setViewportSize({width,height:304});
   await expect.poll(readingPosition).toEqual(restingPosition);
   await page.setViewportSize({width,height});
   // Blur and keyboard dismissal are separate events on iOS.
   await field.blur();
   await viewport(332,92,'resize');
   await expect.poll(readingPosition).toEqual(restingPosition);
  }
  await viewport(height,0,'resize');
  await expect.poll(readingPosition).toEqual(restingPosition);
  await expect.poll(frame).toEqual(restingFrame);
  if(mobile)await trigger.tap();else await field.focus();
  await viewport(350,0,'resize');
  await field.fill('沿江走走');
  await field.dispatchEvent('keydown',{key:'Enter',isComposing:true});
  await field.dispatchEvent('keydown',{key:'Enter',keyCode:229});
  await expect(field).toHaveValue('沿江走走');
  assert.equal(comments.length,0);
  await field.press('Enter');await expect(field).toHaveValue('');
  await field.fill('傍晚见');await detail.getByRole('button',{name:'发送',exact:true}).click();
  if(mobile)await expect(trigger).toHaveText('说说你的想法…');
  else await expect(field).toHaveValue('');
  assert.deepEqual(comments.map(item=>item.body),['沿江走走','傍晚见']);
  await expect(commentCount).toHaveText('2');
  if(!mobile)await field.blur();
  await viewport(height,0,'resize');
  await expect.poll(frame).toEqual(restingFrame);
  const ownComment=detail.locator('.comment').filter({hasText:'傍晚见'});
  const firstLike=detail.locator('.comment').filter({hasText:'沿江走走'}).getByRole('button',{name:/点赞评论/});
  const otherLike=ownComment.getByRole('button',{name:/点赞评论/});
  await expect(firstLike).toHaveText('0');
  await firstLike.click();
  await expect(firstLike).toHaveText('1');
  await expect(firstLike).toHaveAttribute('aria-pressed','true');
  await expect(otherLike).toHaveText('0');
  await firstLike.click();
  await expect(firstLike).toHaveAttribute('aria-pressed','false');
  await expect(firstLike).toHaveText('0');
  const deleteComment=ownComment.getByRole('button',{name:'删除评论'});
  await expect(deleteComment).toBeVisible();
  await expect(ownComment.getByRole('button',{name:'编辑评论'})).toHaveCount(0);
  const [contentBox,deleteBox]=await Promise.all([
   ownComment.locator('.story-comment-content').boundingBox(),deleteComment.boundingBox()
  ]);
  assert.ok(contentBox.x+contentBox.width<=deleteBox.x);
  await deleteComment.scrollIntoViewIfNeeded();
  const readerBody=await detail.locator(':scope > .modal-body').elementHandle();
  const scroll=await readerBody.evaluate(el=>el.scrollTop);
  await deleteComment.click();
  const deleteDialog=page.getByRole('dialog',{name:'删除评论？'});
  await expect(deleteDialog).toBeVisible();
  await expect(detail).toBeVisible();
  await expect(ownComment).toBeVisible();
  await expect(detail.locator('..')).toHaveAttribute('inert','');
  assert.equal(await readerBody.evaluate(el=>el.scrollTop),scroll);
  await deleteDialog.getByRole('button',{name:'取消'}).click();
  await expect(deleteDialog).toBeHidden();
  assert.equal(await readerBody.evaluate(el=>el.scrollTop),scroll);
  await deleteComment.click();
  failCommentDelete=true;
  await deleteDialog.getByRole('button',{name:'确认删除'}).click();
  await expect(deleteDialog.getByRole('alert')).toBeVisible();
  await expect(ownComment).toBeVisible();
  await deleteDialog.getByRole('button',{name:'确认删除'}).click();
  await expect(deleteDialog).toBeHidden();
  await expect(ownComment).toHaveCount(0);
  await expect(detail).toBeVisible();
  assert.equal(await readerBody.evaluate(el=>el.isConnected),true);
  await expect(commentCount).toHaveText('1');
  assert.deepEqual(comments.map(item=>item.body),['沿江走走']);
  const editStory=detail.getByRole('button',{name:'编辑手记'});
  await editStory.scrollIntoViewIfNeeded();
  const beforeEditing=await readerBody.evaluate(el=>el.scrollTop);
  await editStory.click();
  await expect(composer.getByLabel('标题',{exact:true})).toBeEditable();
  await expect(composer.getByLabel('正文',{exact:true})).toBeEditable();
  await expect(composer.getByRole('button',{name:'手记城市 上海'})).toBeVisible();
  assert(await composer.locator('.story-editor-photos').evaluate(photos=>
   photos.getBoundingClientRect().top>=photos.previousElementSibling.getBoundingClientRect().bottom),
   'The edit page places story photos below the writing fields');
  await composer.getByRole('button',{name:'关闭'}).click();
  await expect(detail).toBeVisible();
  assert.deepEqual(await readerBody.evaluate(el=>({connected:el.isConnected,scroll:el.scrollTop})),
   {connected:true,scroll:beforeEditing},'closing the editor restores the same reading position');
  await editStory.click();
  await composer.getByRole('button',{name:'移除照片 2'}).click();await composer.getByRole('button',{name:'保存修改'}).click();
  await expect(detail.locator('.story-photo-slide')).toHaveCount(1);await expect(detail.locator('.story-photo-count')).toHaveCount(0);
  await detail.getByRole('button',{name:'返回'}).click();

  const newTitle='巴黎旅行',newBody='在 RER B 换乘 🚆';
  await openEditor();await publish(newTitle,newBody);
  const newStory=writes.at(-1);
  assert.deepEqual(newStory.images,[]);
  const newCard=page.getByRole('button',{name:newTitle,exact:true});
  await newCard.click();
  await expect(detail.locator('.story-gallery')).toHaveCount(0);
  await expect(detail.locator('.story-body')).toHaveText(newBody);
  await expect(detail.locator('.story-detail-copy > .story-translation')).toHaveCount(0);
  await detail.getByRole('button',{name:'返回'}).click();
  // A legacy cache may contain rewritten Chinese. Keep displaying the original on a fresh visit.
  newStory.translations.zh={title:'巴黎之旅',body:'搭乘 RER B 时换了车。'};
  await page.reload();
  await page.locator('[data-tab="community"]').click();
  await newCard.click();
  await expect(detail.locator('h2')).toHaveText(newTitle);
  await expect(detail.locator('.story-body')).toHaveText(newBody);
  await expect(detail.locator('.story-detail-copy > .story-translation')).toHaveCount(0);
  await detail.getByRole('button',{name:'返回'}).click();
  assert.equal(await page.locator('.story-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
  for(const count of [1,9]){
   await openEditor();
   await composer.locator('input[type=file]').setInputFiles(Array.from({length:count},(_,i)=>file(i+1)));
   await expect(composer.locator('.story-photo-thumb')).toHaveCount(count);
   if(count===9){
    const strip=composer.locator('.story-photo-strip');
    assert.ok(await strip.evaluate(el=>el.scrollWidth>el.clientWidth));
    assert.equal(await strip.locator('.story-photo-thumb').evaluateAll(items=>new Set(items.map(el=>el.offsetTop)).size),1);
    await composer.getByRole('button',{name:'将照片 9 设为封面'}).click();
    await expect.poll(()=>strip.evaluate(el=>el.scrollLeft)).toBeLessThanOrEqual(3);
   }
   const title=count+' 张照片的手记';
   await publish(title,'从清晨走到傍晚。');
   assert.equal(writes.at(-1).images.length,count);
   const card=page.locator('.story-tile').filter({has:page.getByRole('button',{name:title,exact:true})});
   await expect(card.locator('.story-card-cover img')).toHaveAttribute('src',picture(count));
   await card.locator('.story-open').click();
   await expect(detail.locator('.story-photo-slide')).toHaveCount(count);
   await expect(detail.locator('.story-photo-slide img').first()).toHaveAttribute('src',detailPreview(picture(count)));
   if(count===1){
    await detail.getByRole('button',{name:'查看第 1 张手记原图',exact:true}).click();
    await expect(originals.getByRole('img',{name:'手记原图 1',exact:true})).toHaveAttribute('src',picture(1));
    await expect(originals.getByRole('button',{name:'下一张',exact:true})).toHaveCount(0);
    await originals.getByRole('button',{name:'关闭',exact:true}).click();
   }
   await detail.getByRole('button',{name:'返回'}).click();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',width+'×'+height,mobile?'touch':'desktop','publish, cover, text, album, likes, comments and editing');
 }finally{await context.close();}
}
try{await exercise(320,680,true);await exercise(390,844,true);await exercise(1280,880,false);}finally{await browser.close();}
