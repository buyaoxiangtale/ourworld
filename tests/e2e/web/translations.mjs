import assert from 'node:assert/strict';
import {chromium,expect,webkit} from '@playwright/test';
const engine=process.env.YOTRIP_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch(engine===chromium?{args:['--no-proxy-server','--disable-gpu']}:{executablePath:process.env.YOTRIP_WEBKIT_BINARY});
try {
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const user={id:'walking-author',name:'Robin',avatar:'',role:'user',verified:true,bio:'I draw bridges.',bioTranslations:{zh:'我喜欢画桥。',en:'I draw bridges.'},cityIds:[],tags:[]};
 const post={id:'fixture-note',userId:user.id,author:user,cityId:'city-beijing',title:'Riverside',body:'A walk by the river.',translations:{zh:{title:'河畔',body:'在河边散步。'}},images:[],likes:0,createdAt:new Date().toISOString(),editedAt:null};
 const commenter={...user,id:'comment-author',name:'Morgan',bio:'I photograph shorebirds.',bioTranslations:{}};
 const comment={id:'first-comment',author:commenter,body:'I liked the view.',createdAt:post.createdAt};
 const reply={...comment,id:'first-reply',parentId:comment.id,body:'That was a wonderful walk.'};
 const extraComments=['你好👋','好看！','風景很美！','Nice! 👋✌️','景色がきれいです。','日本語','Très beau !','1️⃣ 👩‍👩‍👧‍👦 🇨🇳','Beautiful view!','Looks amazing!'].map((body,index)=>
   ({...comment,id:'comment-'+index,body}));
 const languageOptions={
  'zh-TW':{name:'繁体中文',title:'河畔',body:'沿著河畔散步。',comment:'我喜歡這裡的風景。'},
  es:{name:'西班牙语',title:'Junto al río',body:'Un paseo junto al río.',comment:'Me gustó la vista.'},
  fr:{name:'法语',title:'Au bord de la rivière',body:'Une promenade au bord de la rivière.',comment:'J’ai aimé la vue.'},
  de:{name:'德语',title:'Am Flussufer',body:'Ein Spaziergang am Flussufer.',comment:'Mir hat die Aussicht gefallen.'},
 };
 let advertiseLocales=true;
 const extendedRequests=[];
 let external=0, commentRequests=0, replyRequests=0;
 let commentTranslation='我很喜欢这里的风景。';
 const commentResponse=Promise.withResolvers();
 await ctx.addInitScript(()=>{
   sessionStorage.setItem('ourworld.frontend.tab','community');
   if (!localStorage.getItem('ourworld.locale')) localStorage.setItem('ourworld.locale','zh');
 });
 await ctx.route(/^https:\/\/(?:api\.mymemory\.translated\.net|mps\.tencentcloudapi\.com)\//,r=>{
   external++;
   return r.abort();
 });
 await ctx.route('**/api/v1/**',async r=>{
   const path=new URL(r.request().url()).pathname;
   if(path.endsWith('/health'))return r.fulfill({json:{ok:true,...(advertiseLocales&&{translationLocales:['zh','en',...Object.keys(languageOptions)]})}});
   if(path.endsWith('/translation')){
    assert.equal(r.request().method(),'POST');
    const {locale}=r.request().postDataJSON();
    if(Object.hasOwn(languageOptions,locale)){
     const copy=languageOptions[locale];
     extendedRequests.push({locale,path});
     if(path.endsWith(`/posts/${post.id}/translation`))return r.fulfill({json:{source:{title:post.title,body:post.body},title:copy.title,body:copy.body}});
     assert.equal(path,`/api/v1/posts/${post.id}/comments/${comment.id}/translation`);
     return r.fulfill({json:{source:comment.body,body:copy.comment}});
    }
    if(path.endsWith(`/${extraComments[0].id}/translation`)){
     assert.deepEqual(r.request().postDataJSON(),{locale:'en'});
     return r.fulfill({json:{source:extraComments[0].body,body:'Hello 👋'}});
    }
    assert.deepEqual(r.request().postDataJSON(),{locale:'zh'});
    if(path.endsWith(`/${reply.id}/translation`)){
     if(++replyRequests===1)return r.fulfill({status:503,json:{code:'TRANSLATION_SERVICE'}});
     return r.fulfill({json:{source:reply.body,body:'那次散步真棒。'}});
    }
    assert.equal(path,`/api/v1/posts/${post.id}/comments/${comment.id}/translation`);
    commentRequests++;
    await commentResponse.promise;
    return r.fulfill({json:{source:comment.body,body:commentTranslation}});
   }
   const json=path.endsWith('/posts')?{items:[post]}:path.endsWith('/comments')?{items:[comment,...extraComments,reply],repliesEnabled:true}:path.endsWith('/posts/fixture-note')?post:path.includes('/users/')?
     {user:path.endsWith('/'+commenter.id)?commenter:user,layout:{schemaVersion:1,theme:'nocturne',blocks:[{id:'about',type:'intro',span:2,size:'expanded'}]},posts:[],places:[],reviews:[],packages:[]}
     :{items:[]};
   return r.fulfill({json});
 });
 const pg=await ctx.newPage();
 await pg.goto(process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188');await pg.locator('[data-tab=community]').click();await pg.getByRole('button',{name:'Riverside',exact:true}).click();
 const reader=pg.locator('.story-detail-modal');
 const commentRow=body=>reader.locator('.comment').filter({has:pg.getByText(body,{exact:true})});
 const commentTranslate=row=>reader.locator('.comment').nth(row).locator('.comment-translation button');
 for (const [body,visible] of [['你好👋',false],['好看！',false],['風景很美！',false],['Nice! 👋✌️',true],['景色がきれいです。',true],['日本語',true],['Très beau !',true],['1️⃣ 👩‍👩‍👧‍👦 🇨🇳',false]]) {
   const row=commentRow(body);
   await expect(row).toBeVisible();
   await expect(row.locator('.comment-translation button')).toHaveCount(Number(visible));
 }
 await expect(reader.locator('.story-discussion')).not.toContainText('MyMemory');
 const translate=reader.locator('.story-detail-copy .story-translation button');
 await expect(reader.locator('h2')).toHaveText(post.title);
 await translate.click();await expect(reader.locator('h2')).toHaveText('河畔');
 await expect(translate).toHaveAttribute('aria-pressed','true');
 await expect(translate).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 assert.equal(commentRequests+replyRequests,0);
 await commentTranslate(0).tap();
 await expect(commentTranslate(0)).toBeDisabled();
 await expect(commentTranslate(0)).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 commentResponse.resolve();
 await expect(reader.locator('.comment .preserve-lines').first()).toHaveText('我很喜欢这里的风景。');assert.equal(commentRequests,1);
 await commentTranslate(0).click();await expect(commentRow(comment.body)).toBeVisible();
 await commentTranslate(0).click();
 await expect(reader.locator('.comment .preserve-lines').first()).toHaveText('我很喜欢这里的风景。');
 assert.equal(commentRequests,1);
 await commentTranslate(0).click();
 const replyRow=reader.locator(`[data-comment-id="${reply.id}"]`);
 await replyRow.getByRole('button',{name:'翻译成中文',exact:true}).click();
 await expect(replyRow.locator('.preserve-lines')).toHaveText(reply.body);
 await expect(replyRow.getByRole('status')).toHaveText('暂时无法读取译文，请稍后再试。');
 await replyRow.getByRole('button',{name:'重新翻译'}).click();
 await expect(replyRow.locator('.preserve-lines')).toHaveText('那次散步真棒。');
 assert.equal(replyRequests,2);
 const profile=pg.locator('.public-profile-shell');
 const commenterAvatar=commentRow(comment.body).getByRole('button',{name:'查看 Morgan 的主页'});
 await commenterAvatar.scrollIntoViewIfNeeded();
 const readingPosition=()=>reader.locator(':scope > .modal-body').evaluate(el=>el.scrollTop);
 const scroll=await readingPosition();
 await commenterAvatar.tap();
 await expect(profile.locator('.life-puzzle-bio p')).toHaveText(commenter.bio);
 await profile.getByRole('button',{name:'返回'}).tap();
 await expect(profile).toBeHidden();
 await expect(commenterAvatar).toBeVisible();
 assert.equal(await readingPosition(),scroll);
 await reader.locator('.modal-header .story-author').click();
 await expect(profile.locator('.life-puzzle-bio p')).toHaveText(user.bio);
 await expect(profile.getByRole('button',{name:/翻译成中文|查看原文/})).toHaveCount(0);
 await expect(profile.getByText('我喜欢画桥。',{exact:true})).toHaveCount(0);
 await expect(profile.getByText('演示账号',{exact:true})).toHaveCount(0);
 assert.equal(commentRequests,1);
 // A known identical translation should have no control or empty action row on first render.
 post.translations.zh={title:post.title,body:post.body};
 commentTranslation=comment.body;
 await pg.reload();
 await pg.locator('[data-tab=community]').click();
 await pg.getByRole('button',{name:post.title,exact:true}).click();
 await expect(reader.locator('.story-body')).toHaveText(post.body);
 await expect(reader.locator('.story-detail-copy > .story-translation')).toHaveCount(0);
 await commentTranslate(0).click();
 await expect(commentTranslate(0)).toHaveCount(0);
 await expect(commentRow(comment.body)).toBeVisible();
 await reader.locator('.modal-header .story-author').click();
 await expect(profile.locator('.life-puzzle-bio p')).toHaveText(user.bio);
 await expect(profile.locator('.profile-translation-action')).toHaveCount(0);
 await pg.evaluate(()=>localStorage.setItem('ourworld.locale','en'));
 await pg.reload();
 await pg.locator('[data-tab=community]').click();
 await pg.getByRole('button',{name:post.title,exact:true}).click();
 for (const [body,visible] of [[comment.body,false],['你好👋',true],['好看！',true],['Nice! 👋✌️',false],['Beautiful view!',false],['Looks amazing!',false],['Très beau !',true],['1️⃣ 👩‍👩‍👧‍👦 🇨🇳',false]]) {
   const row=commentRow(body);
   await expect(row).toBeVisible();
   await expect(row.locator('.comment-translation button')).toHaveCount(Number(visible));
 }
 await commentRow('你好👋').getByRole('button',{name:'Translate to English',exact:true}).click();
 await expect(commentRow('Hello 👋')).toBeVisible();
 post.title='夏日晴空';
 post.body='旅途中放晴，我对着天空轻轻挥笔...';
 const englishCopy={title:'Summer sky',body:'The sky cleared, and I painted it on my trip.'};
 await pg.evaluate(()=>localStorage.setItem('ourworld.locale','zh'));
 for(const translations of [{},{zh:{title:'夏天的晴空',body:'旅途中天气转晴，我画下了天空。'},en:englishCopy}]){
   post.translations=translations;
   await pg.reload();
   await pg.locator('[data-tab=community]').click();
   await pg.getByRole('button',{name:post.title,exact:true}).click();
   await expect(reader.locator('h2')).toHaveText(post.title);
   await expect(reader.locator('.story-body')).toHaveText(post.body);
   await expect(reader.locator('.story-detail-copy > .story-translation')).toHaveCount(0);
 }
 await pg.evaluate(()=>localStorage.setItem('ourworld.locale','en'));
 post.translations={};
 await pg.reload();
 await pg.locator('[data-tab=community]').click();
 await pg.getByRole('button',{name:post.title,exact:true}).click();
 await reader.locator('.story-detail-copy').getByRole('button',{name:'Translate to English',exact:true}).click();
 await expect(reader.getByRole('status')).toHaveText('Your translation is being prepared. Please try again shortly.');
 await expect(reader.locator('h2')).toHaveText(post.title);
 post.translations={en:englishCopy};
 await reader.locator('.story-detail-copy').getByRole('button',{name:'Retry translation',exact:true}).click();
 await expect(reader.locator('h2')).toHaveText(englishCopy.title);
 await expect(reader.locator('.story-body')).toHaveText(englishCopy.body);
 assert.equal(commentRequests,2);
 await pg.evaluate(()=>localStorage.setItem('ourworld.locale','zh'));
 await pg.reload();
 const openSettings=async()=>{
   await pg.getByRole('button',{name:'我的',exact:true}).click();
   await pg.getByRole('button',{name:'设置',exact:true}).click();
   return pg.getByRole('combobox',{name:'翻译语言',exact:true});
 };
 await (await openSettings()).selectOption('en');
 await pg.getByRole('dialog',{name:'设置',exact:true}).getByRole('button',{name:'关闭'}).click();
 await pg.getByRole('button',{name:'社区',exact:true}).click();
 await pg.getByRole('button',{name:post.title,exact:true}).click();
 await reader.locator('.story-detail-copy').getByRole('button',{name:'翻译成英语',exact:true}).click();
 await expect(reader.locator('.story-body')).toHaveText(englishCopy.body);
 await reader.getByRole('button',{name:'返回',exact:true}).click();
 for(const [locale,copy] of Object.entries(languageOptions)){
   const preference=await openSettings();
   await expect(preference.locator('option')).toHaveText(['跟随界面语言','简体中文','英语','繁体中文','西班牙语','法语','德语']);
   await preference.selectOption(locale);
   await pg.getByRole('dialog',{name:'设置',exact:true}).getByRole('button',{name:'关闭'}).click();
   await pg.getByRole('button',{name:'社区',exact:true}).click();
   await pg.getByRole('button',{name:post.title,exact:true}).click();
   const storyAction=reader.locator('.story-detail-copy .story-translation button');
   await expect(reader.locator('.story-body')).toHaveText(post.body);
   await expect(storyAction).toHaveText(`翻译成${copy.name}`);
   await storyAction.click();
   await expect(reader.locator('.story-body')).toHaveText(copy.body);
   await expect(reader.locator('.story-body')).toHaveAttribute('lang',locale);
   await storyAction.click();
   await expect(reader.locator('.story-body')).toHaveText(post.body);
   await storyAction.click();
   await expect(reader.locator('.story-body')).toHaveText(copy.body);
   await commentRow(comment.body).getByRole('button',{name:`翻译成${copy.name}`}).click();
   await expect(commentRow(copy.comment)).toBeVisible();
   await reader.getByRole('button',{name:'返回',exact:true}).click();
 }
 assert.deepEqual(extendedRequests.map(request=>request.locale),Object.keys(languageOptions).flatMap(locale=>[locale,locale]));
 await pg.reload();
 await expect(await openSettings()).toHaveValue('de');
 await expect(pg.getByRole('group',{name:'界面语言'}).getByRole('button',{name:'简体中文'})).toHaveAttribute('aria-pressed','true');
 advertiseLocales=false;
 await pg.reload();
 const fallback=await openSettings();
 await expect(fallback).toHaveValue('interface');
 await expect(fallback.locator('option')).toHaveText(['跟随界面语言','简体中文','英语']);
 assert.equal(external,0);
 console.log('PASS story, comment and reply translations, saved language preference, legacy fallback and YoTrip API routing');
} finally {await browser.close()}
