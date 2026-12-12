import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import Fastify from 'fastify';
import type { PoolClient } from 'pg';
import { COUNTRY_COPY } from '../src/country-copy.js';
import { CITY_COPY } from '../src/city-copy.js';
import { COUNTRY_ART_IDS,countryArtwork } from '../src/country-illustrations.js';
import { COUNTRIES, CITIES, BASE_CITIES, CITIES_034 } from '../src/place-catalogue.js';
import { DEMO_PROFILES, demoLayout } from '../src/demo-profiles.js';
import { countryEnrichmentPatch, seedCatalogue } from '../src/seed-catalogue.js';
import { seedDemoProfiles } from '../src/seed-demo-profiles.js';
import { registerSeedAssets,renderSeedPng } from '../src/seed-assets.js';
import { BLOCK_TYPES } from '@yotrip/contracts';

test('every city has distinct and substantive Chinese and English descriptions',()=>{
 const expected=new Set(CITIES.map(city=>city.id));
 assert.deepEqual(new Set(Object.keys(CITY_COPY)),expected);
 for(const locale of ['zh','en'] as const){
  const descriptions=Object.values(CITY_COPY).map(copy=>copy[locale]);
  assert(descriptions.every(description=>description.split('\n\n').length===2));
  assert(descriptions.every(description=>locale==='zh'?description.length>=80:description.split(/\s+/).length>=50));
  assert.equal(new Set(descriptions).size,expected.size);
 }
});

test('All country descriptions and landmark illustrations match the catalog without generic templates',()=>{
 assert.equal(COUNTRIES.length,22);assert.deepEqual(new Set(COUNTRIES.map(c=>c.slug)),new Set(Object.keys(COUNTRY_COPY)));assert.deepEqual(new Set(COUNTRY_ART_IDS),new Set(Object.keys(COUNTRY_COPY)));
 assert.equal(new Set(COUNTRIES.map(c=>c.description.zh)).size,COUNTRIES.length);assert.equal(new Set(COUNTRIES.map(c=>c.description.en)).size,COUNTRIES.length);
 for(const country of COUNTRIES){
  const copy=COUNTRY_COPY[country.slug];
  assert(copy.zh.length>180,country.id+' needs substantial Chinese copy');
  assert(copy.en.split(/\s+/).length>80,country.id+' needs substantial English copy');
  for(const locale of ['zh','en'] as const){
   assert.equal(copy[locale].split('\n\n').length,3);
   assert.equal(country.description[locale].split('\n\n').slice(0,-1).join('\n\n'),copy[locale]);
  }
  assert(country.description.en.endsWith('not a photograph.'));
  assert.match(country.image,/^\/api\/v1\/seed\/country\/[a-z-]+\.svg$/);
  assert(countryArtwork(country.slug));
 }
 assert.equal(countryArtwork('__proto__'),undefined);assert.equal(countryArtwork('constructor'),undefined);
});
test('all country SVG/PNG routes render distinct offline 1000x650 artwork',async()=>{
 const app=Fastify();registerSeedAssets(app);const hashes=new Set<string>();
 try{for(const country of COUNTRIES){const svg=await app.inject({method:'GET',url:country.image});assert.equal(svg.statusCode,200);assert.match(svg.body,/Original landmark illustration, not a photograph/);const image=await renderSeedPng('country',country.slug);assert.deepEqual(image.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));assert.equal(image.readUInt32BE(16),1000);assert.equal(image.readUInt32BE(20),650);hashes.add(createHash('sha256').update(image).digest('hex'));const png=await app.inject({method:'GET',url:country.image.replace(/\.svg$/,'.png')});assert.equal(png.statusCode,200);assert.deepEqual(png.rawPayload,image);}assert.equal(hashes.size,COUNTRIES.length);assert.equal((await app.inject({method:'GET',url:'/api/v1/seed/country/not-recorded.png'})).statusCode,404);}finally{await app.close();}
});
test('country enrichment is idempotent and preserves edited text and uploaded images',()=>{
 const target=COUNTRIES.find(c=>c.slug==='france')!;
 const old={description:{zh:'从法国开始探索世界',en:'Explore France with local people'},image:'',aliases:['my existing alias']};
 const first=countryEnrichmentPatch(old,target);assert.equal(first.description.zh,target.description.zh);assert.equal(first.image,target.image);assert(first.aliases.includes('my existing alias'));assert.deepEqual(countryEnrichmentPatch(first,target),first);
 const edited={description:{zh:'用户已经写好的中文介绍',en:'My own detailed description'},image:'/api/v1/media/my-own-upload',aliases:['custom name']};const kept=countryEnrichmentPatch(edited,target);assert.deepEqual(kept.description,edited.description);assert.equal(kept.image,edited.image);assert(kept.aliases.includes('custom name'));
 const bilingual=countryEnrichmentPatch({description:{zh:'保留中文',en:''},image:'https://images.example/user-photo.jpg'},target);assert.equal(bilingual.description.zh,'保留中文');assert.equal(bilingual.description.en,target.description.en);assert.equal(bilingual.image,'https://images.example/user-photo.jpg');
});
test('new cities and guide, traveler and agency fixtures use valid data references',()=>{
 assert.equal(BASE_CITIES.length,50);
 assert.equal(CITIES_034.length,20);
 assert.equal(CITIES.length,86);
 const countries=new Set(COUNTRIES.map(c=>c.id));
 const cities=new Set(CITIES.map(c=>c.id));
 assert.equal(cities.size,86);
 for(const country of COUNTRIES){
  assert(CITIES.some(city=>city.slug===country.photoCity && city.parentId===country.id),country.slug);
 }
 for(const city of CITIES){
  assert(countries.has(city.parentId));assert(city.description.zh.length>30);
  assert(city.lat>=-90&&city.lat<=90&&city.lng>=-180&&city.lng<=180);
 }
 assert.equal(DEMO_PROFILES.length,18);
 assert.equal(DEMO_PROFILES.filter(d=>d.kind==='guide').length,11);
 assert.equal(DEMO_PROFILES.filter(d=>d.kind==='traveler').length,5);
 assert.equal(DEMO_PROFILES.filter(d=>d.kind==='agency').length,2);
 assert.equal(new Set(DEMO_PROFILES.map(d=>d.id)).size,18,'demo identities are unique');
 assert.equal(new Set(DEMO_PROFILES.map(d=>d.email)).size,18,'demo login addresses are unique');
 assert.equal(new Set(DEMO_PROFILES.map(d=>d.bio)).size,18,'demo biographies are distinct');
 for(const profile of DEMO_PROFILES){
  assert(!profile.id.startsWith('load-'));assert(profile.name.includes('演示'));assert(profile.bio.includes('fictional'));
  assert(countries.has(`country-${profile.countrySlug}`),`${profile.id}: valid home country`);
  assert(profile.cityIds.length>0);assert(profile.cityIds.every(id=>cities.has(id)));
  assert(profile.tags.length>=3);assert(profile.stories.length>=2);
  assert(profile.stories.every(story=>profile.cityIds.includes(story.cityId)),`${profile.id}: stories reference its actual cities`);
  if(profile.kind==='traveler'){
   assert.equal(profile.service,undefined);assert(profile.bio.includes('旅行目标'));
   assert.notEqual(profile.accountType,'agency');
  }else{
   assert(profile.quote&&profile.service?.price);
   assert(profile.service.description.includes('演示'));
   assert(Number(profile.service.price)>0);
   assert(profile.priceRange&&profile.priceRange.min>=0&&profile.priceRange.max>=profile.priceRange.min);
   assert(profile.languages?.length);
  }
  if(profile.kind==='agency'){
   assert.equal(profile.accountType,'agency');
   assert(profile.id.startsWith('demo-agency-'));
  }else assert.notEqual(profile.accountType,'agency');
  const layout=demoLayout(profile);
  assert.equal(new Set(layout.blocks.map(b=>b.id)).size,layout.blocks.length);
  assert(layout.blocks.every(b=>BLOCK_TYPES.includes(b.type)));
  assert(!layout.blocks.some(b=>b.type==='gallery'),'Fixtures use published story/service artwork rather than invalid gallery upload references');
  const packages=layout.blocks.find(b=>b.type==='packages');
  if(profile.service)assert.deepEqual(packages?.refs,[`package-${profile.id}`]);
  else assert.equal(packages,undefined,'travelers have no invented service package');
  const cityBlock=layout.blocks.find(b=>b.type==='cities');
  assert.deepEqual(cityBlock?.refs,profile.cityIds);
  if(profile.kind==='agency'){
   assert.equal(layout.blocks.find(b=>b.type==='intro')?.title,'认识这家演示旅行社');
   assert.equal(packages?.title,'演示行程');
  }
 }
});
test('re-running enrichment skips existing demo accounts instead of overwriting edits or load users',async()=>{
 const calls:{sql:string;values:any[]}[]=[];const byId=new Map(COUNTRIES.map(c=>[c.id,c]));
 const fake={query:async(sql:string,values:any[]=[])=>{calls.push({sql,values});if(sql.startsWith('INSERT INTO places'))return {rowCount:0,rows:[]};if(sql.startsWith('SELECT * FROM places')){const c=byId.get(values[0])!;return {rowCount:1,rows:[{kind:'country',description:{zh:'User-owned Chinese text',en:'User-owned English text'},image:'/api/v1/media/user-upload',aliases:[...new Set([c.name.zh,c.name.en,...c.aliases])]}]};}if(sql.startsWith('INSERT INTO users'))return {rowCount:0,rows:[]};throw new Error(`Unexpected mutation while preserving existing data: ${sql}`);}};
 const client=fake as unknown as PoolClient;
 const result=await seedCatalogue(client);
 assert.equal(await seedDemoProfiles(client,'unused-test-hash'),0);
 assert.equal(result.updatedCountries,0);
 assert(!calls.some(c=>/UPDATE users|profile_drafts|profile_publications|profile_history|INSERT INTO packages|INSERT INTO posts/.test(c.sql)));assert(!calls.some(c=>c.values.some(v=>typeof v==='string'&&v.startsWith('load-'))));
});
