import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {expect} from '@playwright/test';
const out=resolve('artifacts/profile-hobbies');await mkdir(out,{recursive:true});
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']});
const hobbyPhoto=await readFile(resolve('apps/api/assets/photos/portraits/01.jpg'));
const mediaId='caa8389a-bfcc-4026-9245-63c20d012345';
const sampleFiles=process.env.YOTRIP_HOBBY_PHOTOS?.split(':')??[];
const samplePhotos=await Promise.all(sampleFiles.map(file=>readFile(file)));
const preview=process.env.YOTRIP_HOBBY_PREVIEW;
const checks=[],errors=[];const check=(value,label)=>{assert(value,label);checks.push(label);};
try{
 for(const width of [360,390,430]){
  const user={id:'hobby-fixture',name:'爱好测试',avatar:'',bio:'喜欢散步和摄影。',verified:true,providerStatus:'none',role:'user',accountType:'individual',tags:['摄影 Photography','城市漫步','咖啡','旧爱好'],cityIds:['city-paris'],priceRange:{min:80,max:120,currency:'CNY',unit:'day'}};
  const patches=[];let failSave=false;let uploads=0;
  let draft={schemaVersion:1,theme:'nocturne',accent:'#DBB473',blocks:[{id:'intro',type:'intro',span:2,size:'compact'}]};
  let published=draft, revision=1, publishedRevision=1;
  const context=await browser.newContext({viewport:{width,height:844},locale:'zh-CN',hasTouch:true});
  await context.addInitScript(user=>{
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));localStorage.setItem('ourworld.locale','zh');
   window.__editorAnimations=[];
   document.addEventListener('animationstart',event=>{
    if(!event.target.matches('.profile-editor-backdrop'))return;
    const label=event.target.querySelector('[role="dialog"]')?.getAttribute('aria-label');
    window.__editorAnimations.push({name:event.animationName,label});
   });
  },user);
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}));await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/api/v1/**',route=>{
   const path=new URL(route.request().url()).pathname.replace('/api/v1','');let json={items:[]};
   if(path.startsWith('/users/'))json={user,layout:published,posts:[],packages:[],reviews:[],places:[]};
   else if(path.startsWith(`/media/${mediaId}`)){
    const index=Number(path.slice(`/media/${mediaId}`.length).slice(1));
    return route.fulfill({contentType:'image/jpeg',body:samplePhotos[index]??hobbyPhoto});
   }else if(path==='/uploads'){
    const id=uploads===0?mediaId:`${mediaId}-${uploads}`;
    uploads++;
    json={id,url:`/api/v1/media/${id}`};
   }
   else if(path==='/me'){
    if(route.request().method()==='PATCH'){const patch=route.request().postDataJSON();if(failSave){failSave=false;return route.fulfill({status:503,json:{message:'暂时无法保存爱好，请重试'}});}patches.push(patch);Object.assign(user,patch);}json=user;
   }else if(path==='/profile/draft'){
    if(route.request().method()==='PUT'){
     const payload=route.request().postDataJSON();
     assert.equal(payload.revision,revision);
     draft=payload.layout;
     revision++;
    }
    json={revision,publishedRevision,layout:draft};
   }else if(path==='/profile/publish'){
    assert.equal(route.request().postDataJSON().revision,revision);
    published=draft;
    publishedRevision=revision;
   }
   return route.fulfill({json});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));await page.goto(base);await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  const edit=page.locator('.profile-hobby-heading').getByRole('button',{name:'编辑爱好',exact:true});
  const open=async()=>{await edit.click();const dialog=page.getByRole('dialog',{name:'我的爱好',exact:true});await dialog.waitFor();return dialog;};
  const editorBackdrop=page.locator('.profile-editor-backdrop');
  const waitForEntrance=()=>editorBackdrop.evaluate(element=>Promise.allSettled(element.getAnimations().map(animation=>animation.finished)));
  const lastEditorAnimation=()=>page.evaluate(()=>window.__editorAnimations.at(-1));
  const ownerPanel=page.locator('.tab-panel:has(.owner-profile-page)');
  await edit.scrollIntoViewIfNeeded();
  const profileScroll=await ownerPanel.evaluate(element=>element.scrollTop);
  let dialog=await open();
  if(width===390)await dialog.screenshot({path:resolve(out,'hobby-interest-editor.png'),animations:'disabled'});
  await expect(page.locator('.app-shell')).toBeHidden();
  check(await dialog.evaluate(element=>{
   const {top,bottom,left,right}=element.getBoundingClientRect();
   const body=element.querySelector('.profile-edit-scroll');
   const header=element.querySelector('header');
   const footer=element.querySelector('footer');
   const headerTop=header.getBoundingClientRect().top,footerBottom=footer.getBoundingClientRect().bottom;
   const opaque=[header,footer,element].every(node=>getComputedStyle(node).backgroundColor===getComputedStyle(document.body).backgroundColor);
   body.scrollTop=body.scrollHeight;
   const fixed=header.getBoundingClientRect().top===headerTop&&footer.getBoundingClientRect().bottom===footerBottom;
   const scrolled=body.scrollTop>0&&getComputedStyle(body).overscrollBehaviorY==='contain';
   body.scrollTop=0;
   return top===0&&bottom===innerHeight&&left===0&&right===innerWidth&&opaque&&fixed&&scrolled;
  }),`${width}: the full page is opaque and only the body scrolls between the fixed header and footer`);
  check(await dialog.getByRole('searchbox',{name:'搜索爱好',exact:true}).count()===1&&await dialog.getByRole('heading',{name:'城市休闲',exact:true}).count()===1&&await dialog.getByRole('heading',{name:'身心放松',exact:true}).count()===1,`${width}: hobby picker has a search field and the redesigned categories`);
  check(await dialog.getByLabel('已选爱好数量',{exact:true}).innerText()==='4/5',`${width}: existing hobbies are counted and retained`);
  const selection=dialog.getByRole('region',{name:'已选爱好',exact:true});
  await expect(selection.getByRole('button',{name:'移除爱好 摄影',exact:true})).toBeVisible();
  await expect(selection.getByRole('button',{name:'移除爱好 旧爱好',exact:true})).toBeVisible();
  await expect(dialog.getByRole('heading',{name:'已有爱好',exact:true})).toHaveCount(0);
  await expect(dialog.getByRole('checkbox',{name:'旧爱好',exact:true})).toHaveCount(0);
  check(true,`${width}: catalogue aliases and saved custom interests share the selected section`);
  const category=dialog.getByRole('combobox',{name:'爱好分类',exact:true});
  const [searchBox,categoryBox]=await Promise.all([
   dialog.locator('.profile-hobbies-search').boundingBox(),category.boundingBox(),
  ]);
  check(searchBox&&categoryBox&&Math.abs(searchBox.y-categoryBox.y)<1&&Math.abs(searchBox.height-categoryBox.height)<1&&
   categoryBox.x>=searchBox.x+searchBox.width&&categoryBox.x+categoryBox.width<width,`${width}: the category selector aligns to the right of search`);
  await category.selectOption('travel');
  check(await dialog.getByRole('heading',{name:'公益社区',exact:true}).count()===0&&await dialog.getByRole('checkbox',{name:'城市漫步',exact:true}).isVisible(),`${width}: category filter narrows the catalogue`);
  await category.selectOption('');
  await selection.getByRole('button',{name:'移除爱好 旧爱好',exact:true}).click();
  await expect(dialog.getByLabel('已选爱好数量',{exact:true})).toHaveText('3/5');
  await dialog.getByRole('searchbox').fill('旧爱好');
  const restore=selection.getByRole('button',{name:'恢复爱好 旧爱好',exact:true});
  await expect(restore).toBeVisible();
  await expect(dialog.getByText('未找到爱好',{exact:true})).toHaveCount(0);
  await restore.click();
  await dialog.getByRole('searchbox').clear();
  await expect(dialog.getByLabel('已选爱好数量',{exact:true})).toHaveText('4/5');
  check(await dialog.getByRole('checkbox',{name:'看日出日落',exact:true}).count()===0,`${width}: categories initially show a preview`);
  await dialog.getByRole('button',{name:'显示更多 旅行户外',exact:true}).click();await dialog.getByRole('checkbox',{name:'看日出日落',exact:true}).waitFor();
  check(await dialog.getByRole('button',{name:'收起 旅行户外',exact:true}).getAttribute('aria-expanded')==='true',`${width}: Show more expands a category`);
  const beforeTyping=await page.evaluate(()=>window.__editorAnimations.length);const search=dialog.getByRole('searchbox');await search.fill('Photography');
  check(await search.evaluate(field=>{
   const wrapper=getComputedStyle(field.parentElement);
   return getComputedStyle(field).outlineStyle==='none'&&wrapper.borderTopColor==='rgba(0, 0, 0, 0)'&&wrapper.outlineWidth==='2px';
  }),`${width}: hobby search focuses the outer field only`);
  check(await dialog.getByRole('checkbox').count()===1,`${width}: English hobby search finds the matching Chinese chip`);await dialog.getByRole('checkbox',{name:'摄影',exact:true}).click();await search.fill('City walks');
  check(await dialog.getByRole('checkbox').getAttribute('aria-checked')==='true',`${width}: searching keeps other selected hobbies`);
  await search.fill('KTV');
  const karaoke=dialog.getByRole('checkbox',{name:'唱歌',exact:true});
  await karaoke.click();
  await expect(selection.getByRole('button',{name:'移除爱好 唱歌',exact:true})).toBeVisible();
  await karaoke.click();
  await expect(karaoke).not.toBeChecked();
  check(true,`${width}: a newly curated hobby can be found by its common alias and toggled`);
  await search.fill('not-a-hobby');await dialog.getByText('未找到爱好',{exact:true}).waitFor();
  check(await page.evaluate(()=>window.__editorAnimations.length)===beforeTyping,`${width}: searching does not replay the entry animation`);
  await dialog.getByRole('button',{name:'返回',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await expect(edit).toBeFocused();
  check(await ownerPanel.evaluate(element=>element.scrollTop)===profileScroll,`${width}: backing out preserves the profile scroll position`);
  check(patches.length===0&&user.tags.includes('摄影 Photography'),`${width}: cancel preserves the original saved hobbies`);
  dialog=await open();const removeSelected=dialog.getByRole('button',{name:/^移除爱好 /});
  while(await removeSelected.count())await removeSelected.first().click();
  check(await dialog.getByLabel('已选爱好数量',{exact:true}).innerText()==='0/5',`${width}: selected hobbies can all be cleared`);
  if(width===390)await page.screenshot({path:resolve(out,'hobbies-empty.png'),animations:'disabled'});
  for(const hobby of ['城市漫步','徒步','露营','美食探店','咖啡']){
   await dialog.getByRole('checkbox',{name:hobby,exact:true}).click();
  }
  await expect(dialog.getByLabel('已选爱好数量',{exact:true})).toHaveText('5/5');
  check(await dialog.locator('[role=checkbox][aria-checked=false]:not([disabled])').count()===0,`${width}: selection is limited to five hobbies`);
  await expect(restore).toBeDisabled();
  if(width===390){await search.fill('市集');await page.screenshot({path:resolve(out,'hobbies-search.png'),animations:'disabled'});}
  const selected=await dialog.getByLabel('已选爱好数量',{exact:true}).innerText();failSave=true;await dialog.getByRole('button',{name:'保存爱好',exact:true}).click();await dialog.getByRole('alert').waitFor();
  check(await dialog.getByLabel('已选爱好数量',{exact:true}).innerText()===selected,`${width}: a failed save keeps all selections`);
  await dialog.getByRole('button',{name:'保存爱好',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelectorAll('.profile-hobby-card').length===2);
  check(await edit.count()===1,`${width}: the heading pencil remains available after saving five hobbies`);
  check((await page.locator('[data-hobby-category="travel"] .profile-hobby-card-tags li').allTextContents()).join('、')==='城市漫步、徒步、露营',`${width}: saved hobbies in the same category have separate tags on one card`);
  check(user.tags.length===5&&Object.keys(patches.at(-1)).join(',')==='tags'&&user.name==='爱好测试'&&user.bio==='喜欢散步和摄影。',`${width}: hobby save updates only tags and refreshes the profile`);
  await page.getByRole('button',{name:'编辑个人简介',exact:true}).click();const bio=page.getByRole('dialog',{name:'编辑个人简介',exact:true});await bio.waitFor();await waitForEntrance();
  assert.deepEqual(await lastEditorAnimation(),{name:'profileDialogFadeIn',label:'编辑个人简介'});
  const bioField=bio.getByRole('textbox',{name:'个人简介',exact:true});await bioField.focus();
  check(await bioField.evaluate(field=>{
   const wrapper=getComputedStyle(field.parentElement);
   return getComputedStyle(field).outlineStyle==='none'&&wrapper.boxShadow==='none'&&wrapper.outlineWidth==='2px';
  }),`${width}: biography focuses the outer field without a second ring`);
  check(await bio.getByRole('textbox',{name:'个人简介',exact:true}).inputValue()===user.bio,`${width}: biography retains its text inside the animated sheet`);await bio.getByRole('button',{name:'取消',exact:true}).click();
  await page.emulateMedia({reducedMotion:'reduce'});dialog=await open();
  check(await dialog.evaluate(element=>getComputedStyle(element).animationName)==='none',`${width}: the full-page editor opens without motion`);await dialog.getByRole('button',{name:'返回',exact:true}).click();
  user.tags=['政治','平等','社会性发展','咖啡','摄影 Photography','旧爱好'];await page.reload();await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
  const cards=page.locator('.profile-hobby-cards'),values=cards.locator('[data-hobby-category="values"]');await values.scrollIntoViewIfNeeded();
  check(await cards.locator('[data-hobby-category]').count()===4&&(await values.locator('.profile-hobby-card-tags li').allTextContents()).join('、')==='政治、平等、社会性发展',`${width}: three related interests share a card while different categories stay separate`);
  check(await page.getByRole('button',{name:'新增爱好',exact:true}).count()===0&&await edit.count()===1,`${width}: populated hobby cards have one editing entry in the heading`);
  check(await cards.locator('[data-hobby-category="arts"] .profile-hobby-card-tags li').innerText()==='摄影'&&await cards.locator('[data-hobby-category="other"] .profile-hobby-card-tags li').innerText()==='旧爱好',`${width}: homepage localizes aliases and preserves custom hobbies`);
  check(await values.locator('.profile-hobby-category-mark').count()===1&&await values.getByRole('heading',{name:'公益社区'}).isVisible(),`${width}: the text-first category card has an identifiable heading and one symbol`);
  check(await cards.evaluate(element=>{
   const children=[...element.children].map(child=>child.getBoundingClientRect());
   return element.scrollWidth<=element.clientWidth&&children.every((child,index)=>
    Math.abs(child.width-element.clientWidth)<1&&(!index||child.top>=children[index-1].bottom));
  }),`${width}: all categories are reachable by scrolling the page vertically`);
  if(width===390)await page.screenshot({path:resolve(out,'homepage-grouped-hobbies.png'),animations:'disabled'});
  dialog=await open();check(await dialog.getByLabel('已选爱好数量',{exact:true}).innerText()==='6/5',`${width}: grouped card opens the existing picker with all saved selections`);
  await expect(dialog.getByRole('alert')).toHaveText('最多选择 5 个爱好，请调整后保存。');
  await expect(dialog.getByRole('button',{name:'保存爱好',exact:true})).toBeDisabled();
  await search.fill('政治');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await selection.getByRole('button',{name:'移除爱好 政治',exact:true}).click();
  const restorePolitics=selection.getByRole('button',{name:'恢复爱好 政治',exact:true});
  await expect(restorePolitics).toBeDisabled();
  await selection.getByRole('button',{name:'移除爱好 平等',exact:true}).click();
  await restorePolitics.click();
  await expect(dialog.getByLabel('已选爱好数量',{exact:true})).toHaveText('5/5');
  check(true,`${width}: retired items remain editable on existing profiles and are absent from the catalogue`);
  await dialog.getByRole('button',{name:'返回',exact:true}).click();
  check(user.tags.join('|')==='政治|平等|社会性发展|咖啡|摄影 Photography|旧爱好',`${width}: displaying grouped hobbies never rewrites saved tags`);
  if(width===390){
   check(await page.locator('#owner-photos-title').innerText()==='我的足迹','the photo wall title is translated to My footprints');
   user.tags=['政治','咖啡','摄影 Photography'];
   const untouchedPhotoRef=`hobby-photo:${JSON.stringify(['coffee',mediaId+'-8'])}`;
   draft={...draft,blocks:[...draft.blocks,{id:'skills',type:'skills',span:1,size:'compact',refs:[
    `hobby-photo:${JSON.stringify(['摄影 Photography',mediaId+'-6'])}`,
    `hobby-photo:${JSON.stringify(['architecture',[mediaId+'-6',mediaId+'-7']])}`,
    'hobby-intro:["arts","已有介绍"]',untouchedPhotoRef,
   ]}]};
   published=draft;
   await page.reload();await page.locator('.bottom-nav button[data-tab="profile"]').click();
   await page.getByRole('button',{name:'编辑主页',exact:true}).click();
   dialog=await open();
   const categoryChoice=dialog.getByRole('combobox',{name:'选择爱好大类',exact:true});
   const details=dialog.getByRole('tab',{name:'照片与介绍',exact:true});
   const interests=dialog.getByRole('tab',{name:'选择爱好',exact:true});
   const pickPhotoCategory=async name=>{
    await details.click();
    await categoryChoice.selectOption({label:name});
   };
   await expect(categoryChoice).toBeHidden();
   for(const hobby of ['建筑','设计']){
    await dialog.getByRole('searchbox').fill(hobby);
    await dialog.getByRole('checkbox',{name:hobby,exact:true}).click();
   }
   await interests.focus();
   await interests.press('ArrowRight');
   await expect(details).toHaveAttribute('aria-selected','true');
   await expect(categoryChoice).toHaveValue('arts');
   await expect(categoryChoice.locator('option')).toHaveText(['公益社区','美食饮品','文化艺术']);
   await expect(dialog.getByRole('button',{name:'更换图片',exact:true})).toHaveCount(2);
   await expect(dialog.getByRole('textbox',{name:'文化艺术介绍（选填）'})).toHaveValue('已有介绍');
   await interests.click();
   await expect(dialog.getByRole('searchbox')).toHaveValue('设计');
   check(true,'selection and media editing stay separate and preserve the search when switching tabs');
   await pickPhotoCategory('文化艺术');
   await dialog.locator('input[type=file]').setInputFiles({name:'hobby.jpg',mimeType:'image/jpeg',buffer:samplePhotos[0]??hobbyPhoto});
   await dialog.getByRole('button',{name:'更换图片',exact:true}).nth(2).waitFor();
   await pickPhotoCategory('公益社区');
   check(await dialog.getByRole('button',{name:'更换图片',exact:true}).count()===0&&await dialog.getByRole('textbox',{name:'公益社区介绍（选填）'}).count()===1,'switching categories shows the chosen category’s photos and introduction');
   await pickPhotoCategory('文化艺术');
   check(await dialog.getByRole('button',{name:'更换图片',exact:true}).count()===3,'switching back restores the uploaded photos before saving');
   await dialog.screenshot({path:resolve(out,'hobby-photo-editor.png'),animations:'disabled'});

   await dialog.getByRole('textbox',{name:'文化艺术介绍（选填）'}).fill('用镜头收藏街角的光，\n也记录日常里不经意的浪漫。\n周末常带着相机到河边，等夕阳落下。');
   await dialog.getByRole('button',{name:'保存爱好',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await page.reload();await page.locator('.bottom-nav button[data-tab="profile"]').click();
   await page.getByRole('button',{name:'编辑主页',exact:true}).click();
   const arts=cards.locator('[data-hobby-category="arts"]');
   const thumbnails=arts.locator('.profile-hobby-card-photos');
   await arts.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>document.querySelector('[data-hobby-category="arts"] img')?.naturalWidth>0);
   check(await thumbnails.locator('img').count()===3,'all three photos are available as tappable thumbnails after reload');
   check((await arts.locator('.profile-hobby-card-intro').innerText()).includes('周末常带着相机到河边，等夕阳落下。'),'the entire introduction remains readable');
   for(const viewportWidth of [320,390,1280]){
    await page.setViewportSize({width:viewportWidth,height:844});
    check(await thumbnails.evaluate(photos=>{
     const panel=photos.getBoundingClientRect();
     const {top,right}=photos.previousElementSibling.getBoundingClientRect();
     return panel.left>=right&&Math.abs(panel.top-top)<1&&panel.right<=photos.parentElement.getBoundingClientRect().right;
    }),`${viewportWidth}: photos fit at the upper right beside the text`);
   }
   await page.setViewportSize({width,height:844});
   await arts.evaluate(el=>el.scrollIntoView({block:'center'}));
   if(preview)await page.screenshot({path:preview,animations:'disabled'});
   await cards.screenshot({path:resolve(out,'hobby-profile-section.png'),animations:'disabled'});
   const secondPhoto=thumbnails.getByRole('button',{name:'查看文化艺术照片 2',exact:true});
   await secondPhoto.click();
   const viewer=page.getByRole('dialog',{name:'文化艺术照片',exact:true});
   const notes=viewer.getByRole('region',{name:'图片说明',exact:true});
   await expect(viewer.getByRole('status')).toHaveText('2 / 3');
   await expect(notes).toContainText('周末常带着相机到河边，等夕阳落下。');
   await viewer.press('ArrowRight');
   await expect(viewer.getByRole('status')).toHaveText('3 / 3');
   await expect(notes).toContainText('周末常带着相机到河边，等夕阳落下。');
   await viewer.getByRole('button',{name:'上一张',exact:true}).click();
   await expect(viewer.getByRole('status')).toHaveText('2 / 3');
   await viewer.press('Escape');
   await expect(viewer).toBeHidden();
   await expect(secondPhoto).toBeFocused();
   check(true,'tapping a thumbnail opens its original and returns focus when the viewer closes');
   const savedRefs=published.blocks.find(block=>block.type==='skills').refs;
   assert(savedRefs.includes(`hobby-category-photo:${JSON.stringify(['arts',[mediaId+'-6',mediaId+'-7',mediaId]])}`));
   assert.deepEqual(savedRefs.filter(ref=>ref.startsWith('hobby-photo:')),[untouchedPhotoRef]);
   dialog=await open();
   await dialog.getByRole('button',{name:'移除爱好 摄影',exact:true}).click();
   await dialog.getByRole('button',{name:'保存爱好',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await expect(arts.locator('.profile-hobby-card-tags')).toHaveText(/建筑.*设计/);
   await expect(thumbnails.getByRole('button')).toHaveCount(3);
   await expect(arts.locator('.profile-hobby-card-intro')).toContainText('周末常带着相机到河边');
   dialog=await open();
   await pickPhotoCategory('文化艺术');
   const removals=dialog.getByRole('button',{name:'移除图片',exact:true});
   await removals.first().click();await removals.first().click();
   await dialog.getByRole('button',{name:'保存爱好',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.querySelectorAll('[data-hobby-category="arts"] img').length===1);
   await expect(arts.locator('.profile-hobby-card-photos button')).toHaveCount(1);
   check(await thumbnails.evaluate(photos=>Math.abs(photos.clientWidth-photos.firstElementChild.clientWidth)<1),'one photo fills the right column without reserving a second slot');
   dialog=await open();
   await pickPhotoCategory('文化艺术');
   await removals.first().click();
   await dialog.getByRole('button',{name:'保存爱好',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await expect(arts.locator('.profile-hobby-card-photos')).toHaveCount(0);
   check(await arts.locator('img').count()===0,'removing all photos restores the default Emoji');
   user.tags=[];await page.reload();await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();
   check(await cards.count()===0&&await edit.isVisible(),'the heading pencil is available on an empty hobby section');
   await edit.press('Enter');
   dialog=page.getByRole('dialog',{name:'我的爱好',exact:true});
   await dialog.waitFor();
   check(await dialog.locator('.profile-hobby-pills>button').first().evaluate(element=>getComputedStyle(element).backgroundColor!==getComputedStyle(element.closest('.profile-hobby-category')).backgroundColor),'hobby chips have a visible background distinct from their category');
   await page.screenshot({path:resolve(out,'hobbies-empty.png'),animations:'disabled'});
   await dialog.getByRole('searchbox').fill('摄影');
   await dialog.getByRole('checkbox',{name:'摄影',exact:true}).click();
   await dialog.getByRole('button',{name:'保存爱好',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   await page.locator('.profile-hobby-card').waitFor();
   check(await edit.count()===1&&await page.getByRole('button',{name:'新增爱好',exact:true}).count()===0,
    'saving the first hobby keeps the pencil as the only editing entry');
   check(await cards.evaluate(element=>element.clientWidth===element.scrollWidth&&element.children.length===1),
    'a single interest category uses the whole row');
   user.tags=Array.from({length:12},(_,index)=>`原有爱好 ${index+1}`);await page.reload();await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  await page.getByRole('button',{name:'编辑主页',exact:true}).click();dialog=await open();
   check(await dialog.getByLabel('已选爱好数量',{exact:true}).innerText()==='12/5'&&await dialog.getByRole('button',{name:'保存爱好',exact:true}).isDisabled(),`legacy profiles with more than five hobbies are preserved and can be reduced explicitly`);
   for(let i=0;i<7;i++)await removeSelected.first().click();
   check(await dialog.getByRole('button',{name:'保存爱好',exact:true}).isEnabled(),'legacy selections can be reduced to the new limit without truncation');await dialog.getByRole('button',{name:'返回',exact:true}).click();
   check(user.tags.length===12,'cancelling an over-limit edit preserves all original hobbies');
  }
  check(await page.locator('.owner-profile-page').evaluate(element=>element.scrollWidth<=element.clientWidth),`${width}: profile has no horizontal overflow`);
  await context.close();
 }
 check(errors.length===0,`no browser errors: ${errors.join('; ')}`);await writeFile(resolve(out,'report.json'),JSON.stringify({passed:true,checks},null,2));console.log(`profile-hobbies: ${checks.length} checks passed`);
}finally{await browser.close();}
