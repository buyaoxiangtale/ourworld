import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188',out=resolve('artifacts/profile-package-cities');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--disable-gpu']});const checks=[],errors=[];
const check=(value,label)=>{assert(value,label);checks.push(label);};
const city=(id,zh,en,country,aliases=[])=>({id,kind:'city',name:{zh,en},country,aliases,lat:0,lng:0,description:{zh:'',en:''},image:''});
const cities=[city('city-paris','巴黎','Paris','France',['city of light']),city('city-shanghai','上海','Shanghai','China'),city('city-hong-kong','香港','Hong Kong','China',['HK','Hongkong']),city('city-sao-paulo','圣保罗','São Paulo','Brazil'),...Array.from({length:266},(_,i)=>city(`city-fixture-${i}`,`收录城市 ${i}`,`Catalogue city ${i}`,'China'))];
const countries=[{id:'country-france',kind:'country',country:'France',name:{zh:'法国',en:'France'}},{id:'country-china',kind:'country',country:'China',name:{zh:'中国',en:'China'}},{id:'country-brazil',kind:'country',country:'Brazil',name:{zh:'巴西',en:'Brazil'}}];
const sharedCover=await readFile(new URL('../../../apps/api/assets/photos/places/paris.jpg',import.meta.url));
try{
 for(const width of [360,390,430]){
  const user={id:'package-city-fixture',name:'套餐城市测试',avatar:'',bio:'',verified:true,providerStatus:'approved',accountType:'guide',role:'user',tags:[],cityIds:['city-paris']};
  const savedUnit=width===430?'trip':width===390?'half-day':'day';
  const savedUnitLabel=width===430?'trip':width===390?'半日':'天';
  const packages=[{id:'package-fixture',userId:user.id,title:'原有套餐',description:'原有服务内容',cityIds:['city-shanghai'],price:'80',currency:'CNY',unit:savedUnit,image:'',status:'draft'}];
  const peer={...user,id:'package-recipient',name:'套餐接收者'};
  const thread={id:'package-share-chat',peer,unread:0,updatedAt:'2026-12-06T00:00:00Z'};
  const sharedPackage={...packages[0],id:'share-fixture',title:'巴黎河畔散步',description:'沿塞纳河逛旧书摊，在街角喝杯咖啡。',cityIds:['city-paris'],price:'120',currency:'EUR',unit:'half-day',image:'/api/v1/fixture/share-cover.jpg',status:'published'};
  const noCover={...sharedPackage,id:'long-package-fixture',title:'漫步香港的街道和海边，探索熟悉的街区和那些不为人知的小店',description:'从街市出发走到海边，途经小店和街巷。',cityIds:['city-hong-kong','city-legacy'],price:'300',currency:'CNY',unit:'experience',image:''};
  const peerPackage={...noCover,id:'incoming-package-fixture',userId:peer.id,title:'香港码头散步',cityIds:['city-hong-kong']};
  const receivedPackage={id:'received-package-message',clientMessageId:'received-package',sequence:13,senderId:peer.id,
   conversationId:thread.id,createdAt:thread.updatedAt,type:'package',body:peerPackage.title,data:{packageId:peerPackage.id}};
  const oldPackage={...receivedPackage,id:'old-package-message',clientMessageId:'old-package',sequence:14,
   body:'已下架的旧套餐',data:{packageId:'archived-package'}};
  const chatHistory=Array.from({length:12},(_,index)=>({
   id:`history-${index}`,clientMessageId:`history-${index}`,sequence:index+1,senderId:peer.id,
   conversationId:thread.id,createdAt:thread.updatedAt,type:'text',body:`之前的旅行消息 ${index+1}`,
  }));
  let packagesToShare=[sharedPackage,noCover,...packages];
  let inChat=false;
  const sharedMessages=[];
  const writes=[],profileWrites=[],offsets=[];let failSave=false,failCover=false,coverUploads=0;
  let deleteRequests=0,failDelete=false;
  const coverUrl=index=>`/api/v1/fixture/package-cover-${index}.svg`;
  const context=await browser.newContext({viewport:{width,height:844},locale:'zh-CN',hasTouch:true});
  await context.addInitScript(user=>{sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));localStorage.setItem('ourworld.locale','zh');},user);
  await context.route(url=>url.pathname.startsWith('/globe/'),route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}));await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/api/v1/**',route=>{
   const url=new URL(route.request().url()),path=url.pathname.replace('/api/v1',''),method=route.request().method();let json={items:[]};
   if(path.startsWith('/fixture/package-cover-'))return route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="teal"/></svg>'});
   if(path==='/fixture/share-cover.jpg')return route.fulfill({contentType:'image/jpeg',body:sharedCover});
   if(path==='/uploads'&&method==='POST'){
    if(failCover){failCover=false;return route.fulfill({status:503,json:{message:'封面暂时无法上传'}});}
    json={id:'package-cover-'+(++coverUploads),url:coverUrl(coverUploads)};
   }else if(path.startsWith('/users/'))json={user,layout:null,posts:[],packages,reviews:[],places:[cities[0]]};
   else if(path==='/places'){const items=url.searchParams.get('kind')==='country'?countries:cities,offset=Number(url.searchParams.get('offset')||0);if(items===cities)offsets.push(offset);json={items:items.slice(offset,offset+250),nextOffset:offset+250<items.length?offset+250:null};}
   else if(path==='/packages')json={items:url.searchParams.get('userId')===peer.id?[peerPackage]:inChat?packagesToShare:packages};
   else if(path==='/conversations')json={items:[thread],nextCursor:null};
   else if(path===`/conversations/${thread.id}/messages`){
    if(method==='POST'){
     json={...route.request().postDataJSON(),id:'package-message',sequence:15,senderId:user.id,conversationId:thread.id,createdAt:thread.updatedAt};
     sharedMessages.push(json);
    }else json={items:[...chatHistory,receivedPackage,oldPackage,...sharedMessages],nextCursor:null};
   }
   else if(path==='/packages/package-fixture'&&method==='PATCH'){
    const patch=route.request().postDataJSON();if(failSave){failSave=false;return route.fulfill({status:503,json:{message:'套餐暂时无法保存，请重试'}});}writes.push(patch);Object.assign(packages[0],patch);json=packages[0];
   }else if(path==='/packages/package-fixture'&&method==='DELETE'){
    deleteRequests++;
    if(failDelete){failDelete=false;return route.fulfill({status:503,json:{message:'暂时无法删除套餐'}});}
    packages[0].status='archived';json={ok:true};
   }else if(path==='/me'){if(method==='PATCH'){profileWrites.push(route.request().postDataJSON());}json=user;}
   return route.fulfill({json});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));await page.goto(base);
  inChat=true;
  await page.locator('.bottom-nav button[data-tab="chat"]').click();
  await page.locator('.conversation-row').filter({hasText:peer.name}).click();
  const receivedCard=page.locator('.message-row:not(.mine) .package-message-card').filter({hasText:peerPackage.title});
  await expect(receivedCard.getByText('CNY 300 / 次',{exact:true})).toBeVisible();
  await expect(receivedCard.getByText('香港',{exact:true})).toBeVisible();
  const packageDetails=page.getByRole('dialog',{name:'服务套餐详情',exact:true});
  const chatScroll=()=>page.locator('.message-scroll').evaluate(element=>element.scrollTop);
  await receivedCard.scrollIntoViewIfNeeded();
  const previousScroll=await chatScroll();
  assert.ok(previousScroll>0);
  await receivedCard.press('Enter');
  await expect(packageDetails.getByRole('heading',{name:peerPackage.title,exact:true})).toBeVisible();
  await expect(packageDetails.getByText(peerPackage.description,{exact:true})).toBeVisible();
  await expect(packageDetails.getByText('CNY 300 / 次',{exact:true})).toBeVisible();
  await expect(packageDetails.getByText('香港',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(packageDetails).toBeHidden();
  await expect(receivedCard).toBeFocused();
  check(await chatScroll()===previousScroll,`${width}: reading a received package preserves the chat position`);
  const archivedCard=page.locator('.package-message-card').filter({hasText:oldPackage.body});
  await expect(archivedCard.getByText(oldPackage.body,{exact:true})).toBeVisible();
  await expect(archivedCard.locator('.package-message-price')).toHaveCount(0);
  await archivedCard.click();
  await expect(packageDetails.getByText('套餐详情暂不可查看。',{exact:true})).toBeVisible();
  await expect(packageDetails.getByRole('heading',{name:oldPackage.body,exact:true})).toBeVisible();
  await packageDetails.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(archivedCard).toBeFocused();
  const openShare=async()=>{
   await page.getByRole('button',{name:'添加附件',exact:true}).click();
   const attachments=page.getByRole('dialog',{name:'分享旅途中的事',exact:true});
   await expect(attachments.getByRole('button',{name:'我的服务',exact:true})).toHaveCount(0);
   await attachments.getByRole('button',{name:'服务套餐',exact:true}).click();
  };
  await openShare();
  const sharing=page.getByRole('dialog',{name:'分享服务套餐',exact:true});
  const richCard=sharing.getByRole('button',{name:/巴黎河畔散步/});
  await expect(sharing.getByRole('listitem')).toHaveCount(2);
  await expect(richCard.getByText(sharedPackage.description,{exact:true})).toHaveCount(0);
  await expect(richCard.getByText('EUR 120 / 半日',{exact:true})).toBeVisible();
  await expect(richCard.getByText('巴黎',{exact:true})).toBeVisible();
  await expect.poll(()=>richCard.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  const fallback=sharing.getByRole('button',{name:/漫步香港/});
  await expect(fallback.locator('.cover.no-image')).toBeVisible();
  await expect(fallback.getByText('2 座城市',{exact:true})).toBeVisible();
  check(await sharing.evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth&&[...dialog.querySelectorAll('li')].every(row=>row.scrollWidth<=row.clientWidth)),`${width}: rich chat package cards fit the dialog`);
  if(width===390)await sharing.screenshot({path:resolve(out,'share-package-cards.png'),animations:'disabled'});
  await richCard.click();
  const sentCard=page.locator('.message-row.mine .package-message-card');
  await expect(sentCard.getByText(sharedPackage.title,{exact:true})).toBeVisible();
  await expect(sentCard.getByText('EUR 120 / 半日',{exact:true})).toBeVisible();
  await expect(sentCard.getByText('巴黎',{exact:true})).toBeVisible();
  await expect(sentCard.getByText(sharedPackage.description,{exact:true})).toHaveCount(0);
  await expect.poll(()=>sentCard.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  check(await sentCard.evaluate(card=>card.scrollWidth<=card.clientWidth),`${width}: the full package card fits the sent message bubble`);
  if(width===390)await sentCard.locator('..').screenshot({path:resolve(out,'sent-package-card.png'),animations:'disabled'});
  await sentCard.click();
  await expect(packageDetails.getByText(sharedPackage.description,{exact:true})).toBeVisible();
  await expect.poll(()=>packageDetails.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  if(width===390)await packageDetails.screenshot({path:resolve(out,'chat-package-details.png'),animations:'disabled'});
  await packageDetails.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(sentCard).toBeFocused();
  check(sharedMessages.length===1&&sharedMessages[0].type==='package'&&sharedMessages[0].data.packageId===sharedPackage.id,`${width}: choosing a card sends the existing package message once`);
  packagesToShare=packages;
  await openShare();
  await expect(sharing.getByText('暂无可分享的服务套餐',{exact:true})).toBeVisible();
  await sharing.getByRole('button',{name:'关闭',exact:true}).click();
  await page.locator('.thread-header').getByRole('button',{name:'返回',exact:true}).click();
  await expect(page.locator('.thread-header')).toBeHidden();
  inChat=false;
  await page.locator('.bottom-nav button[data-tab="profile"]').click();await page.locator('.owner-name').waitFor();
  const overview=page.locator('.owner-overview');
  const publicSection=overview.getByRole('region',{name:'服务套餐',exact:true});
  await expect(publicSection).toHaveCount(0);
  await overview.getByRole('button',{name:'编辑主页',exact:true}).click();
  const editPackages=publicSection.getByRole('button',{name:'编辑服务套餐',exact:true});
  await expect(publicSection.getByText('暂无公开套餐',{exact:true})).toBeVisible();
  await editPackages.click();
  const management=page.getByRole('dialog',{name:'我的服务套餐',exact:true});
  const card=management.getByRole('listitem');
  await card.getByText('草稿',{exact:true}).waitFor();
  check(await card.getByText(`CNY 80 / ${savedUnitLabel}`,{exact:true}).isVisible()&&await card.getByText('1 座城市',{exact:true}).isVisible(),`${width}: the card shows its draft status, price and city count`);
  const actions=card.locator('.package-management-actions');
  await expect(actions.getByRole('button')).toHaveText(['','']);
  await expect(actions.getByRole('button',{name:'编辑',exact:true}).locator('svg')).toBeVisible();
  await expect(actions.getByRole('button',{name:'删除',exact:true}).locator('svg')).toBeVisible();
  check(await card.evaluate(item=>{
   const summary=item.querySelector('.package-management-summary').getBoundingClientRect();
   const controls=item.querySelector('.package-management-actions').getBoundingClientRect();
   return controls.left>=summary.right-1&&controls.top<summary.bottom&&item.scrollWidth<=item.clientWidth;
  }),`${width}: package icon actions fit to the right of the summary`);
  if(width===390)await management.screenshot({path:resolve(out,'package-manager-list.png'),animations:'disabled'});
  await management.getByRole('button',{name:'编辑',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'服务详情',exact:true});await editor.waitFor();check(await editor.locator('.city-checkboxes').count()===0,`${width}: inline package city checkboxes are removed`);
  const draft=editor.getByRole('button',{name:'保存草稿',exact:true});
  const publish=editor.getByRole('button',{name:'公开发布',exact:true});
  await expect(editor.getByLabel('保存方式',{exact:true})).toHaveCount(0);
  await expect(editor.locator('footer').getByRole('button')).toHaveText(['保存草稿','公开发布']);
  const [draftBounds,publishBounds]=await Promise.all([draft.boundingBox(),publish.boundingBox()]);
  check(draftBounds&&publishBounds&&draftBounds.y===publishBounds.y&&draftBounds.x+draftBounds.width<=publishBounds.x&&publishBounds.x+publishBounds.width<=width,`${width}: both save actions fit side by side in the footer`);
  const uploadCover=editor.getByRole('button',{name:'上传封面',exact:true});
  const replaceCover=editor.getByRole('button',{name:'更换封面',exact:true});
  if(width===390){
   const chooseCover=async trigger=>{
    const chooser=page.waitForEvent('filechooser');
    await trigger.click();
    await (await chooser).setFiles({name:'cover.png',mimeType:'image/png',buffer:Buffer.from('cover fixture')});
   };
   await chooseCover(uploadCover);
   await expect(replaceCover.locator('img')).toHaveAttribute('src',coverUrl(1));
   await expect(uploadCover).toHaveCount(0);
   failCover=true;await chooseCover(replaceCover);
   await expect(editor.getByRole('alert')).toBeVisible();
   await expect(replaceCover.locator('img')).toHaveAttribute('src',coverUrl(1));
   await chooseCover(replaceCover);
   await expect(replaceCover.locator('img')).toHaveAttribute('src',coverUrl(2));
  }
  const unit=editor.getByLabel('计价单位',{exact:true});
  await expect(unit).toHaveValue(savedUnit);
  await expect(unit.locator('option:enabled')).toHaveText(['小时','半日','天','次']);
  if(width===360)await unit.selectOption('half-day');
  if(width===430)await expect(unit.locator('option[value="trip"]:disabled')).toHaveCount(1);
  await editor.getByLabel('名称',{exact:true}).fill(`未保存的套餐 ${width}`);await editor.getByLabel('服务内容',{exact:true}).fill('已修改但尚未保存的内容');await editor.getByLabel('报价',{exact:true}).fill('120');
  await editor.getByRole('button',{name:'选择服务城市',exact:true}).click();const picker=page.getByRole('dialog',{name:'服务城市',exact:true});await picker.getByText('全部 270 座城市',{exact:true}).waitFor();
  check(await picker.getByRole('button',{name:'清空',exact:true}).count()===0,`${width}: package city selection requires at least one city`);
  check(offsets.includes(250)&&await picker.getByRole('checkbox').count()===270,`${width}: package picker loads every catalogue page`);
  check(await picker.getByRole('checkbox',{name:'上海 · 中国',exact:true}).getAttribute('aria-checked')==='true'&&await picker.getByRole('checkbox',{name:'巴黎 · 法国',exact:true}).getAttribute('aria-checked')==='false',`${width}: package cities are preselected independently of profile cities`);
  const search=picker.getByRole('searchbox');await search.fill('HK');await picker.getByRole('checkbox',{name:'香港 · 中国',exact:true}).click();
  await search.fill('Sao Paulo');check(await picker.getByRole('checkbox').count()===1,`${width}: accented city search works like the personal city picker`);
  await search.fill('not-a-city');await picker.getByText('未找到城市',{exact:true}).waitFor();
  await picker.getByRole('button',{name:'返回',exact:true}).click();await picker.waitFor({state:'hidden'});
  check(writes.length===0&&profileWrites.length===0&&packages[0].cityIds.join(',')==='city-shanghai',`${width}: cancelling selection writes neither package nor profile`);
  check(await editor.getByLabel('名称',{exact:true}).inputValue()===`未保存的套餐 ${width}`&&await editor.getByLabel('报价',{exact:true}).inputValue()==='120',`${width}: returning retains unsaved package fields`);
  await editor.getByRole('button',{name:'选择服务城市',exact:true}).click();await picker.getByText('全部 270 座城市',{exact:true}).waitFor();
  await picker.getByRole('checkbox',{name:'上海 · 中国',exact:true}).click();check(await picker.getByRole('button',{name:'确定所选城市（0）',exact:true}).isDisabled(),`${width}: packages require at least one service city`);
  await search.fill('香港');await picker.getByRole('checkbox',{name:'香港 · 中国',exact:true}).click();await search.fill('上海');await picker.getByRole('checkbox',{name:'上海 · 中国',exact:true}).click();
  await search.fill('Catalogue city 265');await picker.getByRole('checkbox',{name:'收录城市 265 · 中国',exact:true}).click();await search.fill('中国');check(await picker.getByRole('checkbox').count()>1,`${width}: localized country names are searchable`);
  if(width===390){await search.fill('香港');await page.screenshot({path:resolve(out,'package-city-search.png'),animations:'disabled'});}
  await picker.getByRole('button',{name:'确定所选城市（3）',exact:true}).click();await picker.waitFor({state:'hidden'});
  const summary=editor.getByRole('button',{name:'选择服务城市',exact:true});await summary.getByText(/香港/).waitFor();check((await summary.innerText()).includes('收录城市 265'),`${width}: confirmed cities appear in the package summary beyond the first catalogue page`);
  check(writes.length===0&&profileWrites.length===0,`${width}: confirming cities only updates the package draft`);
  const saveAction=width===390?publish:draft;
  if(width===390){
   await replaceCover.scrollIntoViewIfNeeded();
   await editor.screenshot({path:resolve(out,'package-save-actions.png'),animations:'disabled'});
  }
  failSave=true;await saveAction.click();await editor.getByRole('alert').filter({hasText:'操作未能完成，请稍后重试。'}).waitFor();check((await summary.innerText()).includes('香港')&&await editor.getByLabel('名称',{exact:true}).inputValue()===`未保存的套餐 ${width}`,`${width}: save failure preserves cities and other package inputs`);
  await saveAction.click();await editor.waitFor({state:'hidden'});
  check(JSON.stringify(packages[0].cityIds.slice().sort())===JSON.stringify(['city-hong-kong','city-shanghai','city-fixture-265'].sort())&&packages[0].title===`未保存的套餐 ${width}`,`${width}: saving the package submits its selected cities`);
  check(writes[0].status===(width===390?'published':'draft'),`${width}: the chosen button sends its publication status directly`);
  check(packages[0].unit===(width===430?'trip':'half-day'),`${width}: saving a package preserves the selected unit`);
  check(user.cityIds.join(',')==='city-paris'&&profileWrites.length===0,`${width}: package city selection never changes personal service cities`);
  if(width===390){
   await expect(publicSection.getByText(`未保存的套餐 ${width}`,{exact:true})).toBeVisible();
   assert.equal(packages[0].image,coverUrl(2));
   await card.getByRole('button',{name:'编辑',exact:true}).click();
   await expect(replaceCover.locator('img')).toHaveAttribute('src',coverUrl(2));
   await expect(uploadCover).toHaveCount(0);
   await draft.click();await editor.waitFor({state:'hidden'});
   await expect(publicSection.getByText('暂无公开套餐',{exact:true})).toBeVisible();
   await expect(card.getByText('草稿',{exact:true})).toBeVisible();
   await card.getByRole('button',{name:'编辑',exact:true}).click();await publish.click();await editor.waitFor({state:'hidden'});
   await expect(publicSection.getByText(`未保存的套餐 ${width}`,{exact:true})).toBeVisible();
   check(writes[1].status==='draft'&&writes[2].status==='published','an existing public experience can be saved as a private draft and made public again');
  }else{
   await expect(card.getByText('草稿',{exact:true})).toBeVisible();
   await expect(publicSection.getByText('暂无公开套餐',{exact:true})).toBeVisible();
  }
  await management.getByRole('button',{name:'发布服务',exact:true}).click();
  await expect(uploadCover).toBeVisible();
  await expect(publish).toBeVisible();
  await publish.click();
  check(await editor.getByLabel('名称',{exact:true}).evaluate(field=>field.validity.valueMissing)&&writes.length===(width===390?3:1),`${width}: publishing validates an incomplete form before submitting`);
  await expect(unit).toHaveValue('day');
  await expect(unit.locator('option')).toHaveText(['小时','半日','天','次']);
  await editor.getByRole('button',{name:'选择服务城市',exact:true}).click();await picker.getByText('全部 270 座城市',{exact:true}).waitFor();
  check(await picker.getByRole('checkbox',{name:'巴黎 · 法国',exact:true}).getAttribute('aria-checked')==='true'&&await picker.getByRole('checkbox',{name:'香港 · 中国',exact:true}).getAttribute('aria-checked')==='false',`${width}: a new package starts from profile cities rather than a previous package draft`);
  const box=await picker.boundingBox();check(box.x>=0&&box.x+box.width<=width+1&&await picker.evaluate(element=>element.scrollWidth<=element.clientWidth),`${width}: city selection fits the mobile viewport`);
  await picker.getByRole('button',{name:'返回',exact:true}).click();await picker.waitFor({state:'hidden'});
  await editor.getByRole('button',{name:'关闭',exact:true}).click();await editor.waitFor({state:'hidden'});
  await expect(management.getByRole('button',{name:'发布服务',exact:true})).toBeFocused();
  const remove=card.getByRole('button',{name:'删除',exact:true});
  const confirmation=page.getByRole('dialog',{name:'删除服务套餐',exact:true});
  await remove.click();
  await expect(confirmation).toContainText(packages[0].title);
  if(width===390)await expect(confirmation).toContainText('公开主页');
  if(width===430)await page.keyboard.press('Escape');
  else await confirmation.getByRole('button',{name:'取消',exact:true}).click();
  await expect(confirmation).toBeHidden();
  await expect(remove).toBeFocused();
  check(deleteRequests===0,`${width}: opening and cancelling the confirmation sends no deletion request`);
  await remove.click();
  const confirm=confirmation.getByRole('button',{name:'确认删除',exact:true});
  if(width===390){
   await confirmation.screenshot({path:resolve(out,'package-delete-confirmation.png'),animations:'disabled'});
   failDelete=true;
   await confirm.click();
   await expect(confirmation.getByRole('alert')).toBeVisible();
   await expect(confirm).toBeEnabled();
   check(deleteRequests===1&&packages[0].status==='published','a failed deletion leaves the published package intact and can be retried');
  }
  await confirm.click();
  await expect(confirmation).toBeHidden();
  await management.getByRole('heading',{name:'还没有服务套餐',exact:true}).waitFor();
  await expect(management.getByRole('heading',{name:'我的服务套餐',exact:true})).toBeFocused();
  await expect(publicSection.getByText('暂无公开套餐',{exact:true})).toBeVisible();
  check(deleteRequests===(width===390?2:1)&&await card.count()===0,`${width}: confirming deletion removes the package from the list and profile`);
  if(width===390){
   await management.screenshot({path:resolve(out,'package-manager-empty.png'),animations:'disabled'});
   await management.getByRole('button',{name:'发布服务',exact:true}).click();await editor.waitFor();
   check(await editor.getByLabel('名称',{exact:true}).inputValue()==='','the empty state opens a fresh service form');
   await editor.getByRole('button',{name:'关闭',exact:true}).click();await editor.waitFor({state:'hidden'});
  }
  await management.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(editPackages).toBeFocused();
  await expect(overview).toHaveAttribute('data-mode','edit');
  await overview.getByRole('button',{name:'完成编辑主页',exact:true}).click();
  await expect(publicSection).toHaveCount(0);
  check(true,`${width}: closing package management returns to profile editing, and preview hides the empty section`);
  await context.close();
 }
 check(errors.length===0,`no browser errors: ${errors.join('; ')}`);await writeFile(resolve(out,'report.json'),JSON.stringify({passed:true,checks},null,2));console.log(`profile-package-cities: ${checks.length} checks passed`);
}finally{await browser.close();}
