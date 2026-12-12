import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const viewer={id:'keyboard-viewer',name:'测试甲',avatar:'',bio:'',tags:[],cityIds:[],verified:true,role:'user',accountType:'individual'};
const peer={...viewer,id:'keyboard-peer',name:'测试乙'};
const member={...viewer,id:'keyboard-group-member',name:'测试丙'};
const contacts=[peer,member,...Array.from({length:20},(_,i)=>({id:`contact-${i}`,name:`联系人 ${i+1}`,avatar:''}))];
const item={id:'keyboard-thread',peer,updatedAt:'2026-12-02T00:00:00Z',unread:0};
const group={id:'keyboard-group',kind:'group',title:'YoTrip 测试群聊',updatedAt:item.updatedAt,unread:0,lastMessage:'群聊消息'};
const groupMessage={id:'group-message',conversationId:group.id,sequence:1,senderId:member.id,senderName:member.name,
 clientMessageId:'group-message',type:'text',body:group.lastMessage,createdAt:group.updatedAt};
const groupHistory=Array.from({length:40},(_,i)=>({...groupMessage,id:'group-'+i,clientMessageId:'group-'+i,sequence:i+1}));
const newGroupMessage={...groupMessage,id:'group-new',clientMessageId:'group-new',sequence:41};
const activityImage='/api/v1/media/00000000-0000-4000-8000-000000000001';
const fallbackImage='/api/v1/media/00000000-0000-4000-8000-000000000002';
const activities=[['有照片的手记',activityImage],['需要原图的手记',fallbackImage],['只有文字的手记']].map(([title,image],index)=>({
 id:String(index+1),kind:'like',actor:peer,createdAt:item.updatedAt,unread:false,post:{id:`story-${index}`,title,image},
 comment:{id:`comment-${index}`,body:'好！'},
}));
const replyActivity={...activities[0],id:'4',kind:'comment',comment:{id:'reply',parentId:'parent',body:'fine'}};

try{
 for(const width of [320,390,1280]){
  const mobile=width<800;
  const context=await browser.newContext({viewport:{width,height:844},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
  await context.addInitScript(({user,mobile})=>{
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
   sessionStorage.setItem('ourworld.frontend.tab','chat');
   localStorage.setItem('ourworld.locale','zh');
   if(mobile){
    const supports=CSS.supports.bind(CSS);
    CSS.supports=(...args)=>args[0]==='-webkit-touch-callout'&&args[1]==='none'||supports(...args);
   }
   // Mobile browsers can report a keyboard resize and a later pan as separate events.
   window.setKeyboardViewport=(height,offsetTop,event)=>{
    Object.defineProperties(visualViewport,{
     height:{configurable:true,value:height},offsetTop:{configurable:true,value:offsetTop},
     pageTop:{configurable:true,value:scrollY+offsetTop}
    });
    visualViewport.dispatchEvent(new Event(event));
   };
  },{user:viewer,mobile});
  const history=[],imageRequests=[];
  let blockedByMe=false;
  let listedGroup=group;
  let listedDirect=item;
  let waitForOlderPage;
  let waitForEarlierMessages;
  let hasNewGroupMessage=false;
  let removedDirectOnServer=false;
  let peerReadSequence=0,readThrough=0;
  await context.routeWebSocket('**/api/v1/ws**',ws=>ws.close());
  await context.route('**/globe/**',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
  await context.route('**/api/v1/**',async r=>{
   const {pathname:path,searchParams}=new URL(r.request().url());
   if(path===activityImage||path===fallbackImage){
    const preview=searchParams.get('preview');
    imageRequests.push({path,preview});
    if(path===fallbackImage&&preview)return r.fulfill({status:404});
    return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"/>'});
   }
   let json={items:[]};
   if(path.endsWith('/me'))json=viewer;
   if(path.endsWith('/activity'))json={items:[...activities,replyActivity],nextCursor:null};
   if(path.endsWith('/conversations')){
    const params=new URL(r.request().url()).searchParams;
    assert.equal(params.has('includeRemoved'),false,'search uses the visible list endpoint on every page');
    const cursor=params.get('cursor');
    if(cursor&&waitForOlderPage)await waitForOlderPage;
    json=removedDirectOnServer
     ?{items:[listedGroup],groupsEnabled:true,blockListEnabled:true,listStateSync:true,nextCursor:null}
     :{items:cursor?[listedGroup]:[listedDirect],groupsEnabled:true,blockListEnabled:true,nextCursor:cursor?null:'older'};
   }
   if(path.endsWith('/'+group.id+'/members'))json={items:[viewer,member]};
   if(path.endsWith('/conversations/group/contacts'))json={items:contacts};
   if(path.endsWith('/blocks/'+peer.id)){
    const method=r.request().method();
    if(method==='PUT')blockedByMe=true;
    if(method==='DELETE')blockedByMe=false;
    json={blockedByMe};
   }
   if(path.includes('/users/')){
    const user=[viewer,peer,member].find(user=>path.endsWith('/'+user.id));
    assert.ok(user,'request uses the avatar owner’s user ID');
    json={user,layout:null,places:[],reviews:[],packages:[],posts:[]};
   }
   if(path.endsWith('/'+group.id+'/messages')){
    const params=new URL(r.request().url()).searchParams;
    if(params.has('before')){
     await waitForEarlierMessages;
     json={items:groupHistory.slice(0,10),nextCursor:null};
    }else if(params.has('after')){
     json={items:hasNewGroupMessage&&Number(params.get('after'))<newGroupMessage.sequence?[newGroupMessage]:[],nextCursor:null};
    }else{
     const recent=groupHistory.slice(10);
     if(hasNewGroupMessage)recent.push(newGroupMessage);
     json={items:recent,nextCursor:'11'};
    }
   }
   if(path.endsWith('/'+item.id+'/read')&&r.request().method()==='PUT')readThrough=r.request().postDataJSON().sequence;
   if(path.endsWith('/'+item.id+'/messages')){
    if(r.request().method()==='POST'){
     json={...r.request().postDataJSON(),id:'sent',sequence:1,senderId:viewer.id,conversationId:item.id,createdAt:new Date().toISOString()};
     history.push(json);
    }else json={items:history,nextCursor:null,peerReadSequence};
   }
   return r.fulfill({json});
  });
  const page=await context.newPage();
  await page.goto(base);
  const search=page.getByRole('searchbox',{name:'搜索联系人或群聊'});
  const openSearch=page.getByRole('button',{name:'搜索会话',exact:true});
  const nav=page.locator('.bottom-nav');
  await expect(page.locator('.conversation-row')).toHaveCount(1);
  await expect(search).toHaveCount(0);
  if(mobile)await openSearch.tap();else await openSearch.click();
  await expect(search).toBeFocused();
  await expect(page.locator('.message-categories')).toHaveCount(0);
  const searchBorder=()=>search.evaluate(input=>getComputedStyle(input.closest('form')).borderTopColor);
  await search.blur();
  const restingSearchBorder=await searchBorder();
  await search.focus();
  await expect(search).toHaveCSS('outline-style','none');
  await expect(search).toHaveCSS('border-top-width','0px');
  assert.notEqual(await searchBorder(),restingSearchBorder,'the search container shows the single focus border');
  const restingNav=await nav.boundingBox();
  if(mobile){
   const before=(await search.boundingBox()).y;
   await page.evaluate(()=>window.setKeyboardViewport(404,0,'resize'));
   await expect(nav).toBeVisible();
   assert.deepEqual(await nav.boundingBox(),restingNav);
   assert.equal((await search.boundingBox()).y,before,'the search bar stays in place when the keyboard opens');
  }
  await search.dispatchEvent('compositionstart');
  await search.fill('ce shi');
  await expect(page.locator('.conversation-row')).toHaveCount(1);
  await search.fill('试乙');
  await search.dispatchEvent('compositionend');
  await expect(page.locator('.conversation-row')).toHaveText(/测试乙/);
  await search.fill('没有匹配的会话');
  await expect(page.getByText('没有找到匹配的联系人或群聊')).toBeVisible();
  await page.getByRole('button',{name:'清除搜索'}).click();
  await expect(search).toHaveValue('');
  await search.fill(' yOtRiP ');
  await expect(page.locator('.conversation-row')).toHaveText(/YoTrip 测试群聊/);
  await search.press('Enter');
  await expect(search).not.toBeFocused();
  if(mobile){
   await page.evaluate(()=>window.setKeyboardViewport(805,0,'resize'));
   assert.deepEqual(await nav.boundingBox(),restingNav,'bottom navigation does not move during keyboard dismissal');
  }
  await page.evaluate(()=>window.setKeyboardViewport(844,0,'resize'));
  assert.deepEqual(await nav.boundingBox(),restingNav);
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await expect(search).toHaveCount(0);
  await expect(openSearch).toBeFocused();
  await openSearch.click();
  await expect(search).toHaveValue('');
  await search.press('Escape');
  await expect(page.locator('.message-categories')).toBeVisible();
  await page.getByRole('button',{name:'赞和收藏',exact:true}).click();
  const reactions=page.getByRole('region',{name:'赞和收藏',exact:true});
  const activityRow=title=>reactions.locator('.message-activity-action').filter({hasText:title});
  const cover=activityRow('有照片的手记').locator('img.cover');
  await expect(cover).toHaveAttribute('src',/\?preview=cover$/);
  await expect.poll(()=>cover.evaluate(img=>img.naturalWidth)).toBe(48);
  assert.ok(!imageRequests.some(request=>request.path===activityImage&&!request.preview),'a successful preview avoids loading the original');
  const originalCover=activityRow('需要原图的手记').locator('img.cover');
  await expect(originalCover).toHaveAttribute('src',fallbackImage);
  await expect.poll(()=>originalCover.evaluate(img=>img.naturalWidth)).toBe(48);
  await expect(activityRow('只有文字的手记').locator('.lucide-chevron-right')).toBeVisible();
  await openSearch.click();
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(page.getByRole('region',{name:'赞和收藏',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'返回会话',exact:true}).click();
  await page.getByRole('button',{name:'互动评论',exact:true}).click();
  const replyRow=page.getByRole('region',{name:'互动评论',exact:true}).locator('.message-activity-action').filter({hasText:'fine'});
  const replyPreview=replyRow.getByText('fine',{exact:true});
  await expect(replyRow).toContainText('回复了你的评论');
  assert.ok(await replyPreview.evaluate(el=>{
   const copy=el.closest('.message-activity-copy');
   for(let node=el;node!==copy;node=node.parentElement){
    if(getComputedStyle(node).backgroundColor!=='rgba(0, 0, 0, 0)')return false;
   }
   return el.getBoundingClientRect().left===copy.getBoundingClientRect().left;
  }),'short replies align with the notification text without a background box');
  await expect.poll(()=>replyRow.locator('img.cover').evaluate(img=>img.naturalWidth)).toBe(48);
  await page.getByRole('button',{name:'返回会话',exact:true}).click();
  const messageMore=page.getByRole('button',{name:'更多操作',exact:true});
  const messageActions=page.getByRole('group',{name:'消息操作',exact:true});
  await messageMore.click();
  await expect(messageActions).toBeInViewport({ratio:1});
  await expect(messageActions.getByRole('button')).toHaveText(['新建群聊','查看黑名单']);
  await messageActions.getByRole('button',{name:'查看黑名单',exact:true}).focus();
  await page.keyboard.press('Escape');
  await expect(messageActions).toBeHidden();
  await expect(messageMore).toBeFocused();
  await messageMore.click();
  await messageActions.getByRole('button',{name:'新建群聊',exact:true}).click();
  const picker=page.getByRole('dialog',{name:'新建群聊'});
  const groupName=picker.getByRole('textbox',{name:'群聊名称'});
  const contactSearch=picker.getByRole('searchbox',{name:'搜索联系人'});
  await expect(picker.getByRole('checkbox')).toHaveCount(contacts.length);
  const pickerFrame=()=>picker.evaluate(dialog=>{
   const y=selector=>Math.round(dialog.querySelector(selector).getBoundingClientRect().top-visualViewport.offsetTop);
   return {
    header:y('.modal-header'),name:y('.group-picker-identity input'),search:y('.group-picker-search input'),
    bottom:Math.round(dialog.querySelector('.modal-footer').getBoundingClientRect().bottom-visualViewport.offsetTop),
    bodyScroll:dialog.querySelector('.modal-body').scrollTop
   };
  });
  const restingPicker=await pickerFrame();
  const setPickerViewport=async(height,top,event)=>{
   await page.evaluate(([h,y,e])=>window.setKeyboardViewport(h,y,e),[height,top,event]);
   await expect.poll(pickerFrame).toEqual({...restingPicker,bottom:height});
  };
  if(mobile)await groupName.tap();
  await groupName.fill('键盘测试群');
  if(mobile){
   await expect(page.locator('html')).toHaveCSS('overflow-y','clip');
   await setPickerViewport(404,0,'resize');
   await setPickerViewport(370,66,'pending');
  }
  if(mobile)await contactSearch.tap();
  else await contactSearch.focus();
  if(mobile){
   await setPickerViewport(360,85,'scroll');
   const results=picker.locator('.group-picker-results');
   await results.evaluate(list=>{list.scrollTop=100;});
   assert.equal(await results.evaluate(list=>list.scrollTop),100);
   await expect.poll(pickerFrame).toEqual({...restingPicker,bottom:360});
  }
  await contactSearch.fill(member.name);
  await expect(picker.getByRole('checkbox')).toHaveCount(1);
  if(mobile){
   await setPickerViewport(660,42,'resize');
   await setPickerViewport(844,0,'pending');
   await groupName.focus();
   await setPickerViewport(380,31,'pending');
   await groupName.blur();
   await setPickerViewport(844,0,'resize');
  }
  await expect(groupName).toHaveValue('键盘测试群');
  await expect(contactSearch).toHaveValue(member.name);
  await picker.getByRole('checkbox',{name:member.name}).click();
  await expect(picker.getByRole('checkbox',{name:member.name})).toBeChecked();
  await contactSearch.fill('');
  await picker.getByRole('checkbox',{name:peer.name}).click();
  await expect(picker.getByRole('button',{name:'创建群聊'})).toBeEnabled();
  await picker.getByRole('button',{name:'返回'}).click();
  await expect(picker).toBeHidden();
  const directRow=page.locator('.conversation-row').filter({hasText:peer.name});
  const groupRow=page.locator('.conversation-row').filter({hasText:group.title});
  const openAtLatest=async(row,sequence)=>{
   await page.emulateMedia({reducedMotion:'no-preference'});
   await page.evaluate(sequence=>{
    window.firstMessageFrame=new Promise(resolve=>{
     const sample=()=>{
      const latest=document.querySelector(`[data-message-sequence="${sequence}"]`);
      const list=latest?.closest('.message-scroll');
      if(list?.clientHeight)resolve(list.scrollHeight-list.clientHeight-list.scrollTop);
      else requestAnimationFrame(sample);
     };
     requestAnimationFrame(sample);
    });
   },sequence);
   await row.click();
   const latest=page.locator(`[data-message-sequence="${sequence}"]`);
   await expect(latest).toBeAttached();
   assert.ok(await page.evaluate(()=>window.firstMessageFrame)<=1,'the first frame with messages shows the latest message without an animation');
   await expect(latest).toBeInViewport();
   await page.emulateMedia({reducedMotion:'reduce'});
   return latest;
  };
  const swipeLeft=async row=>{
   await row.scrollIntoViewIfNeeded();
   const rect=await row.boundingBox();
   const x=Math.round(rect.x+rect.width*.8),y=Math.round(rect.y+rect.height/2);
   if(mobile&&browser.browserType().name()==='chromium'){
    const touch=await context.newCDPSession(page);
    try{
     await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
     for(const distance of [20,45,80,120,150]){
      await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-distance,y}]});
     }
     await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }finally{await touch.detach();}
   }else{
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x-150,y,{steps:8});
    await page.mouse.up();
   }
   await expect(row).toHaveAttribute('aria-expanded','true');
   const moved=await row.boundingBox();
   const bar=row.locator('..').locator('.conversation-swipe-actions');
   const buttons=bar.getByRole('button');
   await expect(buttons).toHaveText(['标为未读','删除']);
   const strip=await bar.boundingBox();
   assert.equal(moved.width,rect.width,'swiping preserves the whole row width');
   assert(Math.abs(rect.x-moved.x-strip.width)<1,'the whole row slides left to expose the action bar');
   assert(Math.abs(moved.x+moved.width-strip.x)<1,'the bar sits against the row');
   for(const [index,action] of (await buttons.all()).entries()){
    const button=await action.boundingBox();
    assert(button.width>=44&&button.height>=44,'each action has a full-size touch target');
    assert(Math.abs(button.width-strip.width/2)<1,'swipe actions have equal widths');
    assert(Math.abs(button.x-strip.x-index*strip.width/2)<1,'actions form one continuous bar');
    assert.equal(button.y,rect.y,'actions share the top of the row');
    assert(button.height>=rect.height-1,'actions fill the height of the row');
   }
  };
  await page.evaluate(({userId,id,updatedAt})=>{
   localStorage.setItem(`yotrip.chat.list.${encodeURIComponent(userId)}.${encodeURIComponent(id)}`,`hidden:${updatedAt}`);
  },{userId:viewer.id,id:item.id,updatedAt:item.updatedAt});
  await page.reload();
  await expect(page.getByText('从一座城市，认识一个人')).toBeVisible();
  await openSearch.click();
  await search.fill(peer.name);
  await expect(page.getByText('没有找到匹配的联系人或群聊')).toBeVisible();
  await expect(directRow).toHaveCount(0);
  listedDirect={...item,updatedAt:'2026-12-03T00:00:00Z'};
  await page.evaluate(({conversationId,senderId})=>window.dispatchEvent(new CustomEvent('yotrip:realtime',{
   detail:{event:'message.created',data:{conversationId,senderId}},
  })),{conversationId:item.id,senderId:peer.id});
  await expect(directRow).toBeVisible();
  await search.press('Enter');
  await directRow.click();
  await expect(page.locator('.thread-name')).toHaveText(peer.name);
  await page.locator('.thread-header').getByRole('button',{name:'返回'}).click();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await expect(directRow).toBeVisible();
  await swipeLeft(directRow);
  await page.getByRole('button',{name:'标为未读',exact:true}).click();
  await expect(directRow.getByRole('img',{name:'未读消息'})).toBeVisible();
  await expect(directRow).toHaveAttribute('aria-expanded','false');
  await directRow.click();
  await page.getByRole('button',{name:'添加附件',exact:true}).click();
  const attachments=page.getByRole('dialog',{name:'分享旅途中的事',exact:true});
  await expect(attachments.getByRole('button',{name:'联系方式',exact:true})).toHaveCount(0);
  await expect(attachments.getByRole('button',{name:'行程与评价',exact:true})).toHaveCount(0);
  const choosePhoto=attachments.getByRole('button',{name:'图片',exact:true});
  const [photoPicker]=await Promise.all([page.waitForEvent('filechooser'),choosePhoto.click()]);
  await expect(attachments).toBeVisible();
  await photoPicker.setFiles([]);
  await expect(choosePhoto).toBeVisible();
  await attachments.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(attachments).toBeHidden();
  const more=page.locator('.thread-header').getByRole('button',{name:'更多'});
  const actions=page.getByRole('group',{name:'私聊操作'});
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded','true');
  await expect(actions).toBeInViewport({ratio:1});
  const reportAction=actions.getByRole('button',{name:'举报用户'});
  const blockAction=actions.getByRole('button',{name:'拉黑用户'});
  await expect(blockAction).toBeEnabled();
  for(const action of [reportAction,blockAction]){
   assert.ok((await action.boundingBox()).height>=44,'each action has a full-size touch target');
  }
  await blockAction.click();
  await actions.getByRole('button',{name:'取消拉黑'}).click();
  await expect(blockAction).toBeEnabled();
  await reportAction.focus();
  await page.keyboard.press('Escape');
  await expect(actions).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await page.locator('.chat-introduction h2').click();
  await expect(actions).toBeHidden();
  await more.click();
  await reportAction.click();
  const report=page.getByRole('dialog',{name:'告诉我们发生了什么'});
  await expect(report).toBeVisible();
  await expect(actions).toBeHidden();
  await report.getByRole('button',{name:'关闭'}).click();
  const field=page.locator('.message-composer textarea');
  const openComposer=()=>mobile?page.locator('.chat-composer-trigger').tap():field.focus();
  const visitProfile=async(name,avatar)=>{
   await avatar.click();
   const profile=page.getByRole('dialog',{name:'个人主页'});
   await expect(profile.getByText(name,{exact:true})).toBeVisible();
   await profile.getByRole('button',{name:'返回'}).click();
   await expect(profile).toBeHidden();
   await expect(mobile?page.locator('.chat-composer-trigger'):field).toBeVisible();
  };
  await visitProfile(peer.name,page.locator('.chat-introduction').getByRole('button',{name:`查看 ${peer.name} 的主页`}));
  await expect(page.locator('.thread-name')).toHaveText(peer.name);
  await expect(page.getByRole('button',{name:'有什么值得散步的街区？'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'第一次来，你推荐从哪里开始？'})).toHaveCount(0);
  await expect(field).toHaveValue('');
  await openComposer();
  await expect(field).toBeFocused();
  if(mobile){
   const opening=await field.boundingBox();
   assert.ok(opening.y>=0&&opening.y+opening.height<=180,'the native caret starts inside the upper visible area');
  }
  const bounds=()=>page.evaluate(()=>({
   top:document.querySelector('.thread-header').getBoundingClientRect().top,
   bottom:document.querySelector('.message-composer').getBoundingClientRect().bottom
  }));
  const original=await bounds();
  for(const [height,top,event] of [[404,0,'resize'],[404,126,'pending'],[365,126,'resize']]){
   await page.evaluate(([h,t,e])=>window.setKeyboardViewport(h,t,e),[height,top,event]);
   if(mobile){
    await expect.poll(async()=>{
     const rect=await bounds();
     return [Math.round(rect.top),Math.round(rect.bottom)];
    }).toEqual([top,top+height]);
   }else assert.deepEqual(await bounds(),original,'desktop frame keeps its size');
  }
  const single=(await field.boundingBox()).height;
  const draft=Array.from({length:10},(_,i)=>'第'+(i+1)+'行').join('\n');
  await field.fill(draft);
  const multi=(await field.boundingBox()).height;
  assert(multi>single&&multi<=140,'multiline composer stays within its height limit');
  await page.locator('.send-button').click();
  await page.locator('[data-message-sequence="1"]').waitFor();
  assert.equal(history[0].body,draft);
  assert.equal((await field.boundingBox()).height,single,'sending resets composer height');
  await field.blur();
  await page.evaluate(()=>window.setKeyboardViewport(844,0,'resize'));
  assert.deepEqual(await bounds(),original,'dismissing the keyboard restores the chat frame');
  const sent=page.locator('.message-row.mine');
  await expect.poll(()=>readThrough).toBe(1);
  peerReadSequence=1;
  await page.evaluate(({conversationId,userId})=>window.dispatchEvent(new CustomEvent('yotrip:realtime',{
   detail:{event:'conversation.read',data:{conversationId,userId,sequence:1}},
  })),{conversationId:item.id,userId:peer.id});
  await visitProfile(viewer.name,sent.getByRole('button',{name:`查看 ${viewer.name} 的主页`}));
  await expect(sent.locator('.message-info')).toHaveCount(0);
  await expect(sent).toContainText('第10行');
  await page.locator('.thread-header').getByRole('button',{name:'返回'}).click();
  await expect(directRow.getByRole('img',{name:'未读消息'})).toHaveCount(0);
  await openSearch.click();
  await search.fill('群聊');
  await openAtLatest(groupRow,40);
  const earlierButton=page.getByRole('button',{name:'更早的消息'});
  const firstRecent=page.locator('[data-message-sequence="11"]');
  await earlierButton.scrollIntoViewIfNeeded();
  const recentOffset=()=>firstRecent.evaluate(el=>Math.round(el.getBoundingClientRect().top-el.closest('.message-scroll').getBoundingClientRect().top));
  const earlierMessages=Promise.withResolvers();
  waitForEarlierMessages=earlierMessages.promise;
  const requestedHistory=page.waitForRequest(request=>new URL(request.url()).searchParams.get('before')==='11');
  try{
   await earlierButton.click();
   await requestedHistory;
   hasNewGroupMessage=true;
   await page.evaluate(message=>window.dispatchEvent(new CustomEvent('yotrip:realtime',{
    detail:{event:'group.message.created',data:{conversationId:message.conversationId,sequence:message.sequence}},
   })),newGroupMessage);
   await expect(page.locator('[data-message-sequence="41"]')).toBeAttached();
   const offsetBefore=await recentOffset();
   earlierMessages.resolve();
   await expect(page.locator('[data-message-sequence="1"]')).toBeAttached();
   await expect.poll(recentOffset).toBe(offsetBefore);
  }finally{
   earlierMessages.resolve();
  }
  const lastMessage=page.locator('[data-message-sequence="41"]');
  await lastMessage.scrollIntoViewIfNeeded();
  if(mobile){
   await page.evaluate(()=>document.fonts.ready);
   await lastMessage.evaluate(el=>{
    const list=el.closest('.message-scroll');
    list.scrollTop=list.scrollHeight;
   });
   const position=()=>lastMessage.evaluate(el=>{
    const list=el.closest('.message-scroll');
    const row=el.getBoundingClientRect();
    return {
     top:Math.round(row.top-visualViewport.offsetTop),
     gap:Math.round(list.getBoundingClientRect().bottom-row.bottom),
     header:Math.round(document.querySelector('.thread-header').getBoundingClientRect().top-visualViewport.offsetTop),
     scroll:list.scrollTop
    };
   });
   const settleViewport=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const resting=await position();
   for(let cycle=0;cycle<3;cycle++){
    await openComposer();
    await expect(field).toBeFocused();
    await page.evaluate(()=>window.setKeyboardViewport(360,46,'resize'));
    await settleViewport();
    const opened=await position();
    assert.equal(opened.header,resting.header,'the header stays fixed in the visible viewport');
    assert.equal(opened.gap,resting.gap,'the latest message stays above the composer');
    assert(opened.top<resting.top,'the latest message shifts up with the keyboard');
    await page.evaluate(()=>window.setKeyboardViewport(844,0,'resize'));
    await expect(page.locator('.chat-composer-trigger')).toBeVisible();
    await settleViewport();
    assert.deepEqual(await position(),resting,'dismissing the keyboard restores the bottom-aligned list');
   }
   await lastMessage.evaluate(el=>{el.closest('.message-scroll').scrollTop=280;});
   await settleViewport();
   const historyPosition=await position();
   await openComposer();
   await page.evaluate(()=>window.setKeyboardViewport(360,46,'resize'));
   await settleViewport();
   assert.equal((await position()).scroll,historyPosition.scroll,'reading history does not snap to the latest messages');
   await page.evaluate(()=>window.setKeyboardViewport(844,0,'resize'));
   await expect(page.locator('.chat-composer-trigger')).toBeVisible();
   assert.equal((await position()).scroll,historyPosition.scroll,'dismissing preserves the history position');
  }
  await openComposer();
  await field.fill('群聊草稿');
  await field.blur();
  await visitProfile(member.name,lastMessage.getByRole('button',{name:`查看 ${member.name} 的主页`}));
  await expect(page.locator('.thread-name')).toHaveText(group.title);
  await expect(field).toHaveValue('群聊草稿');
  const olderPage=Promise.withResolvers();
  waitForOlderPage=olderPage.promise;
  await page.locator('.thread-header').getByRole('button',{name:'返回'}).click();
  await expect(search).toHaveValue('群聊');
  await expect(page.locator('.conversation-results').getByRole('status',{name:'加载中'})).toBeVisible();
  await expect(page.locator('.conversation-row')).toHaveText(/YoTrip 测试群聊/);
  await swipeLeft(groupRow);
  waitForOlderPage=undefined;
  olderPage.resolve();
  await page.getByRole('button',{name:'删除',exact:true}).click();
  const confirmation=page.getByRole('dialog',{name:'删除会话？'});
  await confirmation.getByRole('button',{name:'取消',exact:true}).click();
  await expect(groupRow).toBeVisible();
  await page.getByRole('button',{name:'删除',exact:true}).click();
  await confirmation.getByRole('button',{name:'确认删除',exact:true}).click();
  await expect(confirmation).toBeHidden();
  await expect(groupRow).toHaveCount(0);
  await page.reload();
  await page.getByRole('button',{name:'加载更多会话'}).click();
  await expect(page.getByRole('button',{name:'加载更多会话'})).toBeHidden();
  await expect(groupRow).toHaveCount(0);
  await openSearch.click();
  await search.fill('群聊');
  await expect(page.getByText('没有找到匹配的联系人或群聊')).toBeVisible();
  await expect(groupRow).toHaveCount(0);
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await expect(groupRow).toHaveCount(0);
  listedGroup={...group,updatedAt:'2026-12-03T00:00:00Z',unread:1};
  await page.evaluate(id=>window.dispatchEvent(new CustomEvent('yotrip:realtime',{
   detail:{event:'group.message.created',data:{conversationId:id,sequence:41}}
  })),group.id);
  await expect(groupRow).toBeVisible();
  await groupRow.click();
  await expect(lastMessage).toBeInViewport();
  removedDirectOnServer=true;
  history.push(...Array.from({length:30},(_,i)=>({
   ...history[0],id:`direct-${i}`,senderId:peer.id,clientMessageId:`direct-${i}`,sequence:i+2,body:`私聊消息 ${i+2}`,
   ...(i===28?{type:'trip',body:'曾约定的城市散步',data:{tripId:'retired'}}:i===29?{type:'contact',body:'local@example.test',data:{label:'Email',value:'local@example.test'}}:{}),
  })));
  await page.reload();
  await expect(groupRow).toBeVisible();
  await expect(directRow).toHaveCount(0);
  await openSearch.click();
  await search.fill(peer.name);
  await expect(page.getByText('没有找到匹配的联系人或群聊')).toBeVisible();
  const notifyDirect=senderId=>page.evaluate(data=>window.dispatchEvent(new CustomEvent('yotrip:realtime',{
   detail:{event:'message.created',data},
  })),{conversationId:item.id,senderId});
  await notifyDirect(viewer.id);
  await expect(directRow).toHaveCount(0);
  const reply={...history.at(-2),id:'direct-reply-after-removal',clientMessageId:'direct-reply-after-removal',sequence:32,type:'text',data:{},body:'对方发来的新消息'};
  history.push(reply);
  removedDirectOnServer=false;
  listedDirect={...listedDirect,lastMessage:reply.body,updatedAt:'2026-12-04T00:00:00Z'};
  await notifyDirect(peer.id);
  await expect(directRow).toBeVisible();
  await openAtLatest(directRow,32);
  await expect(page.locator('[data-message-sequence="31"] .contact-card')).toContainText('local@example.test');
  const legacyTrip=page.locator('[data-message-sequence="30"] .message-bubble');
  await expect(legacyTrip).toContainText('曾约定的城市散步');
  await expect(legacyTrip.getByRole('button')).toHaveCount(0);
  await expect(page.locator('.thread-name')).toHaveText(peer.name);
  await expect(page.locator('[data-message-sequence="1"]')).toContainText('第10行');
  await expect(page.locator('[data-message-sequence="1"] .message-info')).toHaveCount(0);
  await page.locator('.thread-header').getByRole('button',{name:'返回'}).click();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await expect(directRow).toBeVisible();
  console.log('PASS group picker, swipe actions, chat search, keyboard, sending and avatar profile navigation at '+width+'px');
  await context.close();
 }
}finally{await browser.close();}
