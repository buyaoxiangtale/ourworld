import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import sharp from 'sharp';
import {chromium,webkit} from 'playwright';
import {expect} from '@playwright/test';
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';const out=resolve('artifacts/profile-sheet-position');await mkdir(out,{recursive:true});
const browser=await (process.env.YOTRIP_BROWSER==='webkit'?webkit.launch({executablePath:process.env.YOTRIP_WEBKIT_BINARY}):chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']}));const checks=[],reports=[];
const check=(value,label)=>{assert(value,label);checks.push(label);};
try{
 for(const width of [390,1280]){
  const user={id:'sheet-fixture',email:'sheet-fixture@example.test',emailVerified:false,name:'页面位置测试',signature:'城市散步和摄影',avatar:'/api/v1/fixture/avatar.svg',bio:'喜欢散步、摄影和海边的日常。',bioBackground:{fileId:'background',image:'/api/v1/fixture/background.svg',opacity:65},verified:true,guideVerified:true,providerStatus:'approved',role:'user',accountType:'guide',experienceYears:4,rating:4.5,quote:'含交通',languages:['English'],tags:['摄影','咖啡','城市漫步'],cityIds:['city-paris'],priceRange:{min:80,max:120,currency:'CNY',unit:'day'}};
  const layout={schemaVersion:1,theme:'nocturne',accent:'#DBB473',blocks:[{id:'intro',type:'intro',span:2,size:'compact'},{id:'gallery',type:'gallery',span:2,size:'expanded',refs:Array.from({length:6},(_,i)=>`/api/v1/fixture/${i}.svg`)},{id:'photo-caption',type:'gallery',span:2,size:'expanded',title:'这张照片背后的故事',content:'一段已保存的故事。',refs:['/api/v1/fixture/0.svg']}]};
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:width===390,isMobile:width===390});
  await context.addInitScript(({user,mobile})=>{
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
   localStorage.setItem('ourworld.locale','zh');
   if(mobile){
    // Emulate iOS input handling even when the headless host has no touch hardware.
    if(!navigator.maxTouchPoints)Object.defineProperty(navigator,'maxTouchPoints',{value:1});
    const supports=CSS.supports.bind(CSS);
    CSS.supports=(...args)=>args[0]==='-webkit-touch-callout'&&args[1]==='none'||supports(...args);
   }
  },{user,mobile:width===390});
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}));await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  const resetRequests=[];
  const patches=[];let failSave=false;
  await context.route('**/api/v1/**',route=>{
   const path=new URL(route.request().url()).pathname.replace('/api/v1','');
   if(path==='/auth/reset'){
    resetRequests.push(Object.keys(route.request().postDataJSON()).sort());
    return route.fulfill({json:{ok:true}});
   }
   if(path==='/health')return route.fulfill({json:{credentialPhotos:true}});
   if(path.startsWith('/fixture/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="navy"/></svg>'});
   if(path==='/me'&&route.request().method()==='PATCH'){
    const patch=route.request().postDataJSON();patches.push(patch);
    if(failSave){failSave=false;return route.fulfill({status:503,json:{message:'稍后重试'}});}
    Object.assign(user,patch);
   }
   const json=path.startsWith('/users/')?{user,layout,posts:[],packages:[],reviews:[{id:'review',rating:5,body:'体验很好',author:{name:'旅人'}}],places:[{id:'city-paris',kind:'city',country:'France',name:{zh:'巴黎',en:'Paris'},aliases:[]}]}:path==='/profile/draft'?{revision:1,publishedRevision:1,layout}:path==='/me'?user:{items:[]};return route.fulfill({json});
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);await page.goto(base);await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  const overview=page.locator('.owner-overview');
  await expect(overview.locator('[data-profile-chip]')).toHaveCount(4);
  await expect(overview.locator('[data-profile-chip="years"]')).toHaveCount(0);
  await expect(overview.locator('[data-profile-chip="cities"]')).toHaveText('巴黎');
  await expect(overview.locator('[data-profile-chip="languages"]')).toHaveText('英语');
  await expect(overview.locator('.profile-journey-stats dd')).toHaveCount(2);
  await expect(overview.locator('.profile-reviews')).toHaveCount(0);
  const editProfile=page.getByRole('button',{name:'编辑主页',exact:true});
  const finishEditing=page.getByRole('button',{name:'完成编辑主页',exact:true});
  const suppliedPhotos=overview.locator('.owner-avatar img,.profile-bio-background,.life-puzzle-svg image,.photo-wall-image img');
  const avatar=overview.locator('.owner-avatar img');
  await avatar.evaluate(img=>img.decode());
  await expect(suppliedPhotos).toHaveCount(10);
  const renderedPhotos=await suppliedPhotos.elementHandles();
  const checkPhotos=async(mode)=>{
   const samePhotos=await suppliedPhotos.evaluateAll((photos,before)=>photos.length===before.length&&photos.every((photo,index)=>photo===before[index]),renderedPhotos);
   check(samePhotos,`${width}: ${mode} keeps the avatar, bio background, puzzle and photo wall image elements`);
  };
  await editProfile.click();
  await expect(finishEditing).toBeVisible();
  await expect(overview.getByRole('button',{name:'更换头像',exact:true})).toBeVisible();
  check(await avatar.evaluate((img,before)=>img===before&&img.complete&&img.naturalWidth>0,renderedPhotos[0]),`${width}: entering edit mode preserves the decoded avatar`);
  await checkPhotos('entering edit mode');
  await finishEditing.click();
  await expect(editProfile).toBeVisible();
  await checkPhotos('leaving edit mode');
  await editProfile.click();
  await expect(overview.locator('button:is([data-profile-chip="price"],[data-profile-chip="quote"])')).toHaveCount(2);
  for(const field of ['cities','languages']){
   await expect(overview.locator(`button[data-profile-chip="${field}"]`)).toHaveCSS('border-top-style','none');
  }
  await expect(overview.locator('.profile-reviews')).toHaveCount(0);
  const editable='textarea,input:not([type]),input[type=text],input[type=number],input[type=url],input[type=search],input[type=password]';
  const ownerPanel=page.locator('.tab-panel:has(>.owner-profile-page)');
  const setKeyboardViewport=(height,top,event)=>page.evaluate(([height,offsetTop,event])=>{
   Object.defineProperties(visualViewport,{height:{configurable:true,value:height},offsetTop:{configurable:true,value:offsetTop},pageTop:{configurable:true,value:scrollY+offsetTop}});
   if(event)visualViewport.dispatchEvent(new Event(event));
  },[height,top,event]);
  const frameOnEvent=(dialog,height,offsetTop,event,visibleTop=offsetTop,centered=false)=>dialog.evaluate((element,{height,offsetTop,event,visibleTop,centered})=>{
   Object.defineProperties(visualViewport,{height:{configurable:true,value:height},offsetTop:{configurable:true,value:offsetTop},pageTop:{configurable:true,value:scrollY+visibleTop}});
   visualViewport.dispatchEvent(new Event(event));
   const rect=element.getBoundingClientRect();
   const y=centered?(rect.top+rect.bottom-height)/2:rect.top;
   const distance=y-visibleTop;
   return [Math.round(centered?Math.abs(distance):distance),rect.bottom<=visibleTop+height+1];
  },{height,offsetTop,event,visibleTop,centered});
  const resetKeyboardViewport=()=>page.evaluate(()=>{
   delete visualViewport.height;
   delete visualViewport.offsetTop;
   delete visualViewport.pageTop;
   visualViewport.dispatchEvent(new Event('resize'));
  });
  const waitForRestingViewport=()=>expect.poll(()=>page.evaluate(()=>
   [document.documentElement.style.getPropertyValue('--app-height'),document.documentElement.hasAttribute('data-soft-keyboard')]
  )).toEqual(['844px',false]);
  const checkCentered=async dialog=>{
   await expect.poll(()=>dialog.evaluate(element=>{
    const {top,bottom,left,right}=element.getBoundingClientRect();
    const viewport=window.visualViewport;
    return [
     Math.round(Math.abs((left+right-viewport.width)/2-viewport.offsetLeft)),
     Math.round(Math.abs((top+bottom-viewport.height)/2-viewport.offsetTop)),
    ];
   })).toEqual([0,0]);
  };
  const avatarButton=overview.getByRole('button',{name:'更换头像',exact:true});
  await avatarButton.click();
  const avatarDialog=page.getByRole('dialog',{name:'编辑头像',exact:true});
  await checkCentered(avatarDialog);
  await avatarDialog.getByRole('button',{name:'关闭',exact:true}).click();
  await avatarDialog.waitFor({state:'hidden'});
  const checkKeyboard=async(dialog,fullPage=false)=>{
   await dialog.evaluate(element=>Promise.allSettled(element.getAnimations().map(animation=>animation.finished)));
   if(!fullPage)await checkCentered(dialog);
   await expect(page.locator('html')).toHaveCSS('overflow-y','clip');
   await expect(page.locator('.mobile-app')).toHaveCSS('overflow-y','clip');
   const restingPanelHeight=await ownerPanel.evaluate(element=>element.clientHeight);
   const controls=await dialog.locator(editable).filter({visible:true}).all();
   assert(controls.length>0,'the editor has a keyboard input');
   const checkFrame=async(height,top,event)=>{
    // Resize and pan may arrive as separate events within one keyboard animation.
    // Test the first layout after each event instead of only its settled position.
    if(event)assert.deepEqual(await frameOnEvent(dialog,height,top,event,top,!fullPage),[0,true]);
    else await setKeyboardViewport(height,top);
    await expect.poll(()=>dialog.evaluate((element,fullPage)=>{
     const rect=element.getBoundingClientRect();
     const y=fullPage?rect.top:(rect.top+rect.bottom-visualViewport.height)/2;
     const distance=y-visualViewport.offsetTop;
     return [Math.round(Math.abs(distance)),rect.bottom<=visualViewport.offsetTop+visualViewport.height+1,
      window.scrollY,document.querySelector('.mobile-app').scrollTop,
      document.querySelector('.tab-panel:has(>.owner-profile-page)').clientHeight];
    },fullPage)).toEqual([0,true,0,0,restingPanelHeight]);
   };
   const checkField=async field=>{
    await expect(field).toBeFocused();
    assert(await field.evaluate(element=>parseFloat(getComputedStyle(element).fontSize)>=16),'text inputs do not trigger native focus zoom');
    await expect.poll(()=>field.evaluate(element=>{
     const rect=element.getBoundingClientRect();
     const scroller=element.closest('.modal-body,.profile-about-editor-body,.profile-edit-scroll');
     const area=scroller?.getBoundingClientRect();
     const top=Math.max(visualViewport.offsetTop,area?.top??0);
     const bottom=Math.min(visualViewport.offsetTop+visualViewport.height,area?.bottom??Infinity);
     return rect.top>=top-1&&rect.bottom<=bottom+1?null:{field:element.getAttribute('aria-label')??element.labels?.[0]?.textContent,top,bottom,fieldTop:rect.top,fieldBottom:rect.bottom};
    })).toBeNull();
   };
   for(const field of [...controls,controls[0]]){
    await field.tap();
    await checkFrame(802,0,'resize');
    await checkFrame(420,28,'resize');
    await checkFrame(360,73);
    await checkField(field);
    if(field===controls.at(-1)&&controls.length>1){
     await controls[0].tap();
     await checkFrame(390,48);
     await checkField(controls[0]);
    }
    await checkFrame(765,18,'scroll');
    await checkFrame(844,0);
    await page.evaluate(()=>document.activeElement.blur());
   }
   await controls[0].tap();
   await checkFrame(360,55,'resize');
   await controls[0].blur();
   await checkFrame(740,18,'scroll');
   await checkFrame(790,8,'resize');
   await checkFrame(844,0,'scroll');
   await resetKeyboardViewport();
   await waitForRestingViewport();
   check(true,`keyboard resize and delayed pan preserve the editor position for all ${controls.length} text fields`);
  };
  for(const [button,title] of [['编辑个人简介','编辑个人简介'],['编辑爱好','我的爱好']]){
   const trigger=page.getByRole('button',{name:button,exact:true});await trigger.scrollIntoViewIfNeeded();const before=await page.locator('.tab-panel:has(.owner-profile-page)').evaluate(element=>element.scrollTop);await trigger.click();
   const dialog=page.getByRole('dialog',{name:title,exact:true});await dialog.waitFor();
   const fullPage=title==='我的爱好';
   if(!fullPage){
    await expect(dialog.getByText(/用一种语言写即可|个人简介提示/)).toHaveCount(0);
    await expect(dialog.getByRole('heading',{name:'简介背景',exact:true})).toBeVisible();
   }
   const samples=await dialog.evaluate(async element=>{
    const samples=[],start=performance.now();await new Promise(resolve=>{const frame=()=>{const rect=element.getBoundingClientRect(),backdrop=element.parentElement;samples.push({top:rect.top,bottom:rect.bottom,scrollTop:backdrop.scrollTop});if(performance.now()-start<550)requestAnimationFrame(frame);else resolve();};requestAnimationFrame(frame);});return samples;
   });
   const position=await dialog.evaluate(element=>{const rect=element.getBoundingClientRect();return {top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right,width:innerWidth,height:innerHeight};});
   reports.push({width,title,before,position,samples});console.log(JSON.stringify({width,title,position,minTop:Math.min(...samples.map(sample=>sample.top)),maxBackdropScroll:Math.max(...samples.map(sample=>sample.scrollTop))}));
   if(fullPage){
    await expect(page.locator('.app-shell')).toBeHidden();
    const frame=await page.locator('.app-shell').evaluate(element=>{
     const {top,bottom,left,right}=element.getBoundingClientRect();return {top,bottom,left,right};
    });
    check(Object.entries(frame).every(([edge,value])=>Math.abs(position[edge]-value)<1),`${width}/${title}: the editor fills the app frame`);
   }else check(samples.every(sample=>sample.top>=-1&&sample.scrollTop===0&&Math.abs(sample.top+sample.bottom-position.height)<2),`${width}/${title}: the editor stays centered during the opening animation`);
   check(position.top>=0&&position.bottom<=position.height+1&&position.left>=-1&&position.right<=position.width+1,`${width}/${title}: editor settles fully inside the viewport`);
   if(width===390&&title==='编辑个人简介'){
    await dialog.getByRole('textbox',{name:'个人简介',exact:true}).focus();await page.setViewportSize({width,height:500});
    await page.waitForTimeout(150);const bounds=await dialog.boundingBox();check(bounds.y>=0&&bounds.y+bounds.height<=501,'editor remains on screen after keyboard-sized viewport changes');await page.setViewportSize({width,height:844});
    await dialog.getByRole('textbox',{name:'个人简介',exact:true}).blur();
    await waitForRestingViewport();
   }
   if(width===390){
    await checkKeyboard(dialog,fullPage);
    if(fullPage){
     await dialog.getByRole('tab',{name:'照片与介绍',exact:true}).click();
     await checkKeyboard(dialog,fullPage);
    }
   }
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   check(Math.abs((await page.locator('.tab-panel:has(.owner-profile-page)').evaluate(element=>element.scrollTop))-before)<2,`${width}/${title}: closing restores focus without moving the profile`);
  }
  if(width===390){
   const snapshot=()=>ownerPanel.evaluate(element=>[element.scrollTop,element.clientHeight]);
   async function centeredField(title,role,label=title){
    const dialog=page.getByRole('dialog',{name:title,exact:true});
    const field=dialog.getByRole(role,{name:label,exact:true});
    const resting=await snapshot();
    for(let attempt=0;attempt<2;attempt++){
     await field.tap();
     for(const [height,offset,visibleTop] of [[802,0,0],[420,54,28],[340,73,73],[765,18,18]]){
      const geometry=await dialog.evaluate((element,[height,offset,visibleTop])=>{
       Object.defineProperties(visualViewport,{
        height:{configurable:true,value:height},offsetTop:{configurable:true,value:offset},
        pageTop:{configurable:true,value:scrollY+visibleTop},
       });
       visualViewport.dispatchEvent(new Event('resize'));
       const sheet=element.getBoundingClientRect();
      return [Math.round(Math.abs((sheet.top+sheet.bottom-height)/2-visibleTop)),Math.round(document.querySelector('.app-shell').getBoundingClientRect().top-visibleTop)];
      },[height,offset,visibleTop]);
      assert.deepEqual(geometry,[0,0],title+' stays centered above the keyboard while the background stays fixed');
      assert.deepEqual(await snapshot(),resting);
      await expect(field).toBeFocused();
     }
     await resetKeyboardViewport();
     await waitForRestingViewport();
     await expect(field).not.toBeFocused();
     assert.deepEqual(await snapshot(),resting);
    }
    return [dialog,field];
   }
   await page.getByRole('button',{name:'编辑个性签名'}).click();
   const [signatureDialog,signature]=await centeredField('个性签名','textbox');
   await signature.fill('留在输入框的签名');
   failSave=true;
   await signatureDialog.getByRole('button',{name:'保存',exact:true}).click();
   await expect(signatureDialog.getByRole('alert')).toBeVisible();
   await expect(signature).toHaveValue('留在输入框的签名');
   await signatureDialog.getByRole('button',{name:'保存',exact:true}).click();
   await expect(signatureDialog).toBeHidden();
   assert.deepEqual(patches.slice(-2),Array(2).fill({signature:'留在输入框的签名'}));

   await page.getByRole('button',{name:'编辑 服务价格'}).click();
   const rates=page.getByRole('dialog',{name:'服务价格',exact:true});
   await checkCentered(rates);
   await expect(rates.getByLabel('计价单位',{exact:true}).locator('option:not([value=""])')).toHaveText(['小时','半日','天','次']);
   for(const [title,value] of [['报价下限','200'],['报价上限','250.25']]){
    await rates.getByRole('button',{name:title,exact:true}).click();
    const [dialog,field]=await centeredField(title,'spinbutton');
    await field.fill(value);
    await dialog.getByRole('button',{name:'确定',exact:true}).click();
    await expect(rates.getByRole('button',{name:title,exact:true})).toBeFocused();
    if(title==='报价下限')await expect(rates.getByRole('button',{name:'保存',exact:true})).toBeDisabled();
    assert.equal(patches.length,2);
   }
   await rates.getByRole('button',{name:'保存',exact:true}).click();
   await expect(rates).toBeHidden();
   assert.deepEqual(patches.at(-1),{priceRange:{min:200,max:250.25,currency:'CNY',unit:'day'}});
   check(true,'signature and rate bounds stay centered through keyboard transitions, with independent and atomic saves');
   for(const [button,title] of [['编辑 语言','语言'],['编辑 所在城市','所在城市']]){
    await page.getByRole('button',{name:button,exact:true}).click();
    const picker=page.getByRole('dialog',{name:title,exact:true});
    await checkKeyboard(picker,true);
    await picker.getByRole('button',{name:'返回',exact:true}).click();
    await picker.waitFor({state:'hidden'});
   }
   const editGallery=page.getByRole('button',{name:'编辑我的足迹介绍',exact:true});
   await editGallery.click();
   const gallery=page.getByRole('dialog',{name:'编辑我的足迹',exact:true});
   await checkKeyboard(gallery,true);
   await gallery.getByRole('button',{name:'返回',exact:true}).click();
   await gallery.waitFor({state:'hidden'});
   await expect(editGallery).toBeFocused();
   for(const [button,title] of [['编辑 学校与学历','学校与学历'],['旅行社资质认证','旅行社资质认证']]){
    await page.getByRole('button',{name:button,exact:typeof button==='string'}).click();
    const editor=page.getByRole('dialog',{name:title,exact:true});
    if(title==='学校与学历')await centeredField(title,'textbox','学校');
    else{
     await expect(editor.getByRole('button',{name:'选择一张资质证照片'})).toBeVisible();
     await expect(editor.locator(editable)).toHaveCount(0);
     await checkCentered(editor);
    }
    await editor.getByRole('button',{name:'关闭',exact:true}).click();
   }
   await page.getByRole('button',{name:'我的服务套餐',exact:true}).click();
   await page.getByRole('button',{name:'发布服务',exact:true}).click();
   const service=page.getByRole('dialog',{name:'服务详情',exact:true});
   const packageManager=page.locator('.service-packages-dialog');
   await expect(packageManager).toHaveCSS('visibility','visible');
   const packageTitle=service.getByLabel('名称',{exact:true});
   await packageTitle.tap();
   await setKeyboardViewport(390,42,'resize');
   await checkCentered(service);
   await expect(packageManager).toHaveCSS('visibility','hidden');
   const keyboardEdge=await page.evaluate(()=>{
    const frame=document.querySelector('.app-frame');
    const shield=getComputedStyle(frame,'::after');
    const pageColor=getComputedStyle(document.querySelector('.owner-profile-page')).backgroundColor;
    return {top:parseFloat(shield.top),height:parseFloat(shield.height),color:shield.backgroundColor,pageColor};
   });
   assert.equal(keyboardEdge.top,432);
   assert.ok(keyboardEdge.height>=844-390);
   assert.equal(keyboardEdge.color,keyboardEdge.pageColor);
   const patch=await page.screenshot({scale:'css',clip:{x:Math.floor(width/2),y:449,width:1,height:1}});
   const pixel=await sharp(patch).removeAlpha().raw().toBuffer();
   assert.deepEqual([...pixel],keyboardEdge.pageColor.match(/\d+/g).map(Number),'the area below the form is painted with the opaque app background');
   await packageTitle.blur();await resetKeyboardViewport();await waitForRestingViewport();
   await expect(packageManager).toHaveCSS('visibility','visible');
   await checkKeyboard(service);
   await service.getByRole('button',{name:'选择服务城市',exact:true}).click();
   const packageCities=page.getByRole('dialog',{name:'服务城市',exact:true});
   await checkKeyboard(packageCities);
   await packageCities.getByRole('button',{name:'返回',exact:true}).click();
   await packageCities.waitFor({state:'hidden'});
   await service.getByRole('button',{name:'关闭',exact:true}).click();
   await page.getByRole('dialog',{name:'我的服务套餐',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
   await page.getByRole('button',{name:'编辑第 1 块拼图',exact:true}).click();
   const puzzle=page.locator('.life-puzzle-editor');
   await expect(puzzle.getByRole('slider',{name:'缩放'})).toBeEnabled();
   await expect(puzzle.locator(editable)).toHaveCount(0);
   await page.getByRole('button',{name:'完成编辑',exact:true}).click();

   await page.getByRole('button',{name:'去发布',exact:true}).click();
   const composer=page.getByRole('dialog',{name:'写手记',exact:true});
   await composer.waitFor();
   const composerTop=()=>composer.evaluate(element=>Math.round(element.getBoundingClientRect().top));
   const restingComposerTop=await composerTop();
   for(const name of ['标题','正文','标题']){
    const field=composer.getByRole('textbox',{name,exact:true});
    await field.tap();
    await setKeyboardViewport(420,0,'resize');
    await setKeyboardViewport(360,54,'scroll');
    await expect(field).toBeFocused();
    await expect.poll(composerTop).toBe(restingComposerTop);
   }
   await composer.getByRole('button',{name:'收起键盘',exact:true}).click();
   await resetKeyboardViewport();
   await waitForRestingViewport();
   await expect.poll(composerTop).toBe(restingComposerTop);
   await composer.getByRole('button',{name:'关闭',exact:true}).click();
   await composer.waitFor({state:'hidden'});
   check(true,'the story composer opened from the profile remains still when switching text fields and dismissing the keyboard');

  }
  await page.getByRole('button',{name:'设置',exact:true}).click();
  const settings=page.getByRole('dialog',{name:'设置',exact:true});
  for(const name of ['验证邮箱','修改密码']){
   await settings.getByRole('button',{name,exact:true}).click();
   const dialog=page.getByRole('dialog',{name,exact:true});
   await dialog.waitFor();
   await checkCentered(dialog);
   if(width===390)await checkKeyboard(dialog);
   if(name==='验证邮箱'){
    await dialog.getByRole('button',{name:'关闭',exact:true}).click();
    continue;
   }
   const update=dialog.getByRole('button',{name:'更新密码'});
   const password=dialog.getByLabel('新密码',{exact:true});
   const confirm=dialog.getByLabel('确认新密码',{exact:true});
   const sample=crypto.randomUUID();
   await dialog.locator('input[autocomplete="one-time-code"]').fill('123456');
   await password.fill(sample);
   await expect(update).toBeDisabled();
   await confirm.fill(sample+'x');
   await expect(dialog.getByRole('alert')).toContainText('两次输入的密码不一致');
   await expect(update).toBeDisabled();
   await dialog.locator('form').evaluate(form=>form.requestSubmit());
   await confirm.fill(sample);
   await expect(dialog.getByRole('alert')).toHaveCount(0);
   await expect(update).toBeEnabled();
   await password.fill(sample+'y');
   await expect(update).toBeDisabled();
   await password.fill(sample);
   assert.deepEqual(resetRequests,[]);
   await update.click();
   await expect.poll(()=>resetRequests).toEqual([['code','email','password']]);
  }
  check(true,`${width}: account dialogs center and password confirmation stays local`);
  await context.close();
 }
 await writeFile(resolve(out,'report.json'),JSON.stringify({passed:true,checks,reports},null,2));console.log(`profile-sheet-position: ${checks.length} checks passed`);
}catch(error){await writeFile(resolve(out,'report.json'),JSON.stringify({passed:false,error:error.message,checks,reports},null,2));throw error;}finally{await browser.close();}
