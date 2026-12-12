import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {preview} from 'vite';
import {chromium} from 'playwright';
const root=resolve(import.meta.dirname,'../../..'),out=resolve(root,'artifacts/profile-items');await mkdir(out,{recursive:true});
const server=process.env.YOTRIP_WEB_URL?null:await preview({configFile:false,root:resolve(root,'apps/web'),preview:{host:'127.0.0.1',port:5191,strictPort:true}});
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:5191';const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']});
const checks=[],errors=[];const check=(value,label)=>{assert(value,label);checks.push(label);};
const singleFocus=el=>{
 const style=getComputedStyle(el);
 return style.borderTopColor==='rgba(0, 0, 0, 0)'&&style.outlineStyle==='solid'&&style.outlineWidth==='2px'&&style.boxShadow==='none';
};
const city=(id,zh,en,country,aliases=[])=>({id,kind:'city',name:{zh,en},country,aliases,lat:0,lng:0,description:{zh:'',en:''},image:''});
const cities=[city('city-paris','巴黎','Paris','France',['city of light']),city('city-shanghai','上海','Shanghai','China'),city('city-sao-paulo','圣保罗','São Paulo','Brazil'),...Array.from({length:267},(_,i)=>city(`city-fixture-${i}`,`收录城市 ${i}`,`Catalogue city ${i}`,'China'))];
const countries=[{id:'country-france',kind:'country',country:'France',name:{zh:'法国',en:'France'}},{id:'country-china',kind:'country',country:'China',name:{zh:'中国',en:'China'}},{id:'country-brazil',kind:'country',country:'Brazil',name:{zh:'巴西',en:'Brazil'}}];
try{
 for(const width of [360,390,430]){
  const user={id:'items-fixture',name:'测试旅人',avatar:'',bio:'',verified:true,providerStatus:'approved',accountType:'guide',role:'user',age:null,tags:[],cityIds:['city-paris'],experienceYears:0,languages:['English'],priceRange:{min:80,max:120,currency:'CNY',unit:'day'},quote:'含交通'};const patches=[],offsets=[];let failSave=false,failEducationSave=false;
  const context=await browser.newContext({viewport:{width,height:844},locale:'zh-CN'});
  await context.addInitScript(user=>{sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));localStorage.setItem('ourworld.locale','zh');},user);
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}));await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/api/v1/**',route=>{
   const url=new URL(route.request().url()),path=url.pathname.replace('/api/v1','');let json={items:[]};
   if(path.startsWith('/users/'))json={user,layout:null,packages:[],posts:[],reviews:[],places:cities.filter(city=>user.cityIds.includes(city.id))};
   else if(path==='/places'){const data=url.searchParams.get('kind')==='country'?countries:cities;const offset=Number(url.searchParams.get('offset')||0);if(data===cities)offsets.push(offset);json={items:data.slice(offset,offset+250),nextOffset:offset+250<data.length?offset+250:null};}
   else if(path==='/me'){
    if(route.request().method()==='PATCH'){
     const patch=route.request().postDataJSON();
     if(failSave&&patch.cityIds){failSave=false;return route.fulfill({status:503,json:{message:'暂时无法保存，请重试'}});}
     if(failEducationSave&&Object.hasOwn(patch,'school')){failEducationSave=false;return route.fulfill({status:503,json:{message:'暂时无法保存学历，请重试'}});}
     patches.push(patch);for(const [key,value] of Object.entries(patch)){if(value===null&&key!=='age')delete user[key];else user[key]=value;}
    }
    json=user;
   }
   return route.fulfill({json});
  });
  user.school='原有学校';user.educationLevel='master';
  if(width!==360)user.signature='漫步看城市';
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));await page.goto(base);await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  const profileChips=page.locator('[data-profile-chip]');
  const genderChip=page.locator('[data-profile-chip="gender"]');
  check(await profileChips.evaluateAll(chips=>chips.slice(0,4).map(chip=>chip.dataset.profileChip).join())==='cities,gender,age,education',
   `${width}: base cities are first, followed by gender, age, and education`);
  await page.getByRole('button',{name:'编辑 性别',exact:true}).click();
  const gender=page.getByRole('dialog',{name:'性别',exact:true});
  check(await gender.getByLabel('性别',{exact:true}).inputValue()==='',`${width}: legacy profiles have no preselected gender`);
  await gender.getByLabel('性别',{exact:true}).selectOption('female');
  await gender.getByRole('button',{name:'保存',exact:true}).click();
  await gender.waitFor({state:'hidden'});
  assert.deepEqual(patches.at(-1),{gender:'female'});
  await genderChip.getByText('女',{exact:true}).waitFor();
  const ageTrigger=page.getByRole('button',{name:'编辑 年龄',exact:true});
  check(await profileChips.nth(2).getAttribute('data-profile-chip')==='age',`${width}: age follows gender`);
  await ageTrigger.click();
  const age=page.getByRole('dialog',{name:'年龄',exact:true});
  const ageInput=age.getByRole('spinbutton',{name:'年龄',exact:true});
  const ageSave=age.getByRole('button',{name:'保存',exact:true});
  check(await age.locator('p.muted').count()===0,`${width}: the age editor has no explanatory text`);
  check(await ageInput.inputValue()==='',`${width}: existing accounts have no age by default`);
  await ageInput.fill('121');
  check(await ageSave.isDisabled(),`${width}: out-of-range age cannot be saved`);
  await ageInput.fill('28');
  await ageSave.click();
  await age.waitFor({state:'hidden'});
  assert.deepEqual(patches.at(-1),{age:28});
  await ageTrigger.getByText('28 岁',{exact:true}).waitFor();
  await ageTrigger.click();
  const agePatchCount=patches.length;
  await ageInput.fill('29');
  await age.getByRole('button',{name:'关闭',exact:true}).click();
  await age.waitFor({state:'hidden'});
  assert.equal(patches.length,agePatchCount,'canceling age does not send a patch');
  await ageTrigger.getByText('28 岁',{exact:true}).waitFor();
  await page.getByRole('button',{name:'完成编辑主页',exact:true}).click();
  await genderChip.getByText('女',{exact:true}).waitFor();
  check(await profileChips.first().getAttribute('data-profile-chip')==='cities',`${width}: the preview also displays base cities first`);
  await page.locator('[data-profile-chip="age"]').getByText('28 岁',{exact:true}).waitFor();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  const genderTrigger=page.getByRole('button',{name:'编辑 性别',exact:true});
  await genderTrigger.click();
  const genderSelect=gender.getByLabel('性别',{exact:true});
  const genderSave=gender.getByRole('button',{name:'保存',exact:true});
  const genderCancel=gender.getByRole('button',{name:'取消',exact:true});
  const [genderSaveBox,genderCancelBox]=await Promise.all([genderSave.boundingBox(),genderCancel.boundingBox()]);
  check(genderSaveBox.x+genderSaveBox.width<genderCancelBox.x&&Math.abs(genderSaveBox.y-genderCancelBox.y)<1,`${width}: gender save and cancel share a row`);
  const genderPatchCount=patches.length;
  await genderSelect.selectOption('');
  await genderCancel.click();
  await gender.waitFor({state:'hidden'});
  assert.equal(patches.length,genderPatchCount,'canceling gender does not send a patch');
  await genderTrigger.click();
  check(await genderSelect.inputValue()==='female',`${width}: reopening gender shows the saved choice`);
  await genderSelect.selectOption('');
  await genderSave.click();
  await gender.waitFor({state:'hidden'});
  assert.deepEqual(patches.at(-1),{gender:null});
  await genderChip.getByText('性别',{exact:true}).waitFor();
  await ageTrigger.click();
  check(await ageInput.inputValue()==='28',`${width}: reopening age shows the saved number`);
  const ageClear=age.getByRole('button',{name:'清空',exact:true});
  const [ageSaveBox,ageClearBox]=await Promise.all([ageSave.boundingBox(),ageClear.boundingBox()]);
  check(ageSaveBox.x+ageSaveBox.width<ageClearBox.x&&Math.abs(ageSaveBox.y-ageClearBox.y)<1,`${width}: age save and clear share a row`);
  await ageInput.fill('29');
  await ageClear.click();
  await age.waitFor({state:'hidden'});
  assert.deepEqual(patches.at(-1),{age:null});
  await ageTrigger.getByText('年龄',{exact:true}).waitFor();
  for(const [title,key] of [['昵称','name'],['个性签名','signature']]){
   const trigger=page.getByRole('button',{name:'编辑'+title,exact:true});
   check(await trigger.evaluate(el=>getComputedStyle(el).borderTopStyle==='dashed'&&!el.querySelector('svg')),`${width}: ${title} uses a dashed border without an icon`);
   const dialog=page.getByRole('dialog',{name:title,exact:true});
   const input=dialog.getByLabel(title,{exact:true});
   const cancel=dialog.getByRole('button',{name:'取消',exact:true});
   const patchCount=patches.length;
   await trigger.click();
   await input.fill('本次修改不保存');
   await cancel.click();
   await dialog.waitFor({state:'hidden'});
   assert.equal(patches.length,patchCount,`${title} cancellation does not update the profile`);
   await trigger.click();
   check(await input.inputValue()===(user[key]??''),`${width}: ${title} reopens with the saved value`);
   await cancel.click();
   await dialog.waitFor({state:'hidden'});
  }
  await page.getByRole('button',{name:'编辑 学校与学历',exact:true}).click();const education=page.getByRole('dialog',{name:'学校与学历',exact:true});
  for(const name of ['学校','学历']){
   const field=education.getByLabel(name,{exact:true});
   await field.focus();
   check(await field.evaluate(singleFocus),`${width}: ${name} has one focus outline`);
  }
  check(await education.getByLabel('学校',{exact:true}).inputValue()==='原有学校',`${width}: school is prefilled from the current profile rather than an older cached session`);check(await education.getByLabel('学历',{exact:true}).inputValue()==='master',`${width}: current education level is prefilled`);
  await education.getByLabel('学校',{exact:true}).fill('复旦大学');await education.getByLabel('学历',{exact:true}).selectOption('bachelor');await education.getByRole('button',{name:'保存',exact:true}).click();await education.waitFor({state:'hidden'});
  check(user.school==='复旦大学'&&user.educationLevel==='bachelor',`${width}: education item saves both school and degree`);await page.getByRole('button',{name:'编辑 学校与学历',exact:true}).getByText('复旦大学 · 本科',{exact:true}).waitFor();check(await page.getByRole('button',{name:'编辑 学校与学历',exact:true}).innerText()==='复旦大学 · 本科',`${width}: education summary updates`);check(Object.keys(patches.at(-1)).sort().join(',')==='educationLevel,school',`${width}: education saves independently`);
  await page.getByRole('button',{name:'编辑 所在城市',exact:true}).click();const picker=page.getByRole('dialog',{name:'所在城市',exact:true});await picker.getByText('全部 270 座城市',{exact:true}).waitFor();
  check(await picker.evaluate(async element=>{
   await Promise.all(element.getAnimations().map(animation=>animation.finished));
   const frame=element.parentElement;
   if(!frame?.classList.contains('mobile-app'))return false;
   const bounds=element.getBoundingClientRect();
   const viewport=frame.getBoundingClientRect();
   const nav=frame.querySelector('.bottom-nav').getBoundingClientRect();
   return ['top','left','right'].every(edge=>Math.abs(bounds[edge]-viewport[edge])<=1)&&Math.abs(bounds.bottom-nav.top)<=1;
  }),`${width}: the service cities page fills the area above the bottom tabs`);
  check(offsets.includes(0)&&offsets.includes(250),`${width}: every city page is loaded beyond the first 250 records`);check(await picker.getByRole('checkbox').count()===270,`${width}: all collected cities are selectable`);check(await picker.getByRole('checkbox',{name:'巴黎 · 法国',exact:true}).getAttribute('aria-checked')==='true',`${width}: existing cities are preselected`);
  const search=picker.getByRole('searchbox');await search.focus();
  check(await search.evaluate(el=>getComputedStyle(el).outlineStyle==='none')&&await picker.locator('.service-cities-search').evaluate(singleFocus),`${width}: city search shows one outline on the wrapper`);
  await search.fill('city of light');check(await picker.getByRole('checkbox').count()===1,`${width}: aliases are searchable`);await search.fill('Sao Paulo');check(await picker.getByRole('checkbox').count()===1,`${width}: accented English names match unaccented searches`);await search.fill('法国');check(await picker.getByRole('checkbox').count()===1,`${width}: localized country names are searchable`);
  await search.fill('not-a-catalogue-city');await picker.getByText('未找到城市',{exact:true}).waitFor();check(true,`${width}: empty search results are explained`);
  await search.fill('Shanghai');await picker.getByRole('checkbox',{name:'上海 · 中国',exact:true}).click();await search.fill('Paris');check(await picker.getByRole('checkbox').getAttribute('aria-checked')==='true',`${width}: changing search keeps selections`);
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.getByRole('button',{name:'地球',exact:true}).click();await picker.waitFor({state:'hidden'});
  await nav.getByRole('button',{name:'我的',exact:true}).click();await picker.waitFor();
  check(await search.inputValue()==='Paris',`${width}: switching tabs keeps the city picker and its search`);
  await search.fill('Shanghai');
  check(await picker.getByRole('checkbox',{name:'上海 · 中国',exact:true}).getAttribute('aria-checked')==='true',`${width}: an unsaved city selection survives switching tabs`);
  if(width===390)await page.screenshot({path:resolve(out,'cities-search.png'),animations:'disabled'});
  const previousPatches=patches.length;await picker.getByRole('button',{name:'返回',exact:true}).click();check(patches.length===previousPatches&&!user.cityIds.includes('city-shanghai'),`${width}: back cancels unsaved city changes`);
  await page.getByRole('button',{name:'编辑 所在城市',exact:true}).click();await picker.getByText('全部 270 座城市',{exact:true}).waitFor();await picker.getByRole('searchbox').fill('上海');await picker.getByRole('checkbox',{name:'上海 · 中国',exact:true}).click();failSave=true;await picker.getByRole('button',{name:'保存',exact:true}).click();await picker.getByRole('alert').waitFor();check(await picker.getByRole('checkbox').getAttribute('aria-checked')==='true',`${width}: save failure retains selected cities`);
  await picker.getByRole('button',{name:'保存',exact:true}).click();await picker.waitFor({state:'hidden'});check(user.cityIds.includes('city-shanghai')&&user.cityIds.includes('city-paris'),`${width}: independent city page saves multiple cities`);check(Object.keys(patches.at(-1)).join(',')==='cityIds',`${width}: city save only changes cityIds`);
  check(await page.locator('.toast[role="status"]').count()===0,`${width}: saving profile details does not show a success notification`);
  await page.getByRole('button',{name:'编辑昵称',exact:true}).click();
  const nickname=page.getByRole('dialog',{name:'昵称',exact:true});
  await nickname.getByLabel('昵称',{exact:true}).fill('新昵称');
  await nickname.getByRole('button',{name:'保存',exact:true}).click();
  await nickname.waitFor({state:'hidden'});
  check(Object.keys(patches.at(-1)).join(',')==='name'&&user.cityIds.includes('city-shanghai'),`${width}: saving the nickname preserves service cities`);
  const educationChip=page.getByRole('button',{name:'编辑 学校与学历',exact:true});
  await educationChip.click();
  const schoolField=education.getByLabel('学校',{exact:true});
  const degreeField=education.getByLabel('学历',{exact:true});
  const cancel=education.getByRole('button',{name:'取消',exact:true});
  const save=education.getByRole('button',{name:'保存',exact:true});
  const [saveBox,cancelBox]=await Promise.all([save.boundingBox(),cancel.boundingBox()]);
  check(saveBox.x+saveBox.width<cancelBox.x&&Math.abs(saveBox.y-cancelBox.y)<1,`${width}: save is to the left of cancel on one row`);
  const educationPatchCount=patches.length;
  await schoolField.fill('尚未保存的学校');
  await degreeField.selectOption('doctorate');
  await cancel.click();
  await education.waitFor({state:'hidden'});
  assert.equal(patches.length,educationPatchCount,'canceling education does not send a patch');
  await educationChip.click();
  check(await schoolField.inputValue()==='复旦大学'&&await degreeField.inputValue()==='bachelor',`${width}: cancel preserves the saved school and degree`);
  await schoolField.fill('');
  await degreeField.selectOption('');
  failEducationSave=true;
  await save.click();
  await education.getByRole('alert').waitFor();
  check(user.school==='复旦大学'&&await schoolField.inputValue()==='',`${width}: a failed save preserves saved education and the draft`);
  await save.click();await education.waitFor({state:'hidden'});
  check(!user.school&&!user.educationLevel,`${width}: saving blank values removes both school and degree`);
  assert.deepEqual(patches.at(-1),{school:null,educationLevel:null});
  await educationChip.getByText('学校与学历',{exact:true}).waitFor();
  check(await educationChip.evaluate(el=>getComputedStyle(el).borderTopStyle)==='dashed',`${width}: cleared education shows a dashed placeholder`);
  for(const [chipKey,title,patch] of [
   ['cities','所在城市',{cityIds:[]}],
   ['languages','语言',{languages:[]}],['price','服务价格',{priceRange:null}],['quote','服务范围',{quote:''}],
  ]){
   const chip=page.locator(`button[data-profile-chip="${chipKey}"]`);
   check(await chip.evaluate(el=>!el.classList.contains('is-empty')),`${width}: ${chipKey} starts filled`);
   await chip.click();
   const dialog=page.getByRole('dialog',{name:title,exact:true});
   const clearAction=dialog.getByRole('button',{name:'清空',exact:true});
   await dialog.evaluate(element=>Promise.allSettled(element.getAnimations().map(animation=>animation.finished)));
   const [left,right]=await Promise.all([dialog.getByRole('button',{name:'保存',exact:true}).boundingBox(),clearAction.boundingBox()]);
   check(left.x+left.width<right.x&&Math.abs(left.y-right.y)<1,`${width}: ${chipKey} uses the same two-button layout`);
   await clearAction.click();await dialog.waitFor({state:'hidden'});
   assert.deepEqual(patches.at(-1),patch);
   await page.locator(`button[data-profile-chip="${chipKey}"].is-empty`).waitFor();
   check(await chip.evaluate(el=>getComputedStyle(el).borderTopStyle)==='dashed',`${width}: ${chipKey} returns to a dashed placeholder`);
   check(await page.locator('.toast[role="status"]').count()===0,`${width}: clearing ${chipKey} does not show a success notification`);
  }
  await page.getByRole('button',{name:'完成编辑主页',exact:true}).click();
  await page.getByRole('button',{name:'编辑主页',exact:true}).waitFor();
  check(await page.locator('[data-profile-chip="education"]').count()===0,`${width}: preview omits cleared education`);
  check(await page.locator('[data-profile-chip="age"]').count()===0,`${width}: preview omits a cleared age`);
  check(await page.locator('[data-profile-chip="gender"]').count()===0,`${width}: preview omits cleared gender`);
  check(await page.locator('.owner-identity .profile-edit-placeholder').count()===0,`${width}: identity fields lose their edit borders in preview`);
  check(await page.locator('.owner-profile-page').evaluate(el=>el.scrollWidth<=el.clientWidth),`${width}: no horizontal overflow`);await context.close();
 }
 check(errors.length===0,`no browser errors: ${errors.join('; ')}`);await writeFile(resolve(out,'browser-report.json'),JSON.stringify({passed:true,checks},null,2));console.log(`profile-items: ${checks.length} checks passed`);
}finally{await browser.close();await server?.httpServer.close();}
