import { fileURLToPath } from 'node:url';
import { pool,transaction } from './db.js';
import { hashPassword } from './security.js';
import { DEFAULT_LAYOUT } from '@yotrip/contracts';
import { migrate } from './migrate.js';
import { normalizeSeedMedia } from './seed-media.js';
import { LOAD_DEMO_NAMES } from './demo-copy.js';
import { BASE_CITIES } from './place-catalogue.js';
import { seedCityLocals } from './seed-city-locals.js';
import { fillDemoSignatures } from './demo-signatures.js';
import { seedAttractions, seedCatalogue } from './seed-catalogue.js';
import { seedDemoProfiles } from './seed-demo-profiles.js';
import { migrateSeedPhotography } from './photography.js';

export async function seed():Promise<void>{
 await migrate();
 const password=process.env.DEMO_PASSWORD||'YoTrip2026!';const hash=await hashPassword(password);
 await transaction(async c=>{
  await seedCatalogue(c);
  const expectedPlaceImages=await seedAttractions(c);
  const demo=[{id:'demo-traveler',email:'traveler@yotrip.test',name:'林间 · Lin',role:'user',status:'none',bio:'喜欢散步、旧书店和不赶时间的旅行。 Looking for little moments in a big world.'},{id:'demo-local',email:'local@yotrip.test',name:'Léa · 林屿',role:'user',status:'approved',bio:'住在巴黎，喜欢摄影、艺术和街角咖啡。 Let’s discover the city at your pace.',price:{min:70,max:120},languages:['中文 Chinese','English','Français']},{id:'demo-admin',email:'admin@yotrip.test',name:'YoTrip Admin',role:'admin',status:'none',bio:'Local development administrator'}];
  for(const u of demo)await c.query('INSERT INTO users(id,email,password_hash,name,verified,role,provider_status,bio,avatar,tags,city_ids,quote,account_type,price_range,languages) VALUES($1,$2,$3,$4,true,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14) ON CONFLICT(id) DO NOTHING',[u.id,u.email,hash,u.name,u.role,u.status,u.bio,`/api/v1/seed/avatar/${u.id}.svg`,JSON.stringify(['摄影 Photography','城市漫步 City walks','咖啡 Coffee']),['city-paris','city-tokyo','city-shanghai'],u.id==='demo-local'?'$70–120 / day':'','demo',u.price?JSON.stringify({min:u.price.min,max:u.price.max,currency:'USD',unit:'day'}):null,u.languages||[]]);
  // Sample names follow the eight portrait slots (slot order matches the gender of
  // each generated portrait) so a name never contradicts the face on its card.
  const names=LOAD_DEMO_NAMES;
  for(let chunk=0;chunk<1000;chunk+=100){const data=[];for(let i=chunk;i<chunk+100;i++){const city=BASE_CITIES[i%BASE_CITIES.length];const id=`load-${String(i).padStart(4,'0')}`;const base=60+i%90;const languageSets=[['中文 Chinese','English'],['English','Español'],['中文 Chinese','English','日本語']];data.push({id,email:`load${String(i).padStart(4,'0')}@yotrip.test`,name:`${names[i%8]} ${String(i+1).padStart(3,'0')}`,avatar:`/api/v1/seed/avatar/${id}.svg`,bio:`Development sample profile · ${city.name.en}。喜欢用当地人的视角发现城市。`,city_ids:[city.id,BASE_CITIES[(i+7)%BASE_CITIES.length].id,'city-paris'],quote:`$${base}–${Math.round(base*1.6)} / day`,price_range:{min:base,max:Math.round(base*1.6),currency:'USD',unit:'day'},languages:languageSets[i%3],tags:['摄影 Photography',i%2?'历史 History':'徒步 Hiking',i%3?'咖啡 Coffee':'冲浪 Surfing']});}
   await c.query("INSERT INTO users(id,email,password_hash,name,avatar,bio,verified,provider_status,account_type,city_ids,quote,price_range,languages,tags) SELECT x.id,x.email,$2,x.name,x.avatar,x.bio,true,'approved','demo',ARRAY(SELECT jsonb_array_elements_text(x.city_ids)),x.quote,x.price_range,x.languages,x.tags FROM jsonb_to_recordset($1::jsonb) AS x(id text,email text,name text,avatar text,bio text,city_ids jsonb,quote text,price_range jsonb,languages text[],tags jsonb) ON CONFLICT(id) DO NOTHING",[JSON.stringify(data),hash]);
  }
  const seedUserIds=[...demo.map(x=>x.id),...Array.from({length:1000},(_,i)=>`load-${String(i).padStart(4,'0')}`)];
  await c.query('INSERT INTO profile_drafts(user_id,layout) SELECT id,$1::jsonb FROM users WHERE id=ANY($2::text[]) ON CONFLICT DO NOTHING',[JSON.stringify(DEFAULT_LAYOUT),seedUserIds]);
  await c.query("INSERT INTO profile_publications(user_id,revision,layout) SELECT id,1,$1::jsonb FROM users WHERE provider_status='approved' AND id=ANY($2::text[]) ON CONFLICT DO NOTHING",[JSON.stringify(DEFAULT_LAYOUT),seedUserIds]);
  await c.query('INSERT INTO profile_history(user_id,revision,layout) SELECT user_id,revision,layout FROM profile_publications WHERE user_id=ANY($1::text[]) ON CONFLICT DO NOTHING',[seedUserIds]);
  await c.query("INSERT INTO favorites(user_id,city_id) VALUES('demo-traveler','city-paris'),('demo-traveler','city-tokyo') ON CONFLICT DO NOTHING");
  const localRows=(await c.query("SELECT * FROM users WHERE provider_status='approved' AND id=ANY($1::text[]) ORDER BY id LIMIT 80",[seedUserIds])).rows;
  for(let i=0;i<localRows.length;i++){const u=localRows[i];await c.query("INSERT INTO packages(id,user_id,title,description,city_ids,price,currency,unit,image,status) VALUES($1,$2,$3,$4,$5,$6,'USD','day',$7,'published') ON CONFLICT DO NOTHING",[`package-${u.id}`,u.id,i===0?'跟我走进巴黎的小街巷':'A slow day, a local story',`与 ${u.name} 一起探索当地生活。路线、时间和具体服务请在聊天中沟通。This is an illustrative development listing.`,u.city_ids,String(60+i%90),'/api/v1/seed/city/paris.svg']);}
  for(let i=0;i<100;i++){const city=BASE_CITIES[i%BASE_CITIES.length],u=localRows[i%localRows.length];await c.query('INSERT INTO posts(id,user_id,city_id,title,body,images,created_at) VALUES($1,$2,$3,$4,$5,$6,now()-($7::int*interval \'1 hour\')) ON CONFLICT DO NOTHING',[`seed-post-${i}`,u.id,city.id,`${city.name.zh}，值得慢下来的一天`,`沿着小街漫步，发现那些没有写进攻略的日常。\nA small corner, a good coffee, and a story worth sharing.\n\n示例社区内容 / Development sample.`,JSON.stringify([city.image]),i]);}
  // Repair only known fixture rows and their exact expected internal artwork. Never rewrite uploads or outside URLs.
  for(const u of (await c.query('SELECT id,avatar FROM users WHERE id=ANY($1::text[])',[seedUserIds])).rows){const next=normalizeSeedMedia(u.avatar,`/api/v1/seed/avatar/${u.id}.svg`);if(next!==u.avatar)await c.query('UPDATE users SET avatar=$2 WHERE id=$1',[u.id,next]);}
  for(const p of (await c.query('SELECT id,image FROM places WHERE id=ANY($1::text[])',[[...expectedPlaceImages.keys()]])).rows){const next=normalizeSeedMedia(p.image,expectedPlaceImages.get(p.id)!);if(next!==p.image)await c.query('UPDATE places SET image=$2 WHERE id=$1',[p.id,next]);}
  for(const p of (await c.query('SELECT id,image FROM packages WHERE id=ANY($1::text[])',[localRows.map(u=>`package-${u.id}`)])).rows){const next=normalizeSeedMedia(p.image,'/api/v1/seed/city/paris.svg');if(next!==p.image)await c.query('UPDATE packages SET image=$2 WHERE id=$1',[p.id,next]);}
  const seededPosts=(await c.query('SELECT id,images FROM posts WHERE id=ANY($1::text[])',[Array.from({length:100},(_,i)=>`seed-post-${i}`)])).rows;
  for(const p of seededPosts){const index=Number(p.id.replace('seed-post-',''));const expected=BASE_CITIES[index%BASE_CITIES.length].image;const next=p.images.map((image:string)=>normalizeSeedMedia(image,expected));if(JSON.stringify(next)!==JSON.stringify(p.images))await c.query('UPDATE posts SET images=$2 WHERE id=$1',[p.id,JSON.stringify(next)]);}
  await c.query("INSERT INTO conversations(id,user_a,user_b,city_id) VALUES('demo-conversation','demo-local','demo-traveler','city-paris') ON CONFLICT DO NOTHING");
  await c.query("INSERT INTO messages(id,conversation_id,sender_id,client_message_id,sequence,type,body) VALUES('demo-message-1','demo-conversation','demo-local','seed-welcome',1,'text','你好，欢迎来到巴黎！很高兴认识你。 Hello, lovely to meet you — what would you like to discover?') ON CONFLICT DO NOTHING");
  await c.query("UPDATE conversations SET last_sequence=GREATEST(last_sequence,1),last_message=CASE WHEN last_sequence<2 THEN 'Hello, lovely to meet you!' ELSE last_message END WHERE id='demo-conversation'");
 });
 await transaction(async c=>{
  await seedDemoProfiles(c,hash);
  await seedCityLocals(c);
  await fillDemoSignatures(c);
 });
 await transaction(migrateSeedPhotography);
 if(process.env.LOAD_SEED==='true')await seedLoadHistory();
 console.log('Seed complete: places, development accounts, profiles, packages and stories.');
}
export async function seedLoadHistory():Promise<void>{
 await transaction(async c=>{
  await c.query("INSERT INTO conversations(id,user_a,user_b,city_id,last_sequence,last_message) SELECT 'load-conversation-'||lpad(i::text,4,'0'),'load-'||lpad((i*2)::text,4,'0'),'load-'||lpad((i*2+1)::text,4,'0'),'city-paris',400,'Load-test historical message' FROM generate_series(0,249) i ON CONFLICT DO NOTHING");
  await c.query("INSERT INTO messages(id,conversation_id,sender_id,client_message_id,sequence,type,body,created_at) SELECT 'load-message-'||g::text,'load-conversation-'||lpad(((g-1)/400)::text,4,'0'),'load-'||lpad((((g-1)/400)*2+(g%2))::text,4,'0'),'load-history-'||g::text,((g-1)%400)+1,'text','Historical load fixture '||g::text,now()-((400-((g-1)%400)) * interval '1 second') FROM generate_series(1,100000) g ON CONFLICT DO NOTHING");
 });console.log('Load fixture ready: 250 conversations, 100,000 persisted messages.');
}
if(process.argv[1]===fileURLToPath(import.meta.url))seed().then(()=>pool.end()).catch(error=>{console.error(error);process.exitCode=1;return pool.end();});
