import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const viewer={id:'keyboard-viewer',name:'测试甲',avatar:'',bio:'',tags:[],cityIds:[],verified:true,role:'user',accountType:'individual'};
const peer={...viewer,id:'keyboard-peer',name:'测试乙'};
const item={id:'keyboard-thread',peer,updatedAt:'2026-12-02T00:00:00Z',unread:0};

try{
 for(const width of [320,390,1280]){
  const mobile=width<800;
  const context=await browser.newContext({viewport:{width,height:844},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
  await context.addInitScript(user=>{
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
   sessionStorage.setItem('ourworld.frontend.tab','chat');
   // Mobile browsers can report a keyboard resize and a later pan as separate events.
   window.setKeyboardViewport=(height,offsetTop,event)=>{
    Object.defineProperties(visualViewport,{
     height:{configurable:true,value:height},offsetTop:{configurable:true,value:offsetTop}
    });
    visualViewport.dispatchEvent(new Event(event));
   };
  },viewer);
  const history=[];
  await context.routeWebSocket('**/api/v1/ws**',ws=>ws.close());
  await context.route('**/globe/**',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
  await context.route('**/api/v1/**',r=>{
   const path=new URL(r.request().url()).pathname;
   let json={items:[]};
   if(path.endsWith('/me'))json=viewer;
   if(path.endsWith('/conversations'))json={items:[item]};
   if(path.endsWith('/messages')){
    if(r.request().method()==='POST'){
     json={...r.request().postDataJSON(),id:'sent',sequence:1,senderId:viewer.id,conversationId:item.id,createdAt:new Date().toISOString()};
     history.push(json);
    }else json={items:history,nextCursor:null};
   }
   return r.fulfill({json});
  });
  const page=await context.newPage();
  await page.goto(base);
  await page.locator('.conversation-row').click();
  const field=page.locator('.message-composer textarea');
  await field.focus();
  const bounds=()=>page.evaluate(()=>({
   top:document.querySelector('.thread-header').getBoundingClientRect().top,
   bottom:document.querySelector('.message-composer').getBoundingClientRect().bottom
  }));
  const original=await bounds();
  for(const [height,top,event] of [[404,0,'resize'],[404,126,'scroll'],[365,126,'resize']]){
   await page.evaluate(([h,t,e])=>window.setKeyboardViewport(h,t,e),[height,top,event]);
   const rect=await bounds();
   if(mobile){
    assert(Math.abs(rect.top-top)<2,'chat header stays at visual viewport top');
    assert(Math.abs(rect.bottom-top-height)<2,'composer stays immediately above the keyboard');
   }else assert.deepEqual(rect,original,'desktop frame keeps its size');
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
  console.log('PASS chat keyboard layout and send at '+width+'px');
  await context.close();
 }
}finally{await browser.close();}
