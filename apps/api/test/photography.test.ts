import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import Fastify from 'fastify';
import sharp from 'sharp';
import {CITY_COPY} from '../src/city-copy.js';
import {ENRICHED_COUNTRIES} from '../src/enriched-data.js';
import {portraitFile,photoFile,upgradeSeedPhoto,registerPhotography} from '../src/photography.js';
import * as shapes from '../src/shapes.js';

test('demo identities resolve consistently and arbitrary files cannot become photo paths',()=>{
 assert.equal(portraitFile('demo-guide-paris'),'01');
 assert.equal(portraitFile('load-0000'),'01');
 assert.equal(portraitFile('load-0008'),'01');
 assert.equal(portraitFile('load-1000'),null);
 assert.equal(photoFile('avatar','../../.env'),null);
 assert.equal(photoFile('city','__proto__'),null);
});
test('photo upgrades preserve user uploads, external hosts, query strings and unknown assets',()=>{
 assert.equal(upgradeSeedPhoto('/api/v1/seed/avatar/demo-local.svg'),'/api/v1/seed/avatar/demo-local.jpg');
 assert.equal(upgradeSeedPhoto('http://localhost:8188/api/v1/assets/avatar/demo-local.png'),'/api/v1/seed/avatar/demo-local.jpg');
 for(const value of ['/media/user-photo.jpg','https://example.com/api/v1/seed/avatar/demo-local.svg','/api/v1/seed/avatar/demo-local.svg?crop=custom','http://localhost:8188/api/v1/seed/avatar/demo-local.svg?crop=custom','/api/v1/seed/avatar/unknown.svg'])assert.equal(upgradeSeedPhoto(value),value);
});
test('new clients receive photos from legacy fixtures without requiring a database rewrite',()=>{
 const row={id:'demo-local',name:'Claire',avatar:'/api/v1/seed/avatar/demo-local.svg'};
 assert.equal(shapes.user(row).avatar,'/api/v1/seed/avatar/demo-local.jpg');assert.equal(row.avatar,'/api/v1/seed/avatar/demo-local.svg');
 assert.equal(shapes.user({...row,avatar:'/media/personal.jpg'}).avatar,'/media/personal.jpg');
 assert.equal(shapes.user({...row,id:'real-user'}).avatar,row.avatar);
 const place={id:'city-paris',kind:'city',image:'/api/v1/seed/city/paris.svg',description:{zh:'用户写下的介绍'}};
 assert.equal(shapes.place(place).image,'/api/v1/seed/city-cover/paris.jpg');assert.equal(shapes.place(place).description.zh,place.description.zh);
 const hongKong={...place,id:'city-hong-kong',image:'/api/v1/seed/country/china.svg'};
 assert.equal(shapes.place(hongKong).image,'/api/v1/seed/city-cover/hong-kong.jpg');
 assert.equal(shapes.place({...hongKong,image:'/media/user-hong-kong.jpg'}).image,'/media/user-hong-kong.jpg');
});

test('every catalogue city has a distinct cover and traceable credit',async()=>{
 const app=Fastify();registerPhotography(app);
 const manifest=JSON.parse(await readFile(new URL('../assets/photos/city-covers.json',import.meta.url),'utf8'));
 const ids=Object.keys(CITY_COPY);
 assert.deepEqual(Object.keys(manifest).map(slug=>`city-${slug}`).sort(),ids.sort());
 try{
  const zh=await app.inject('/api/v1/photo-credits?lang=zh');
  const en=await app.inject('/api/v1/photo-credits?lang=en');
  const photos=new Set<string>();
  for(const id of ids){
   const slug=id.slice(5),image=`/api/v1/seed/city/${slug}.jpg`;
   const cover=shapes.place({id,kind:'city',image}).image;
   assert.equal(cover,`/api/v1/seed/city-cover/${slug}.jpg`);
   const [current,legacy]=await Promise.all([app.inject(cover),app.inject(image)]);
   assert.equal(current.statusCode,200,id);
   assert.equal(legacy.statusCode,200,id);
   assert.equal(current.headers['content-type'],'image/jpeg',id);
   assert.ok(!current.rawPayload.equals(legacy.rawPayload),id);
   const {format,width,height}=await sharp(current.rawPayload).metadata();
   assert.ok(format==='jpeg'&&width>=900&&width>height,id);
   photos.add(createHash('sha256').update(current.rawPayload).digest('hex'));
   const credit=manifest[slug];
   assert.match(credit.source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
   assert.match(credit.licenseUrl,/^https:\/\//);
   assert.ok(credit.author&&credit.license,id);
   assert.ok(zh.body.includes(credit.title.zh)&&en.body.includes(credit.title.en),id);
  }
  assert.equal(photos.size,ids.length);
  assert.equal((await app.inject('/api/v1/seed/city-cover/unknown.jpg')).statusCode,404);
 }finally{await app.close();}
});
test('bundled portrait endpoint supplies a decodable JPEG and safe errors',async()=>{
 const app=Fastify();registerPhotography(app);
 try{
  const response=await app.inject('/api/v1/seed/avatar/demo-local.jpg');assert.equal(response.statusCode,200);assert.match(String(response.headers['content-type']),/^image\/jpeg/);assert.deepEqual(response.rawPayload.subarray(0,3),Buffer.from([255,216,255]));
  assert.equal((await app.inject('/api/v1/seed/avatar/unknown.jpg')).statusCode,404);
  const hongKong=await app.inject('/api/v1/seed/city/hong-kong.jpg');assert.equal(hongKong.statusCode,200);assert.match(String(hongKong.headers['content-type']),/^image\/jpeg/);assert.deepEqual(hongKong.rawPayload.subarray(0,3),Buffer.from([255,216,255]));
  const chineseCredits=await app.inject('/api/v1/photo-credits');
  assert.equal(chineseCredits.statusCode,200);
  assert.match(chineseCredits.body,/<html lang="zh-CN">.*<h1>摄影素材与来源<\/h1>/);
  const credits=await app.inject('/api/v1/photo-credits?lang=en');
  assert.equal(credits.statusCode,200);
  assert.match(credits.body,/<html lang="en">.*<h1>Photography credits<\/h1>/);
  assert.match(credits.body,/fictional adults/);
  assert.match(credits.body,/Mk2010/);assert.match(credits.body,/Victoria_Harbour_\(Hong_Kong\)/);assert.match(credits.body,/resized display copy/);
 }finally{await app.close();}
});

test('all catalogue countries have a dedicated, credited detail photo',async()=>{
 const app=Fastify();registerPhotography(app);
 try{
  const [zh,en]=await Promise.all([app.inject('/api/v1/photo-credits'),app.inject('/api/v1/photo-credits?lang=en')]);
  for(const country of ENRICHED_COUNTRIES){
   const details=shapes.placeDetails(country);
   assert.equal(shapes.place(country).image,`/api/v1/seed/country/${country.slug}.jpg`);
   assert.equal(details.image,`/api/v1/seed/country-cover/${country.slug}.jpg`);
   const credit=details.imageCredit;
   assert.ok(credit,country.id);
   assert.match(credit.source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
   assert.equal(new URL(credit.licenseUrl).protocol,'https:');
   assert.ok(zh.body.includes(credit.title.zh));
   assert.ok(en.body.includes(credit.title.en));
   const response=await app.inject(details.image);
   assert.equal(response.statusCode,200,country.id);
   assert.match(String(response.headers['content-type']),/^image\/jpeg/);
   const {format,width,height}=await sharp(response.rawPayload).metadata();
   assert.equal(format,'jpeg');
   assert.ok(width>=960&&width>height,country.id);
  }
  const country=ENRICHED_COUNTRIES[0];
  const custom={...country,image:'https://example.com/our-photo.jpg'};
  assert.deepEqual(shapes.placeDetails(custom),shapes.place(custom));
  const city={id:'city-paris',kind:'city',image:'/api/v1/seed/city/paris.svg'};
  assert.deepEqual(shapes.placeDetails(city),shapes.place(city));
  assert.equal((await app.inject('/api/v1/seed/country-cover/unknown.jpg')).statusCode,404);
 }finally{await app.close();}
});
