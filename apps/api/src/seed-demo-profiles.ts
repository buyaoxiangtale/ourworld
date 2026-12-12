import type { PoolClient } from 'pg';
import { DEMO_PROFILES, demoLayout } from './demo-profiles.js';
import {namedDemoSignatures} from './demo-signatures.js';

export async function seedDemoProfiles(c:PoolClient,passwordHash:string) {
 let added=0;
 for(const demo of DEMO_PROFILES){
  const priceRange=demo.priceRange?JSON.stringify({...demo.priceRange,currency:'USD'}):null;
  const inserted=await c.query('INSERT INTO users(id,email,password_hash,name,avatar,bio,verified,provider_status,account_type,price_range,languages,tags,city_ids,quote,signature) VALUES($1,$2,$3,$4,$5,$6,true,$7,$8,$9::jsonb,$10,$11,$12,$13,$14) ON CONFLICT DO NOTHING RETURNING id',[demo.id,demo.email,passwordHash,demo.name,`/api/v1/seed/avatar/${demo.id}.svg`,demo.bio,demo.kind==='traveler'?'none':'approved','demo',priceRange,demo.languages||[],JSON.stringify(demo.tags),demo.cityIds,demo.quote,namedDemoSignatures[demo.id]]);
  // Never overwrite a user who has already explored or edited a demo account.
  if(!inserted.rowCount)continue;
  added++;
  if(demo.service){const service=demo.service;await c.query("INSERT INTO packages(id,user_id,title,description,city_ids,price,currency,unit,image,status) VALUES($1,$2,$3,$4,$5,$6,'USD',$7,$8,'published') ON CONFLICT DO NOTHING",[`package-${demo.id}`,demo.id,service.title,service.description,demo.cityIds,service.price,service.unit,`/api/v1/seed/country/${demo.countrySlug}.svg`]);}
  const layout=JSON.stringify(demoLayout(demo));
  await c.query('INSERT INTO profile_drafts(user_id,revision,layout) VALUES($1,1,$2) ON CONFLICT DO NOTHING',[demo.id,layout]);
  await c.query('INSERT INTO profile_publications(user_id,revision,layout) VALUES($1,1,$2) ON CONFLICT DO NOTHING',[demo.id,layout]);
  await c.query('INSERT INTO profile_history(user_id,revision,layout) VALUES($1,1,$2) ON CONFLICT DO NOTHING',[demo.id,layout]);
  for(let i=0;i<demo.stories.length;i++){const story=demo.stories[i];await c.query('INSERT INTO posts(id,user_id,city_id,title,body,images,created_at) VALUES($1,$2,$3,$4,$5,$6,now()-($7::int*interval \'1 hour\')) ON CONFLICT DO NOTHING',[`story-${demo.id}-${i}`,demo.id,story.cityId,story.title,story.body,JSON.stringify([`/api/v1/seed/country/${demo.countrySlug}.svg`]),i]);}
 }
 return added;
}
