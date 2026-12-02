import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const user={id:'story-author',name:'林溪',verified:true,role:'user',avatar:''};
const city={id:'city-shanghai',kind:'city',country:'China',name:{zh:'上海',en:'Shanghai'}};
const country={...city,id:'country-china',kind:'country',name:{zh:'中国',en:'China'}};
const picture=index=>'/api/v1/fixture/photo-'+index;
const file=index=>({name:'photo-'+index+'.png',mimeType:'image/png',buffer:Buffer.from('fixture')});

async function exercise(width,height,mobile){
 const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',reducedMotion:'reduce'});
 try{
  const errors=[],writes=[];
  let holdUpload;
  const note={id:'existing',userId:user.id,author:user,cityId:city.id,title:'沿江散步',body:'从渡口出发。\n傍晚再坐船返回。',images:[],likes:0,liked:false,createdAt:'2026-11-25T04:00:00Z',editedAt:null};
  const posts=[note];
  await context.addInitScript(user=>{
   sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
   localStorage.setItem('ourworld.locale','zh');
  },user);
  await context.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
  await context.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
  await context.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname.slice('/api/v1'.length),method=req.method();
   const payload=()=>req.postDataJSON();
   const post=posts.find(p=>path==='/posts/'+p.id||path.startsWith('/posts/'+p.id+'/'));
   let json={items:[]};
   if(path.startsWith('/fixture/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450"><rect width="600" height="450" fill="teal"/></svg>'});
   if(path==='/me')json=user;
   else if(path==='/places')json={items:url.searchParams.get('kind')==='country'?[country]:[city]};
   else if(path==='/places/'+city.id)json=city;
   else if(path==='/uploads'){
    const match=req.postData()?.match(/filename="photo-(\d+)\.png"/);
    assert.ok(match,'upload includes the selected photo');
    if(match[1]==='98'&&holdUpload)await holdUpload.promise;
    if(match[1]==='99')return route.fulfill({status:400,json:{error:{code:'INVALID_FILE',message:'Invalid file'}}});
    json={id:match[1],url:picture(match[1])};
   }else if(path==='/posts'&&method==='POST'){
    const saved={...note,...payload(),id:'note-'+posts.length};posts.unshift(saved);writes.push(saved);json=saved;
   }else if(path==='/posts')json={items:posts,nextCursor:null};
   else if(post&&path.endsWith('/comments'))json={items:[],nextCursor:null};
   else if(post&&path.endsWith('/like')){
    post.liked=method==='PUT';post.likes=Number(post.liked);json={liked:post.liked,likes:post.likes};
   }else if(post){if(method==='PATCH')Object.assign(post,payload());json=post;}
   return route.fulfill({json});
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);
  await page.locator('[data-tab="community"]').click();
  const composer=page.locator('.story-composer-modal'),detail=page.locator('.story-detail-modal');
  const openEditor=()=>page.getByRole('button',{name:'写手记',exact:true}).click();
  const pickCity=async()=>{
   await composer.getByRole('button',{name:/关于哪个城市/}).click();
   const picker=page.getByRole('dialog',{name:'选择城市',exact:true});
   await picker.getByRole('searchbox').fill('Shanghai');await picker.getByRole('button',{name:/上海/}).click();
   await picker.getByRole('button',{name:'确认选择'}).click();await expect(picker).toBeHidden();
  };
  const publish=async(title,body)=>{
   await composer.getByLabel('标题',{exact:true}).fill(title);
   await composer.getByLabel('正文',{exact:true}).fill(body);await pickCity();
   await composer.getByRole('button',{name:'发布手记'}).click();await expect(composer).toBeHidden();
  };

  await openEditor();
  await page.keyboard.press('Escape');
  await expect(composer).toBeHidden();
  await openEditor();await pickCity();
  await composer.getByLabel('标题',{exact:true}).fill('未完成的手记');
  await page.keyboard.press('Escape');
  const discard=page.getByRole('dialog',{name:'放弃未保存的更改？'});
  await discard.getByRole('button',{name:'继续编辑'}).click();
  await expect(composer.getByLabel('标题',{exact:true})).toHaveValue('未完成的手记');
  await expect(composer.getByRole('button',{name:/关于哪个城市/})).toContainText('上海');
  await composer.getByRole('button',{name:'关闭'}).click();
  await page.keyboard.press('Escape');await expect(discard).toBeHidden();
  await composer.getByRole('button',{name:'关闭'}).click();
  await discard.getByRole('button',{name:'放弃草稿'}).click();await expect(composer).toBeHidden();
  await openEditor();
  await expect(composer.getByLabel('标题',{exact:true})).toHaveValue('');
  holdUpload=Promise.withResolvers();
  const uploadStarted=page.waitForRequest(req=>req.url().endsWith('/uploads'));
  await composer.locator('input[type=file]').setInputFiles(file(98));
  await uploadStarted;
  await composer.getByRole('button',{name:'关闭'}).click();
  await discard.getByRole('button',{name:'放弃草稿'}).click();
  holdUpload.resolve();await expect(composer).toBeHidden();
  await openEditor();await expect(composer.locator('.story-photo-thumb')).toHaveCount(0);
  await composer.locator('input[type=file]').setInputFiles(Array.from({length:10},(_,i)=>file(i)));
  await expect(composer.getByRole('alert')).toContainText('最多添加 9 张');
  await expect(composer.locator('.story-photo-thumb')).toHaveCount(0);
  await composer.locator('input[type=file]').setInputFiles([file(1),file(99),file(2),file(3)]);
  await expect(composer.getByRole('alert')).toContainText('photo-99.png');
  await expect(composer.locator('.story-photo-thumb')).toHaveCount(3);
  await composer.getByRole('button',{name:'将照片 3 设为封面'}).click();
  await composer.getByRole('button',{name:'移除照片 2'}).click();
  await publish('河岸相册','雨后的码头。\n晚霞里的桥。');
  assert.deepEqual(writes[0].images,[picture(3),picture(2)]);
  const tile=page.locator('.story-tile').filter({has:page.getByRole('button',{name:/河岸相册/})});
  await expect(tile.locator('.story-card-cover img')).toHaveAttribute('src',picture(3));
  await expect(tile.locator('.story-album-count')).toHaveText('2');
  await tile.locator('.story-open').click();await expect(detail.locator('.story-photo-count')).toHaveText('1 / 2');
  const bounds=await page.locator('.mobile-app').boundingBox(),reader=await detail.boundingBox();
  assert.ok(reader.x>=bounds.x&&reader.y>=bounds.y&&reader.x+reader.width<=bounds.x+bounds.width+1&&reader.y+reader.height<=bounds.y+bounds.height+1);
  const track=detail.locator('.story-photo-track');
  if(mobile){
   const devtools=await context.newCDPSession(page);
   const box=await track.boundingBox(),y=box.y+box.height/2;
   const swipe=async(type,offset)=>devtools.send('Input.dispatchTouchEvent',{type,touchPoints:offset===null?[]:[{x:box.x+box.width*offset,y}]});
   await swipe('touchStart',0.82);
   for(const offset of [0.7,0.55,0.4,0.25,0.15])await swipe('touchMove',offset);
   await swipe('touchEnd',null);await devtools.detach();
  }else await detail.getByRole('button',{name:'下一张'}).click();
  await expect(detail.locator('.story-photo-count')).toHaveText('2 / 2');
  await track.focus();await page.keyboard.press('ArrowLeft');await expect(detail.locator('.story-photo-count')).toHaveText('1 / 2');
  await detail.getByRole('button',{name:'喜欢'}).click();await expect(detail.getByRole('button',{name:'喜欢'})).toHaveAttribute('aria-pressed','true');
  await detail.getByRole('button',{name:'返回'}).click();await expect(tile.getByRole('button',{name:'喜欢'})).toHaveText('1');
  await tile.locator('.story-open').click();await detail.getByRole('button',{name:'评论'}).click();await expect(detail.getByRole('heading',{name:'评论'})).toBeFocused();
  await detail.getByRole('button',{name:'编辑手记'}).click();
  await composer.getByRole('button',{name:'移除照片 2'}).click();await composer.getByRole('button',{name:'保存修改'}).click();
  await expect(detail.locator('.story-photo-slide')).toHaveCount(1);await expect(detail.locator('.story-photo-count')).toHaveCount(0);
  await detail.getByRole('button',{name:'返回'}).click();

  await openEditor();await publish('步行日记','第一段\n第二段');
  assert.deepEqual(writes.at(-1).images,[]);
  await page.getByRole('button',{name:'步行日记',exact:true}).click();
  await expect(detail.locator('.story-gallery')).toHaveCount(0);
  await expect(detail.locator('.story-body')).toHaveText('第一段\n第二段');
  await detail.getByRole('button',{name:'返回'}).click();
  assert.equal(await page.locator('.story-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
  for(const count of [1,9]){
   await openEditor();
   await composer.locator('input[type=file]').setInputFiles(Array.from({length:count},(_,i)=>file(i+1)));
   await expect(composer.locator('.story-photo-thumb')).toHaveCount(count);
   if(count===9){
    const strip=composer.locator('.story-photo-strip');
    assert.ok(await strip.evaluate(el=>el.scrollWidth>el.clientWidth));
    assert.equal(await strip.locator('.story-photo-thumb').evaluateAll(items=>new Set(items.map(el=>el.offsetTop)).size),1);
    await composer.getByRole('button',{name:'将照片 9 设为封面'}).click();
    await expect.poll(()=>strip.evaluate(el=>el.scrollLeft)).toBeLessThanOrEqual(3);
   }
   const title=count+' 张照片的手记';
   await publish(title,'从清晨走到傍晚。');
   assert.equal(writes.at(-1).images.length,count);
   const card=page.locator('.story-tile').filter({has:page.getByRole('button',{name:title,exact:true})});
   await expect(card.locator('.story-card-cover img')).toHaveAttribute('src',picture(count));
   await card.locator('.story-open').click();
   await expect(detail.locator('.story-photo-slide')).toHaveCount(count);
   await expect(detail.locator('.story-photo-slide img').first()).toHaveAttribute('src',picture(count));
   await detail.getByRole('button',{name:'返回'}).click();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',width+'×'+height,mobile?'touch':'desktop','publish, cover, text, album, likes, comments and editing');
 }finally{await context.close();}
}
try{await exercise(320,680,true);await exercise(390,844,true);await exercise(1280,880,false);}finally{await browser.close();}
