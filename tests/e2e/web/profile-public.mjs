import {chromium,devices,expect,webkit} from '@playwright/test';

const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const useWebKit=process.env.YOTRIP_BROWSER==='webkit';
const browser=await (useWebKit?webkit.launch({executablePath:process.env.YOTRIP_WEBKIT_BINARY}):chromium.launch({args:['--no-proxy-server','--disable-gpu']}));
const city={id:'city-paris',name:{en:'Paris',zh:'巴黎'}};
const image='/api/v1/fixture/landmark.svg';
const puzzleImages=[image,'/api/v1/fixture/portrait.svg','/api/v1/fixture/landscape.svg'];
const distantImages=Array.from({length:4},(_,index)=>`/api/v1/fixture/puzzle-${index}.svg`);
const portraitImage='/api/v1/fixture/avatar.svg';
const backgroundImage='/api/v1/fixture/background.svg';
const photoPreviews=Object.fromEntries([...puzzleImages,...distantImages,portraitImage,backgroundImage].map(url=>[url,url+'?preview=cover']));
const user={id:'older-profile',name:'旧账号',avatar:'',role:'user',bio:'我喜欢在河边散步。',cityIds:[city.id],tags:['城市漫步 City walks']};
const demo={...user,id:'city-local-0123456789abcdef0123456789abcdef-1',name:'演示当地人',avatar:portraitImage,
 bioBackground:{fileId:'background',image:backgroundImage,opacity:70},
 bio:'我的城市是巴黎。我喜欢在河边散步。',signature:'从街角认识巴黎',providerStatus:'none',
 accountType:'individual',priceRange:{min:80,max:120,currency:'CNY',unit:'day'},
 gender:'female',age:28,experienceYears:5,languages:['English'],quote:'含交通',rating:4.5};
const empty={...user,id:'empty-profile',name:'无手记账号',tags:[],signature:'  '};
const story=(id,author,title)=>({id,userId:author.id,author,title,cityId:city.id,images:[image],body:'沿河散步。',likes:0,createdAt:'2026-11-30T12:00:00Z'});
const legacyStory={...story('legacy-story',user,'沿河散步'),editedAt:null};
const olderStory={...story('older-story',user,'雨后的旧桥'),createdAt:'2026-11-19T12:00:00Z',editedAt:null};
const demoStory=story('demo-story',demo,'城市街角');
const entryStories=[legacyStory,demoStory,story('entry-story',empty,'测试入口')];
let demoLayout={schemaVersion:1,theme:'nocturne',blocks:[
 {id:'intro',type:'intro',span:2,size:'expanded'},
 {id:'prompts',type:'prompts',span:2,size:'compact',prompts:[{question:'如果只留半天？ / A half-day idea?',answer:'走一段河岸。 Walk along the river.'}]},
 {id:'experiences',type:'experiences',span:2,size:'expanded',title:'旧旅行经历',content:'旧版经历展示。'},
 {id:'skills',type:'skills',span:1,size:'compact'},
 {id:'photo-caption-first',type:'gallery',span:1,size:'compact',title:'雨后的河岸',content:'桥下还有积水。',refs:[image]},
]};

try{
 const context=await browser.newContext({...devices['iPhone 13'],locale:'zh-CN',reducedMotion:'reduce'});
 await context.addInitScript(()=>localStorage.setItem('ourworld.locale','zh'));
 let delayLatestStory=false,finishDetails,finishComments;
 const photoRequests=new Set();
 const detailsReady=new Promise(resolve=>{finishDetails=resolve;});
 const commentsReady=new Promise(resolve=>{finishComments=resolve;});
 await context.route('**/api/v1/**',async route=>{
  const url=new URL(route.request().url());
  const path=url.pathname.replace('/api/v1','');
  const photo=puzzleImages.indexOf(url.pathname);
  if(photo>=0||Object.hasOwn(photoPreviews,url.pathname)){
   photoRequests.add(url.pathname+url.search);
   if(url.pathname===backgroundImage&&url.search)return route.fulfill({status:404});
   return route.fulfill({contentType:'image/svg+xml',body:photo===1
   ?'<svg xmlns="http://www.w3.org/2000/svg" width="60" height="120"><rect width="60" height="120" fill="navy"/></svg>'
   :'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="teal"/></svg>'});
  }
  const author=[user,demo,empty].find(person=>path==='/users/'+person.id);
  if(author)return route.fulfill({json:{user:author,layout:author===demo?demoLayout:null,
   photoPreviews:author===demo?photoPreviews:undefined,
   posts:author===empty?[]:entryStories.filter(post=>post.userId===author.id),places:[city],packages:[],
   reviews:author===demo?[{id:'review',rating:5,body:'很棒的旅程。',author:{name:'另一位旅人'}}]:[]}});
  if(delayLatestStory&&path==='/posts/'+legacyStory.id){
   await detailsReady;
   return route.fulfill({json:{...legacyStory,body:'更新后的沿河散步手记。'}});
  }
  if(delayLatestStory&&path==='/posts/'+legacyStory.id+'/comments'){
   await commentsReady;
   return route.fulfill({json:{items:[{id:'comment-1',body:'我也喜欢这段河岸。',createdAt:legacyStory.createdAt,author:demo}],total:1}});
  }
  if(path==='/posts'&&url.searchParams.get('userId')===user.id){
   const next=url.searchParams.has('cursor');
   return route.fulfill({json:next?{items:[olderStory],nextCursor:null}:{items:[legacyStory],nextCursor:legacyStory.id}});
  }
  const post=[...entryStories,olderStory].find(item=>path==='/posts/'+item.id);
  return route.fulfill({json:post||{items:path==='/posts'?entryStories:[]}});
 });
 const page=await context.newPage();
 const reader=page.locator('.story-detail-modal');
 const profile=page.locator('.public-profile-shell:not(.profile-stories,.puzzle-photo-viewer)');
 const puzzlePhoto=index=>profile.getByRole('button',{name:`查看第 ${index} 张拼图原图`,exact:true});
 async function openProfile(post){
  await page.goto(base+'/?story='+post.id);
  await expect(reader.getByRole('heading',{name:post.title,exact:true})).toBeVisible();
  await reader.locator('.modal-header .story-author').click();
  await expect(profile.getByRole('heading',{name:post.author.name,exact:true})).toBeVisible();
  await expect(profile.locator('.owner-toolbar,.profile-hobby-card-edit,.photo-wall-manage,.life-puzzle-file')).toHaveCount(0);
 }
 await openProfile(legacyStory);
 await expect(profile.locator('[data-profile-chip="age"]')).toHaveCount(0);
 await expect(profile.locator('.profile-signature')).toHaveCount(0);
 await expect(profile.locator('.profile-identity-copy h2 + .identity-badges')).toHaveText('旅行者');
 await expect(profile.locator('.life-puzzle-bio p')).toHaveText(user.bio);
 await expect(profile.locator('.profile-journey-stats dd')).toHaveText(['1','1']);
 await expect(profile.getByRole('heading',{name:'兴趣爱好'})).toBeVisible();
 await expect(profile.locator('.profile-hobby-card-tags')).toContainText('城市漫步');
 await expect(profile.getByText('这个小世界，正在搭建')).toHaveCount(0);
 await expect(profile.getByRole('heading',{name:'旅行足迹'})).toHaveCount(0);
 const latest=profile.getByRole('link',{name:/沿河散步/});
 await expect(latest).toHaveAttribute('href','/?story='+legacyStory.id);
 await latest.scrollIntoViewIfNeeded();
 const scroller=profile.locator('.public-profile-scroll');
 const scrollPosition=await scroller.evaluate(element=>element.scrollTop);
 let documentNavigations=0;
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())documentNavigations++;});
 delayLatestStory=true;
 await latest.tap();
 const latestReader=page.locator('.profile-story-window .story-detail-modal');
 await expect(latestReader.getByRole('heading',{name:legacyStory.title,exact:true})).toBeVisible();
 await expect(latestReader.getByText('沿河散步。',{exact:true})).toBeVisible();
 await expect(latestReader.locator('.story-photo img').first()).toBeVisible();
 await expect(page.getByRole('dialog',{name:'个人主页'})).toHaveCount(0);
 await expect(latestReader.getByRole('status',{name:'加载中'})).toBeVisible();
 finishDetails();
 finishComments();
 await expect(latestReader.getByText('更新后的沿河散步手记。')).toBeVisible();
 await expect(latestReader.getByText('我也喜欢这段河岸。')).toBeVisible();
 await latestReader.getByRole('button',{name:'喜欢',exact:true}).tap();
 const auth=page.getByRole('dialog',{name:'欢迎来到 YoTrip'});
 await expect(auth).toBeVisible();
 await auth.getByRole('button',{name:'关闭',exact:true}).tap();
 await latestReader.getByRole('button',{name:'返回',exact:true}).tap();
 await expect(latestReader).toHaveCount(0);
 await expect(latest).toBeFocused();
 if(await scroller.evaluate(element=>element.scrollTop)!==scrollPosition)throw Error('Returning from the story moved the profile');
 if(documentNavigations!==0)throw Error('Opening the latest story navigated away from the app');
 delayLatestStory=false;
 await latest.tap();
 await expect(latestReader.getByRole('heading',{name:legacyStory.title,exact:true})).toBeVisible();
 await latestReader.locator('.modal-header .story-author').tap();
 await expect(latest).toBeFocused();

 const browse=profile.getByRole('button',{name:'查看全部手记',exact:true});
 await browse.scrollIntoViewIfNeeded();
 const beforeJournal=await scroller.evaluate(element=>element.scrollTop);
 await browse.tap();
 const journal=page.getByRole('dialog',{name:'旧账号的手记',exact:true});
 await expect(journal.getByRole('heading',{name:'旧账号的手记',exact:true})).toBeVisible();
 await expect(page.getByRole('dialog',{name:'个人主页',exact:true})).toHaveCount(0);
 await expect(journal.getByRole('button',{name:legacyStory.title,exact:true})).toBeVisible();
 await expect(journal.getByRole('button',{name:demoStory.title,exact:true})).toHaveCount(0);
 await expect(journal.getByRole('button',{name:'写手记',exact:true})).toHaveCount(0);
 await journal.getByRole('button',{name:'加载更多'}).tap();
 const olderCard=journal.getByRole('button',{name:olderStory.title,exact:true});
 await olderCard.tap();
 const olderReader=journal.locator('.profile-story-window .story-detail-modal');
 await expect(olderReader.getByRole('heading',{name:olderStory.title,exact:true})).toBeVisible();
 await olderReader.getByRole('button',{name:'返回',exact:true}).tap();
 await expect(olderCard).toBeFocused();
 await journal.getByRole('button',{name:'返回',exact:true}).tap();
 await expect(browse).toBeFocused();
 if(await scroller.evaluate(element=>element.scrollTop)!==beforeJournal)throw Error('Returning from all stories moved the profile');
 if(documentNavigations!==0)throw Error('Browsing all stories navigated away from the app');

 await openProfile(demoStory);
 await expect(profile.locator('[data-profile-chip]').first()).toHaveAttribute('data-profile-chip','cities');
 await expect(profile.locator('[data-profile-chip="gender"] + [data-profile-chip="age"]')).toHaveText('28 岁');
 await expect(profile.locator('[data-profile-chip="years"]')).toHaveCount(0);
 await expect(profile.locator('.profile-signature + .identity-badges')).toHaveText('演示账号');
 await expect(profile.locator('.profile-signature')).toHaveText(demo.signature);
 await expect(profile.locator('.profile-journey-stats dd')).toHaveText(['1','1']);
 await expect(profile.getByRole('heading',{name:'旅行足迹'})).toBeVisible();
 await expect(profile.locator('.profile-portrait img')).toHaveAttribute('src',photoPreviews[portraitImage]);
 await expect(profile.locator('.profile-portrait img')).toHaveAttribute('fetchpriority','high');
 await expect(profile.locator('.life-puzzle-bio img')).toHaveAttribute('src',backgroundImage);
 await expect(profile.locator('.photo-wall-image img')).toHaveAttribute('src',photoPreviews[image]);
 await expect(profile.locator('.photo-wall-image')).toHaveCount(1);
 await profile.locator('.profile-portrait').tap();
 await profile.locator('.photo-wall').getByRole('img',{name:'照片 1',exact:true}).tap();
 await expect(page.getByRole('dialog',{name:'我的照片',exact:true})).toHaveCount(0);
 await expect(profile.getByRole('heading',{name:'旅行足迹'})).toBeVisible();
 await expect(profile.locator('.life-puzzle-viewport svg image')).toHaveCount(1);
 const viewer=page.getByRole('dialog',{name:'拼图原图',exact:true});
 await puzzlePhoto(1).tap();
 await expect(viewer.getByRole('img',{name:'拼图照片 1',exact:true})).toHaveAttribute('src',image);
 await expect(viewer.getByRole('button',{name:'下一张',exact:true})).toHaveCount(0);
 await expect(viewer.locator('.puzzle-photo-notes')).toHaveCount(0);
 await expect(viewer.getByText('桥下还有积水。',{exact:true})).toHaveCount(0);
 await viewer.getByRole('button',{name:'关闭',exact:true}).tap();
 await expect(puzzlePhoto(1)).toBeFocused();
 await expect(profile.getByText('照片说明',{exact:true})).toHaveCount(0);
 await expect(profile.locator('.profile-block-grid')).toHaveCount(0);
 await expect(profile.getByText(/如果只留半天|旧版经历展示/)).toHaveCount(0);

 const portraitCaption='沿河走到老桥，看到水中的倒影。';
 demoLayout={...demoLayout,blocks:[...demoLayout.blocks,{id:'life-puzzle',type:'gallery',span:2,size:'expanded',refs:puzzleImages,
  content:JSON.stringify([{id:'current-piece',caption:'新拼图的照片配文。'},
   {id:'portrait',title:'这张照片背后的故事',caption:portraitCaption,zoom:3,panY:80,showOnCard:true}])}]};
 photoRequests.clear();
 await openProfile(demoStory);
 await expect(profile.locator('.life-puzzle-viewport svg image').first()).toHaveAttribute('href',photoPreviews[image]);
 await expect(profile.locator('.life-puzzle-card-badge')).toHaveCount(1);
 await expect(puzzlePhoto(2)).toHaveAttribute('aria-description','卡片展示图');
 await expect(profile.getByText('照片说明',{exact:true})).toHaveCount(0);
 await expect(profile.getByText('新拼图的照片配文。')).toHaveCount(0);
 await expect(profile.getByText('桥下还有积水。')).toHaveCount(0);
 await puzzlePhoto(2).scrollIntoViewIfNeeded();
 await expect.poll(()=>photoRequests.has(photoPreviews[puzzleImages[1]])).toBe(true);
 if(photoRequests.has(puzzleImages[1]))throw Error('A puzzle original downloaded before opening the photo viewer');
 const getPuzzleScroll=()=>scroller.evaluate(element=>element.scrollTop);
 const puzzleScroll=await getPuzzleScroll();
 await puzzlePhoto(2).tap();
 await expect(profile).toHaveAttribute('inert','');
 await expect(viewer.getByRole('status')).toHaveText('2 / 3');
 const portrait=viewer.getByRole('img',{name:'拼图照片 2',exact:true});
 await expect(portrait).toHaveAttribute('src',puzzleImages[1]);
 await expect(portrait).toHaveCSS('object-fit','contain');
 await expect(portrait).toHaveCSS('transform','none');
 await expect(viewer.locator('.puzzle-photo-notes')).toHaveCount(0);
 await expect(viewer.getByText('这张照片背后的故事',{exact:true})).toHaveCount(0);
 await expect(viewer.getByText(portraitCaption,{exact:true})).toHaveCount(0);
 const track=viewer.locator('.puzzle-photo-track');
 await expect.poll(()=>track.evaluate(element=>Math.round(element.scrollLeft/element.clientWidth))).toBe(1);
 if(!useWebKit){
  const box=await track.boundingBox(),cdp=await context.newCDPSession(page);
  const swipe=(type,step)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:step===undefined?[]:
   [{x:box.x+box.width*(.87-step*.066),y:box.y+box.height/2}]});
  await swipe('touchStart',0);
  for(let step=1;step<=10;step++)await swipe('touchMove',step);
  await swipe('touchEnd');
  await cdp.detach();
 }else await viewer.getByRole('button',{name:'下一张',exact:true}).tap();
 await expect(viewer.getByRole('status')).toHaveText('3 / 3');
 await expect(viewer.getByRole('img',{name:'拼图照片 3',exact:true})).toHaveAttribute('src',puzzleImages[2]);
 await expect(viewer.getByRole('button',{name:'下一张',exact:true})).toBeDisabled();
 await viewer.getByRole('button',{name:'上一张',exact:true}).tap();
 await expect(viewer.getByRole('status')).toHaveText('2 / 3');
 await page.keyboard.press('ArrowLeft');
 await expect(viewer.getByRole('status')).toHaveText('1 / 3');
 await expect(viewer.getByText('新拼图的照片配文。',{exact:true})).toHaveCount(0);
 await expect.poll(()=>track.evaluate(element=>element.scrollLeft)).toBe(0);
 await page.keyboard.press('Escape');
 await expect(viewer).toHaveCount(0);
 await expect(puzzlePhoto(2)).toBeFocused();
 await expect(puzzlePhoto(2)).toHaveCSS('outline-style','none');
 await expect.poll(getPuzzleScroll).toBe(puzzleScroll);

 const puzzleBlock=demoLayout.blocks.at(-1);
 puzzleBlock.refs=[...puzzleImages,...distantImages];
 photoRequests.clear();
 await openProfile(demoStory);
 await expect(profile.locator('.life-puzzle-viewport svg image').first()).toHaveAttribute('href',photoPreviews[image]);
 const last=distantImages.at(-1);
 if(photoRequests.has(photoPreviews[last])||photoRequests.has(last))throw Error('An offscreen puzzle photo downloaded on entry');
 await puzzlePhoto(puzzleBlock.refs.length).scrollIntoViewIfNeeded();
 await expect.poll(()=>photoRequests.has(photoPreviews[last])).toBe(true);
 if(photoRequests.has(last))throw Error('Scrolling the puzzle downloaded an original');

 for(const status of ['pending','rejected','approved','none']){
  demo.providerStatus=status;
  if(status==='none')demo.accountType='agency';
  await openProfile(demoStory);
  await expect(profile.locator('.profile-signature')).toHaveText(demo.signature);
  await expect(profile.locator('[data-profile-chip]')).toHaveCount(status==='approved'?6:4);
  await expect(profile.locator('[data-profile-chip="cities"]')).toHaveText('巴黎');
  await expect(profile.locator('[data-profile-chip="languages"]')).toHaveText('英语');
  await expect(profile.locator('.profile-journey-stats dd')).toHaveText(['1','1']);
  if(status==='approved')await expect(profile.getByText('含交通',{exact:true})).toBeVisible();
  await expect(profile.locator('.profile-reviews')).toHaveCount(0);
 }

 await openProfile(entryStories[2]);
 await expect(profile.locator('.profile-signature')).toHaveCount(0);
 await expect(profile.getByRole('heading',{name:'最新手记'})).toHaveCount(0);
 await expect(profile.getByRole('button',{name:'查看全部手记',exact:true})).toHaveCount(0);
 await expect(profile.getByRole('heading',{name:'兴趣爱好'})).toHaveCount(0);
 await expect(profile.locator('.profile-journey-stats dd')).toHaveText(['0','0']);
 console.log('Public profile compatibility passed in '+(useWebKit?'WebKit':'Chromium'));
}finally{await browser.close();}
