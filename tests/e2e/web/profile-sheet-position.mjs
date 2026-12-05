import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {expect} from '@playwright/test';
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';const out=resolve('artifacts/profile-sheet-position');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']});const checks=[],reports=[];
const check=(value,label)=>{assert(value,label);checks.push(label);};
try{
 for(const width of [390,1280]){
  const user={id:'sheet-fixture',name:'页面位置测试',avatar:'',bio:'喜欢散步、摄影和海边的日常。',verified:true,providerStatus:'none',role:'user',accountType:'individual',tags:['摄影','咖啡','城市漫步'],cityIds:['city-paris'],priceRange:{min:80,max:120,currency:'CNY',unit:'day'}};
  const layout={schemaVersion:1,theme:'nocturne',accent:'#DBB473',blocks:[{id:'intro',type:'intro',span:2,size:'compact'},{id:'gallery',type:'gallery',span:2,size:'expanded',refs:Array.from({length:6},(_,i)=>`/api/v1/fixture/${i}.svg`)},{id:'photo-caption',type:'gallery',span:2,size:'expanded',title:'这张照片背后的故事',content:'一段已保存的故事。',refs:['/api/v1/fixture/0.svg']}]};
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:width===390,isMobile:width===390});
  await context.addInitScript(user=>{sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));localStorage.setItem('ourworld.locale','zh');},user);
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}));await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/api/v1/**',route=>{
   const path=new URL(route.request().url()).pathname.replace('/api/v1','');
   if(path.startsWith('/fixture/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="navy"/></svg>'});
   const json=path.startsWith('/users/')?{user,layout,posts:[],packages:[],reviews:[],places:[]}:path==='/profile/draft'?{revision:1,publishedRevision:1,layout}:path==='/me'?user:{items:[]};return route.fulfill({json});
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);await page.goto(base);await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  const editable='textarea,input:not([type]),input[type=text],input[type=number],input[type=url],input[type=search]';
  const screenTop=dialog=>dialog.evaluate(element=>Math.round(element.getBoundingClientRect().top-visualViewport.offsetTop));
  const checkKeyboard=async(dialog,fields=dialog.locator(editable))=>{
   await dialog.evaluate(element=>Promise.allSettled(element.getAnimations().map(animation=>animation.finished)));
   await expect(page.locator('html')).toHaveCSS('overflow-y','clip');
   await expect(page.locator('.mobile-app')).toHaveCSS('overflow-y','clip');
   const original=await screenTop(dialog);
   const controls=await fields.all();
   assert(controls.length>0,'the editor has a keyboard input');
   const checkFrame=async(height,top,event)=>{
    await page.evaluate(([height,offsetTop,event])=>{
     Object.defineProperties(visualViewport,{height:{configurable:true,value:height},offsetTop:{configurable:true,value:offsetTop}});
     if(event)visualViewport.dispatchEvent(new Event(event));
    },[height,top,event]);
    await expect.poll(()=>dialog.evaluate(element=>{
     const rect=element.getBoundingClientRect();
     return [Math.round(rect.top-visualViewport.offsetTop),rect.bottom<=visualViewport.offsetTop+visualViewport.height+1,
      window.scrollY,document.querySelector('.mobile-app').scrollTop];
    })).toEqual([original,true,0,0]);
   };
   const checkField=async field=>{
    await expect(field).toBeFocused();
    assert(await field.evaluate(element=>parseFloat(getComputedStyle(element).fontSize)>=16),'text inputs do not trigger native focus zoom');
    await expect.poll(()=>field.evaluate(element=>{
     const rect=element.getBoundingClientRect();
     const scroller=element.closest('.modal-body,.profile-about-editor-body')??element.closest('.life-puzzle-story')?.closest('.tab-panel');
     const area=scroller?.getBoundingClientRect();
     const top=Math.max(visualViewport.offsetTop,area?.top??0);
     const bottom=Math.min(visualViewport.offsetTop+visualViewport.height,area?.bottom??Infinity);
     return rect.top>=top-1&&rect.bottom<=bottom+1?null:{field:element.getAttribute('aria-label')??element.labels?.[0]?.textContent,top,bottom,fieldTop:rect.top,fieldBottom:rect.bottom};
    })).toBeNull();
   };
   for(const field of [...controls,controls[0]]){
    await field.tap();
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
   await page.evaluate(()=>{
    delete visualViewport.height;
    delete visualViewport.offsetTop;
    visualViewport.dispatchEvent(new Event('resize'));
   });
   check(true,`keyboard resize and delayed pan preserve the editor position for all ${controls.length} text fields`);
  };
  for(const [button,title] of [['编辑个人简介','编辑个人简介'],['编辑爱好','我的爱好']]){
   const trigger=page.getByRole('button',{name:button,exact:true});await trigger.scrollIntoViewIfNeeded();const before=await page.locator('.tab-panel:has(.owner-profile-page)').evaluate(element=>element.scrollTop);await trigger.click();
   const dialog=page.getByRole('dialog',{name:title,exact:true});await dialog.waitFor();
   const samples=await dialog.evaluate(async element=>{
    const samples=[],start=performance.now();await new Promise(resolve=>{const frame=()=>{const rect=element.getBoundingClientRect(),backdrop=element.parentElement;samples.push({top:rect.top,bottom:rect.bottom,scrollTop:backdrop.scrollTop});if(performance.now()-start<550)requestAnimationFrame(frame);else resolve();};requestAnimationFrame(frame);});return samples;
   });
   const position=await dialog.evaluate(element=>{const rect=element.getBoundingClientRect();return {top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right,width:innerWidth,height:innerHeight};});
   reports.push({width,title,before,position,samples});console.log(JSON.stringify({width,title,position,minTop:Math.min(...samples.map(sample=>sample.top)),maxBackdropScroll:Math.max(...samples.map(sample=>sample.scrollTop))}));
   check(samples.every(sample=>sample.top>=-1&&sample.scrollTop===0),`${width}/${title}: opening does not scroll or fly above the viewport`);
   check(position.top>=0&&position.bottom<=position.height+1&&position.left>=-1&&position.right<=position.width+1,`${width}/${title}: editor settles fully inside the viewport`);
   if(width===390&&title==='编辑个人简介'){
    await dialog.getByRole('textbox',{name:'个人简介',exact:true}).focus();await page.setViewportSize({width,height:500});
    await page.waitForTimeout(150);const bounds=await dialog.boundingBox();check(bounds.y>=0&&bounds.y+bounds.height<=501,'editor remains on screen after keyboard-sized viewport changes');await page.setViewportSize({width,height:844});
    await dialog.getByRole('textbox',{name:'个人简介',exact:true}).blur();
   }
   if(width===390)await checkKeyboard(dialog);
   await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   check(Math.abs((await page.locator('.tab-panel:has(.owner-profile-page)').evaluate(element=>element.scrollTop))-before)<2,`${width}/${title}: closing restores focus without moving the profile`);
  }
  if(width===390){
   await page.getByRole('button',{name:'编辑我的基本信息',exact:true}).click();
   const details=page.getByRole('dialog',{name:'让别人认识你',exact:true});
   await details.waitFor();
   await details.getByRole('button',{name:'添加链接',exact:true}).click();
   await checkKeyboard(details);
   for(const title of ['服务语言','服务城市']){
    await details.getByRole('button',{name:new RegExp('^'+title)}).click();
    const picker=page.getByRole('dialog',{name:title,exact:true});
    await checkKeyboard(picker);
    await picker.getByRole('button',{name:'返回',exact:true}).click();
    await picker.waitFor({state:'hidden'});
   }
   await details.getByRole('button',{name:'关闭',exact:true}).click();
   await details.waitFor({state:'hidden'});
   await page.getByRole('button',{name:'编辑照片墙标语',exact:true}).click();
   const gallery=page.getByRole('dialog',{name:'我的照片',exact:true});
   await checkKeyboard(gallery);
   await gallery.getByRole('button',{name:'关闭',exact:true}).click();
   await gallery.waitFor({state:'hidden'});
   for(const [button,title] of [['编辑 学校与学历','学校与学历'],[/^身份与服务审核/,'让信任慢慢建立']]){
    await page.getByRole('button',{name:button,exact:typeof button==='string'}).click();
    const editor=page.getByRole('dialog',{name:title,exact:true});
    await checkKeyboard(editor);
    await editor.getByRole('button',{name:'关闭',exact:true}).click();
   }
   await page.getByRole('button',{name:'我的服务套餐',exact:true}).click();
   await page.getByRole('button',{name:'发布服务',exact:true}).click();
   const service=page.getByRole('dialog',{name:'服务详情',exact:true});
   await checkKeyboard(service);
   await service.getByRole('button',{name:'关闭',exact:true}).click();
   await page.getByRole('dialog',{name:'可以一起体验的事',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
   await page.getByRole('button',{name:'编辑第 1 块拼图',exact:true}).click();
   const puzzle=page.locator('.life-puzzle-story');
   await puzzle.locator('summary').click();
   await expect(puzzle.locator(editable).first()).toBeEnabled();
   await checkKeyboard(page.locator('.mobile-app'),puzzle.locator(editable));
   await page.getByRole('button',{name:'完成编辑',exact:true}).click();
  }
  await context.close();
 }
 await writeFile(resolve(out,'report.json'),JSON.stringify({passed:true,checks,reports},null,2));console.log(`profile-sheet-position: ${checks.length} checks passed`);
}catch(error){await writeFile(resolve(out,'report.json'),JSON.stringify({passed:false,error:error.message,checks,reports},null,2));throw error;}finally{await browser.close();}
