import {randomUUID} from 'node:crypto';
import {chromium,expect,request} from '@playwright/test';

// This exercise creates accounts and content against a disposable local stack.
const address=new URL(process.env.ACTIVITY_TEST_WEB_URL||'http://127.0.0.1:5192');
if(!['127.0.0.1','localhost'].includes(address.hostname))throw new Error('Use a disposable local stack');
const http=await request.newContext({baseURL:address.origin});
const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const suffix=randomUUID();
const cities=await http.get('/api/v1/places?kind=city&limit=1');
expect(cities.ok()).toBe(true);
const city=(await cities.json()).items[0];
const register=async(name,index)=>{
 const response=await http.post('/api/v1/auth/register',{data:{name,email:`activity-${index}-${suffix}@example.test`,password:randomUUID()}});
 expect(response.status()).toBe(200);
 return response.json();
};
const authed=(session,path,method='GET',data)=>http.fetch(`/api/v1${path}`,{method,data,headers:{Authorization:`Bearer ${session.accessToken}`}});
const setup=async(session,path)=>{
 const context=await browser.newContext({baseURL:address.origin,viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});
 await context.addInitScript(value=>{
  sessionStorage.setItem('ourworld.session',JSON.stringify(value));
  localStorage.setItem('ourworld.locale','zh');
 },session);
 await context.route('**/globe/**',route=>route.fulfill({body:'<!doctype html>',contentType:'text/html'}));
 const page=await context.newPage();
 await page.goto(path);
 return page;
};
const openInbox=async page=>{
 await page.getByRole('button',{name:'聊天',exact:true}).tap();
 await expect(page.getByRole('heading',{name:'消息',exact:true})).toBeVisible();
};
const category=(page,label)=>page.locator('.message-categories').getByRole('button',{name:new RegExp('^'+label)});

try{
 const personName=`许晴川${suffix.slice(0,4)}`;
 const [author,visitor,mentioned]=await Promise.all([register('周予航',1),register('顾行舟',2),register(personName,3)]);
 const title='沿着河岸散步';
 const created=await authed(author,'/posts','POST',{cityId:city.id,title,body:'在桥边看日落。'});
 expect(created.status()).toBe(200);
 const post=await created.json();
 const receiver=await setup(author,'/');
 const other=await setup(mentioned,'/');
 await openInbox(receiver);
 await openInbox(other);
 const actor=await setup(visitor,`/?story=${post.id}`);
 const story=actor.locator('.story-detail-modal');
 await expect(story.getByRole('heading',{name:title,exact:true})).toBeVisible();
 await story.getByRole('button',{name:'喜欢',exact:true}).tap();
 const saveButton=story.getByRole('button',{name:'收藏手记',exact:true});
 const unsaveButton=story.getByRole('button',{name:'取消收藏',exact:true});
 await expect(saveButton).toHaveText('0');
 await expect(saveButton.locator('svg.lucide-star')).toHaveAttribute('fill','none');
 await saveButton.tap();
 await expect(unsaveButton).toHaveText('1');
 await expect(unsaveButton.locator('svg.lucide-star')).toHaveAttribute('fill','currentColor');
 await expect(category(receiver,'赞和收藏')).toHaveAccessibleName('赞和收藏，2 条未读');
 await expect(receiver.locator('[data-tab=chat] .nav-planet i')).toBeVisible();
 // Retrying a completed action preserves a single notification for that relation.
 const savePath=`/posts/${post.id}/save`;
 expect(await (await authed(visitor,savePath,'PUT')).json()).toEqual({saved:true,saves:1});
 await expect(category(receiver,'赞和收藏')).toHaveAccessibleName('赞和收藏，2 条未读');
 await category(receiver,'赞和收藏').tap();
 await expect(receiver.locator('.message-activity')).toContainText('赞了你的手记');
 await expect(receiver.locator('.message-activity')).toContainText('收藏了你的手记');
 await expect(receiver.getByRole('searchbox',{name:'搜索联系人或群聊'})).toHaveCount(0);
 await expect(category(receiver,'赞和收藏')).toHaveAccessibleName('赞和收藏');
 await receiver.locator('.message-activity-action').filter({hasText:'收藏了你的手记'}).tap();
 const receivedStory=receiver.locator('.story-detail-modal');
 await expect(receivedStory.getByRole('heading',{name:title,exact:true})).toBeVisible();
 await expect(receivedStory.getByRole('button',{name:'收藏手记',exact:true})).toHaveText('1');
 await receivedStory.getByRole('button',{name:'返回',exact:true}).tap();

 expect(await (await authed(mentioned,savePath,'PUT')).json()).toEqual({saved:true,saves:2});
 await unsaveButton.tap();
 await expect(saveButton).toHaveText('1');
 await saveButton.tap();
 await expect(unsaveButton).toHaveText('2');
 expect(await (await authed(mentioned,savePath,'DELETE')).json()).toEqual({saved:false,saves:1});
 expect(await (await authed(mentioned,savePath,'DELETE')).json()).toEqual({saved:false,saves:1});

 const reply=story.getByRole('textbox',{name:'写评论',exact:true});
 await reply.fill('下次还来。');
 await story.getByRole('button',{name:'发送',exact:true}).tap();
 await expect(category(receiver,'评论和 @')).toHaveAccessibleName('评论和 @，1 条未读');
 const mentionText=`下次一起去 @${personName}`;
 await reply.fill(mentionText.slice(0,-1));
 await story.getByRole('button',{name:personName,exact:true}).tap();
 await expect(reply).toHaveValue(mentionText+' ');
 await story.getByRole('button',{name:'发送',exact:true}).tap();
 await expect(category(other,'评论和 @')).toHaveAccessibleName('评论和 @，1 条未读');
 await category(other,'评论和 @').tap();
 await expect(other.locator('.message-activity')).toContainText('在评论中提到了你');
 await expect(other.locator('.message-activity')).toContainText(mentionText);
 await other.locator('.message-activity-action').tap();
 await expect(other.locator('[data-activity-target]')).toContainText(mentionText);

 await story.locator('.modal-header .story-author').tap();
 const profile=actor.getByRole('dialog',{name:'个人主页',exact:true});
 await profile.getByRole('button',{name:'关注',exact:true}).tap();
 await expect(profile.getByRole('button',{name:'已关注',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(category(receiver,'新增关注')).toHaveAccessibleName('新增关注，1 条未读');
 await category(receiver,'新增关注').tap();
 await expect(receiver.locator('.message-activity')).toContainText('关注了你');
 await expect(category(receiver,'新增关注')).toHaveAccessibleName('新增关注');
 await profile.getByRole('button',{name:'已关注',exact:true}).tap();
 await expect(receiver.locator('.message-activity')).toContainText('还没有收到关注');
 await receiver.getByRole('button',{name:'返回会话',exact:true}).tap();
 await expect(receiver.getByRole('button',{name:'搜索会话',exact:true})).toBeVisible();

 await category(receiver,'赞和收藏').tap();
 await expect(receiver.locator('.message-activity-row')).toHaveCount(2);
 const blockPath=`/blocks/${visitor.user.id}`;
 expect((await authed(author,blockPath,'PUT')).status()).toBe(200);
 await expect(receiver.locator('.message-activity')).toContainText('还没有收到赞或收藏');
 expect((await authed(author,blockPath,'DELETE')).status()).toBe(200);
 await expect(receiver.locator('.message-activity-row')).toHaveCount(2);

 const privateFeed=await authed(mentioned,'/activity?category=reactions');
 expect((await privateFeed.json()).items).toEqual([]);
 const counts=await authed(author,'/activity/unread');
 expect((await counts.json()).comments).toBe(2);
 await category(receiver,'评论和 @').tap();
 await expect(category(receiver,'评论和 @')).toHaveAccessibleName('评论和 @');
 if(process.env.ACTIVITY_TEST_SCREENSHOT)await receiver.screenshot({path:process.env.ACTIVITY_TEST_SCREENSHOT});
 console.log('Activity inbox: live reactions, favorites, comments, mentions, follows, read states and privacy passed.');
}finally{await browser.close();await http.dispose();}
