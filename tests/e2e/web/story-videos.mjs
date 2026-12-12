import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const clip=await readFile(new URL('../../../apps/api/test/fixtures/story-video.mp4',import.meta.url));
const browser=await chromium.launch({args:['--no-proxy-server','--disable-gpu']});
const user={id:'video-author',name:'手记作者',verified:true,role:'user',avatar:''};
const city={id:'city-paris',kind:'city',country:'France',name:{zh:'巴黎',en:'Paris'}};
const video={id:'00000000-0000-4000-8000-000000000001',url:'/api/v1/media/video-fixture'};
const photo='/api/v1/media/photo-fixture';
try{
 const page=await browser.newPage({viewport:{width:320,height:680},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 await page.addInitScript(user=>{
  window.coverSeeks=0;
  document.addEventListener('seeking',event=>{
   if(event.target.classList?.contains('story-cover-decoder'))window.coverSeeks++;
  },true);
  sessionStorage.setItem('ourworld.session',JSON.stringify({user,accessToken:'fixture',refreshToken:'fixture'}));
  sessionStorage.setItem('ourworld.frontend.tab','community');
  localStorage.setItem('ourworld.locale','zh');
 },user);
 await page.routeWebSocket('**/api/v1/ws**',socket=>socket.close());
 await page.route('**/globe/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 let post,submission;
 const changes=[];
 await page.route('**/api/v1/**',route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname.slice('/api/v1'.length);
  const method=request.method();
  let json={items:[]};
  if(path==='/me')json=user;
  if(path==='/health')json={ok:true,storyReview:true,storyVideoMaxBytes:10*1024*1024};
  if(path==='/places')json={items:url.searchParams.get('kind')==='city'?[city]:[]};
  if(path==='/places/'+city.id)json=city;
  if(path==='/uploads')json=request.postData().includes('story-video')?video:{id:'photo',url:photo};
  if(path==='/media/video-fixture'){
   const range=request.headers().range?.match(/^bytes=(\d+)-(\d*)$/);
   const start=Number(range?.[1]||0),end=range?.[2]?Math.min(clip.length-1,Number(range[2])):clip.length-1;
   return route.fulfill({status:range?206:200,contentType:'video/mp4',body:clip.subarray(start,end+1),
    headers:{'accept-ranges':'bytes',...(range&&{'content-range':`bytes ${start}-${end}/${clip.length}`})}});
  }
  if(path==='/media/photo-fixture')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"/>'});
  if(path==='/posts'&&method==='POST'){
   const {videoFileId,requestId,...data}=request.postDataJSON();
   changes.push({videoFileId,images:data.images});
   submission={...data,id:'video-story',video,userId:user.id,author:user,likes:0,createdAt:'2026-12-12T00:00:00Z',editedAt:null};
   json={id:submission.id,reviewId:'video-case',reviewStatus:'pending'};
  }else if(path==='/posts')json={items:post?[post]:[],nextCursor:null};
  if(path==='/posts/video-story'){
   if(method==='PATCH'){
    const {videoFileId,...data}=request.postDataJSON();
    changes.push({videoFileId,images:data.images});
    submission={...post,...data,video:videoFileId?video:undefined};
    return route.fulfill({json:{id:post.id,reviewId:'edit-case',reviewStatus:'pending'}});
   }
   json=post;
  }
  return route.fulfill({json});
 });
 await page.goto(base);
 await page.getByRole('button',{name:'写手记',exact:true}).click();
 const editor=page.locator('.story-composer-modal');
 const addVideo=editor.getByRole('button',{name:/添加视频/});
 const photos=editor.locator('input[type=file][multiple]');
 const videoInput=editor.locator('input[type=file][accept^="video/mp4"]');
 await expect(addVideo).toBeVisible();
 await expect(addVideo).toBeInViewport();
 await page.evaluate(()=>document.fonts.ready);
 for(const width of [402,320]){
  await page.setViewportSize({width,height:680});
  const tiles=await editor.locator('.story-media-choice').evaluateAll(buttons=>buttons.map(button=>{
   const {top,width,height}=button.getBoundingClientRect();
   const hint=button.querySelector('small');
   return {top,width,height,fits:button.scrollWidth<=button.clientWidth && hint.offsetHeight<2*parseFloat(getComputedStyle(hint).lineHeight)};
  }));
  assert.equal(tiles.length,2);
  assert.equal(tiles[0].top,tiles[1].top);
  assert(Math.abs(tiles[0].width-tiles[1].width)<1);
  assert(tiles.every(tile=>tile.height>=44&&tile.fits),'Media choices fit side by side with one-line hints');
 }
 const photoFile={name:'trip.png',mimeType:'image/png',buffer:Buffer.from('fixture')};
 await photos.setInputFiles(photoFile);
 await expect(addVideo).toHaveCount(0);
 await expect(videoInput).toBeDisabled();
 await editor.getByRole('button',{name:'移除照片 1'}).click();
 await videoInput.setInputFiles({name:'clip.mov',mimeType:'video/quicktime',buffer:clip});
 await expect(editor.getByRole('alert')).toContainText('请选择 MP4 视频');
 await videoInput.setInputFiles({name:'clip.mp4',mimeType:'video/mp4',buffer:clip});
 await expect(editor.getByText('已添加视频')).toBeVisible();
 await expect(photos).toBeDisabled();
 await expect(editor.locator('.story-editor-video small')).toHaveText(/^MP4 · \d+:\d{2}$/);
 const cover=editor.locator('.story-editor-video img.cover');
 await expect.poll(()=>cover.evaluate(image=>image.naturalWidth)).toBe(264);
 const preview=await cover.getAttribute('src');
 assert.match(preview,/^data:image\/jpeg;/);
 const pixel=await cover.evaluate(image=>{
  const context=document.createElement('canvas').getContext('2d');
  context.drawImage(image,0,0,1,1);
  return Array.from(context.getImageData(0,0,1,1).data);
 });
 assert(pixel[1]>80&&pixel[2]>80,'the cover contains the teal frame of the fixture');
 await expect(page.locator('.story-cover-decoder')).toHaveCount(0);
 await editor.getByLabel('标题',{exact:true}).fill('火车窗外');
 await editor.getByLabel('正文',{exact:true}).fill('一段旅途视频。');
 await page.locator('[data-tab="earth"]').click();
 await page.frameLocator('.globe-frame').locator('body').evaluate(()=>parent.postMessage({
  bridgeVersion:1,event:'countryLocked',data:{place:{kind:'country',id:'country-france',name:{zh:'法国',en:'France'}}}
 },location.origin));
 await page.locator('[data-tab="community"]').click();
 await expect(editor.getByLabel('标题',{exact:true})).toHaveValue('火车窗外');
 await expect(editor.getByLabel('正文',{exact:true})).toHaveValue('一段旅途视频。');
 await expect(cover).toHaveAttribute('src',preview);
 await expect(page.locator('.community-place-trigger')).toHaveText('法国');
 await editor.getByRole('button',{name:/选择城市/}).click();
 const cityPicker=page.getByRole('dialog',{name:'选择城市',exact:true});
 await expect(cityPicker.getByRole('searchbox',{name:'搜索城市',exact:true})).toHaveAttribute('placeholder','搜索城市');
 await cityPicker.getByRole('button',{name:/巴黎/}).click();
 await cityPicker.getByRole('button',{name:'确认选择'}).click();
 await expect(editor.getByText('整篇手记审核通过后才会发布。')).toBeVisible();
 await editor.getByRole('button',{name:'提交审核'}).click();
 const story=page.getByRole('button',{name:'火车窗外',exact:true});
 await expect(page.getByText('手记已提交审核，通过后自动发布。')).toBeVisible();
 await expect(story).toHaveCount(0);
 post=submission;
 await page.reload();
 await expect(story).toHaveAccessibleDescription('含视频');
 await expect(story.locator('.story-video-thumbnail img')).toHaveAttribute('src',preview);
 await story.click();
 const reader=page.locator('.story-detail-modal');
 const player=reader.locator('video');
 await expect(player).toHaveAttribute('controls','');
 await expect.poll(()=>player.evaluate(el=>el.videoWidth)).toBe(160);
 assert.equal(await player.evaluate(el=>el.paused),true);
 await player.evaluate(el=>{el.muted=true;return el.play();});
 await expect.poll(()=>player.evaluate(el=>el.currentTime)).toBeGreaterThan(0);
 await reader.getByRole('button',{name:'编辑手记',exact:true}).click();
 await expect(cover).toHaveAttribute('src',preview);
 assert.equal(await page.evaluate(()=>window.coverSeeks),0,'covers use the first frame without seeking');
 await editor.getByRole('button',{name:'移除视频',exact:true}).click();
 await expect(cover).toHaveCount(0);
 await photos.setInputFiles(photoFile);
 await expect(editor.getByText('修改通过审核后才会替换原手记。')).toBeVisible();
 await editor.getByRole('button',{name:'提交审核',exact:true}).click();
 await expect(editor).toHaveCount(0);
 await expect(player).toHaveCount(1);
 post=submission;
 await page.reload();
 await story.click();
 await expect(player).toHaveCount(0);
 await expect(reader.locator('.story-photo-slide img')).toHaveAttribute('src',photo);
 assert.deepEqual(changes,[{videoFileId:video.id,images:[]},{videoFileId:null,images:[photo]}]);
 console.log('PASS story video publishing, playback, exclusive media and edit replacement');
}finally{await browser.close();}
