import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const viewer={id:'keyboard-viewer',name:'测试甲',avatar:'',bio:'',tags:[],cityIds:[],verified:true,role:'user',accountType:'individual'};
const peer={...viewer,id:'keyboard-peer',name:'测试乙'};
const member={...viewer,id:'keyboard-group-member',name:'测试丙'};
const item={id:'keyboard-thread',peer,updatedAt:'2026-12-02T00:00:00Z',unread:0};
const group={id:'keyboard-group',kind:'group',title:'YoTrip 测试群聊',updatedAt:item.updatedAt,unread:0,lastMessage:'群聊消息'};
const groupMessage={id:'group-message',conversationId:group.id,sequence:1,senderId:member.id,senderName:member.name,
 clientMessageId:'group-message',type:'text',body:group.lastMessage,createdAt:group.updatedAt};
const groupHistory=Array.from({length:30},(_,i)=>({...groupMessage,id:'group-'+i,clientMessageId:'group-'+i,sequence:i+1}));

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
     height:{configurable:true,value:height},offsetTop:{configurable:true,value:offsetTop}
    });
    visualViewport.dispatchEvent(new Event(event));
   };
  },{user:viewer,mobile});
  const history=[];
  let blockedByMe=false;
  await context.routeWebSocket('**/api/v1/ws**',ws=>ws.close());
  await context.route('**/globe/**',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
  await context.route('**/api/v1/**',r=>{
   const path=new URL(r.request().url()).pathname;
   let json={items:[]};
   if(path.endsWith('/me'))json=viewer;
   if(path.endsWith('/conversations')){
    const cursor=new URL(r.request().url()).searchParams.get('cursor');
    json={items:cursor?[group]:[item],groupsEnabled:true,nextCursor:cursor?null:'older'};
   }
   if(path.endsWith('/'+group.id+'/members'))json={items:[viewer,member]};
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
   if(path.endsWith('/'+group.id+'/messages'))json={items:groupHistory,nextCursor:null};
   if(path.endsWith('/'+item.id+'/messages')){
    if(r.request().method()==='POST'){
     json={...r.request().postDataJSON(),id:'sent',sequence:1,senderId:viewer.id,conversationId:item.id,createdAt:new Date().toISOString()};
     history.push(json);
    }else json={items:history,nextCursor:null};
   }
   return r.fulfill({json});
  });
  const page=await context.newPage();
  await page.goto(base);
  const search=page.getByRole('searchbox',{name:'搜索联系人或群聊'});
  await expect(page.locator('.conversation-row')).toHaveCount(1);
  const searchBorder=()=>search.evaluate(input=>getComputedStyle(input.closest('form')).borderTopColor);
  const restingSearchBorder=await searchBorder();
  await search.focus();
  await expect(search).toHaveCSS('outline-style','none');
  await expect(search).toHaveCSS('border-top-width','0px');
  assert.notEqual(await searchBorder(),restingSearchBorder,'the search container shows the single focus border');
  if(mobile){
   const before=(await search.boundingBox()).y;
   await page.evaluate(()=>window.setKeyboardViewport(404,0,'resize'));
   await expect(page.locator('.bottom-nav')).toBeHidden();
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
  await page.evaluate(()=>window.setKeyboardViewport(844,0,'resize'));
  await page.getByRole('button',{name:'清除搜索'}).click();
  await page.locator('.conversation-row').filter({hasText:peer.name}).click();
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
  await visitProfile(viewer.name,sent.getByRole('button',{name:`查看 ${viewer.name} 的主页`}));
  await expect(sent).toContainText('第10行');
  await page.locator('.thread-header').getByRole('button',{name:'返回'}).click();
  await search.fill('群聊');
  await page.locator('.conversation-row').filter({hasText:group.title}).click();
  const lastMessage=page.locator('[data-message-sequence="30"]');
  await expect(lastMessage).toBeInViewport();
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
  await page.locator('.thread-header').getByRole('button',{name:'返回'}).click();
  await expect(search).toHaveValue('群聊');
  await expect(page.locator('.conversation-row')).toHaveText(/YoTrip 测试群聊/);
  console.log('PASS chat actions, search, keyboard, sending and avatar profile navigation at '+width+'px');
  await context.close();
 }
}finally{await browser.close();}
