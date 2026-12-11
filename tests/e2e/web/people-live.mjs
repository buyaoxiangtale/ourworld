import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {openLocatedResult} from './search-location.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(root,'.playwright-browsers');
const {chromium}=await import('playwright');
const base=process.env.YOTRIP_WEB_URL||'http://127.0.0.1:8188';
const out=resolve(root,'artifacts/photo-focus');await mkdir(out,{recursive:true});
const password=process.env.DEMO_PASSWORD||'YoTrip2026!';
const browser=await chromium.launch({headless:true,args:['--no-proxy-server','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'});
const page=await context.newPage();page.setDefaultTimeout(20000);const checks=[],errors=[];
const screenshot=name=>process.env.YOTRIP_PEOPLE_SCREENSHOTS==='1'
 ?page.screenshot({path:resolve(out,name),animations:'disabled'}):Promise.resolve();
page.on('pageerror',error=>errors.push(error.message));
try{
 await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('.home-search').waitFor();await page.evaluate(()=>document.fonts.ready);
 const france=(await (await page.request.get(base+'/api/v1/places?q=France&kind=country')).json()).items.find(place=>place.name.en==='France');
 assert(france);
 await page.locator('.home-search').click();await page.getByPlaceholder('搜索国家或城市').fill('法国');await openLocatedResult(page,page.locator('.place-result').filter({hasText:'法国'}).first(),france);
 const country=page.locator('.country-info-modal');await country.waitFor();await country.locator('.country-dialog-cover .cover').evaluate(img=>img.decode());assert((await country.locator('.country-dialog-cover .cover').getAttribute('src')).endsWith('.jpg'));await screenshot('live-country.png');checks.push('live country photograph');
 await country.getByRole('button',{name:'浏览城市',exact:true}).click();await page.locator('.country-city-card.is-active').getByRole('button',{name:'寻觅当地人',exact:true}).click();await page.locator('.person-card.deck-front').waitFor();await page.locator('.person-photo>.cover').evaluate(img=>img.decode());assert.match(await page.locator('.person-photo>.cover').getAttribute('src'),/\.(?:jpg|webp)(?:\?|$)/);checks.push('live random feed returns photographic profiles');
 const first=await page.locator('.person-photo-name h2').innerText();const box=await page.locator('.person-card.deck-front').boundingBox();await page.mouse.move(box.x+box.width*.6,box.y+100);await page.mouse.down();await page.mouse.move(box.x+box.width*.2,box.y+100,{steps:10});await page.mouse.up();await page.waitForFunction(name=>document.querySelector('.person-photo-name h2')?.textContent!==name,first);checks.push('live left swipe advances');
 await screenshot('live-people.png');
 const current=await page.locator('.person-photo-name h2').innerText();await page.locator('.person-details').click();await page.getByRole('dialog').locator('.profile-portrait .cover').evaluate(img=>img.decode());await screenshot('live-profile.png');await page.getByRole('dialog').getByRole('button',{name:'返回',exact:true}).click();assert.equal(await page.locator('.person-photo-name h2').innerText(),current);checks.push('live profile preserves the current feed card');
 const rightCard=await page.locator('.person-card.deck-front').boundingBox();await page.mouse.move(rightCard.x+rightCard.width*.4,rightCard.y+100);await page.mouse.down();await page.mouse.move(rightCard.x+rightCard.width*.8,rightCard.y+100,{steps:12});await page.mouse.up();
 await page.locator('.bottom-nav').getByRole('button',{name:'聊天',exact:true}).click();
 await page.getByRole('region',{name:'待联系',exact:true}).locator('.pending-contact-row').filter({hasText:current}).click();
 await page.getByRole('button',{name:'登录或注册后发消息'}).click();
 await page.getByLabel('邮箱',{exact:true}).fill('traveler@yotrip.test');await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'进入我的世界',exact:true}).click();
 await page.getByRole('textbox',{name:'消息',exact:true}).waitFor();assert.equal(await page.locator('.pending-chat h1').textContent(),current);checks.push('real sign-in returns to the selected pending contact');
 await screenshot('live-chat.png');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(errors.length,0);
 await writeFile(resolve(out,'live-report.json'),JSON.stringify({passed:true,base,checks,errors,method:'Guest swipe and sign-in with a seeded demo account.'},null,2));console.log(JSON.stringify({passed:true,checks,errors},null,2));
}catch(error){const safe=String(error).replaceAll(password,'[redacted]');await page.screenshot({path:resolve(out,'live-failure.png')}).catch(()=>{});await writeFile(resolve(out,'live-report.json'),JSON.stringify({passed:false,checks,errors,error:safe},null,2));console.error(safe);process.exitCode=1;}finally{await browser.close();}
