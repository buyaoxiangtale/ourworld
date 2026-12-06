import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const out=resolve('artifacts/story-comment-replies');
await mkdir(out,{recursive:true});
const user={id:'reply-viewer',name:'小林',avatar:'',bio:'',accountType:'individual',providerStatus:'none',role:'user',verified:true,tags:[],cityIds:[]};
const peer={...user,id:'reply-author',name:'小夏'};
const createdAt='2026-12-01T12:00:00Z';
const post={id:'reply-story',userId:user.id,author:user,cityId:'city-paris',title:'河边散步',body:'傍晚一起去河边散步。',images:[],likes:0,createdAt,editedAt:null};
const root={id:'original-comment',author:peer,body:'从哪里出发？',likes:0,liked:false,createdAt,editedAt:null};

try{
 for(const width of [390,1280]){
  const mobile=width<800;
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce'});
  const comments=[root];
  const requests=[];
  let failOnce=true;
  await context.addInitScript(({user,mobile})=>{
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
   sessionStorage.setItem('ourworld.frontend.tab','community');
   localStorage.setItem('ourworld.locale','zh');
   if(mobile){
    const supports=CSS.supports.bind(CSS);
    CSS.supports=(...args)=>args[0]==='-webkit-touch-callout'&&args[1]==='none'||supports(...args);
   }
  },{user,mobile});
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}));
  await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/api/v1/**',route=>{
   const url=new URL(route.request().url());
   const path=url.pathname.replace('/api/v1','');
   let json={items:[],nextCursor:null};
   if(path==='/me')json=user;
   if(path==='/posts')json={items:[post],nextCursor:null};
   if(path===`/posts/${post.id}`)json=post;
   if(path===`/posts/${post.id}/comments`){
    assert.equal(url.searchParams.get('replies'),'1');
    json={items:comments,nextCursor:null,total:comments.length,repliesEnabled:true};
   }
   const parentId=path.match(/\/comments\/([^/]+)\/replies$/)?.[1];
   if(parentId&&route.request().method()==='POST'){
    const payload=route.request().postDataJSON();
    requests.push({parentId,...payload});
    if(failOnce){failOnce=false;return route.fulfill({status:503,json:{code:'SERVICE_UNAVAILABLE'}});}
    json={id:`reply-${comments.length}`,author:user,parentId,body:payload.body,likes:0,liked:false,createdAt,editedAt:null};
    comments.push(json);
   }
   if(path==='/activity/unread')json={comments:0,reactions:0};
   if(path==='/activity'){
    json={items:[{id:'1',kind:'comment',actor:peer,createdAt,unread:false,post:{id:post.id,title:post.title},
     comment:{id:comments[2].id,parentId:comments[1].id,body:comments[2].body}}],nextCursor:null};
   }
   return route.fulfill({json});
  });
  const page=await context.newPage();
  await page.goto(base);
  const reader=page.locator('.story-detail-modal');
  const row=id=>reader.locator(`[data-comment-id="${id}"]`);
  const openStory=()=>page.getByRole('button',{name:post.title,exact:true}).click();
  await openStory();
  await expect(row(root.id)).toBeVisible();
  const commentInput=reader.locator('input[aria-label="写评论"]');
  if(mobile)await reader.getByRole('button',{name:'写评论',exact:true}).click();
  await commentInput.fill('保留这条独立评论草稿');
  const beginReply=id=>row(id).getByRole('button',{name:'回复',exact:true}).click();
  await beginReply(root.id);
  const replyInput=reader.locator('input[aria-label="写回复"]');
  await expect(reader.locator('.story-reply-context')).toContainText('回复 小夏');
  await expect(replyInput).toBeFocused();
  await replyInput.fill('这次先取消');
  await reader.getByRole('button',{name:'取消回复',exact:true}).click();
  await expect(commentInput).toHaveValue('保留这条独立评论草稿');
  await beginReply(root.id);
  await replyInput.fill('从旧桥出发。');
  const send=reader.getByRole('button',{name:'发送',exact:true});
  await send.click();
  await expect(reader.getByRole('alert')).toBeVisible();
  await expect(replyInput).toHaveValue('从旧桥出发。');
  await send.click();
  await expect(row('reply-1')).toContainText('从旧桥出发。');
  assert.deepEqual(requests[0],requests[1]);
  await expect(commentInput).toHaveValue('保留这条独立评论草稿');
  await expect(row('reply-1')).toHaveClass(/story-thread-reply/);
  await beginReply('reply-1');
  await replyInput.fill('也可以从码头出发。');
  await replyInput.press('Enter');
  await expect(row('reply-2')).toContainText('也可以从码头出发。');
  assert.equal(requests[2].parentId,'reply-1');
  assert.notEqual(requests[2].requestId,requests[1].requestId);
  await expect(reader.getByRole('button',{name:'评论',exact:true})).toHaveText('3');
  await expect(reader.locator('[data-comment-id]')).toHaveCount(3);
  if(mobile)await reader.locator('.story-discussion').screenshot({path:resolve(out,'story-comment-thread.png'),animations:'disabled'});
  await page.reload();
  await openStory();
  await expect(row('reply-2')).toHaveClass(/story-thread-reply/);
  await expect(row('reply-2')).toContainText('回复 小林');
  await reader.getByRole('button',{name:'返回',exact:true}).click();
  await page.locator('[data-tab=chat]').click();
  await page.getByRole('button',{name:'互动评论',exact:true}).click();
  await page.getByRole('button',{name:/回复了你的评论/}).click();
  await expect(row('reply-2')).toHaveAttribute('data-activity-target','true');
  console.log(`PASS story reply thread, retry and notification at ${width}px`);
  await context.close();
 }
}finally{await browser.close();}
