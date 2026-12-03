import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { PoolClient } from 'pg';
import type { Localized, ProfileLayout } from '@yotrip/contracts';
import { pool, transaction } from './db.js';
import { localPersonas } from './city-local-personas.js';
import { localSetting } from './city-local-settings.js';

// Fictional pen names. Within each country the five first names are paired with
// a different family name in each city. These are never taken from user data.
const penNames:Record<string,[string,string]> = {
 China:['雨桐 子宁 明远 安然 沐阳','林 许 周 沈 乔 陆'],
 Japan:['Haru Sora Aki Yuki Nao','Mori Hara Kato Seno Arai Ito'],
 'South Korea':['Jimin Minseo Jiwon Doyun Sujin','Han Min Park Kim Yun Lee'],
 Thailand:['Mali Pim Niran Dao Arun','Suwan Chai Sila Dara Kwan Mai'],
 Egypt:['Salma Nour Rami Hana Karim','Farid Nabil Amin Samir Hilal Adel'],
 France:['Camille Noé Lou Alix Maël','Roux Marin Aubert Morel Vidal Millet'],
 Germany:['Leni Mika Jona Kim Luca','Voss Kern Wolf Blum Adler Hahn'],
 Italy:['Alba Elia Luca Lia Teo','Riva Serra Costa Ferri Leoni Neri'],
 Spain:['Luz Dani Sol Alex Mar','Soler Vega Serra Ríos Paz Luna'],
 Portugal:['Inês Rui Luz Cris Noa','Reis Neves Silva Lima Melo Nunes'],
 Brazil:['Lia Dani Caio Sol Bia','Lima Alves Reis Rocha Luz Leal'],
 Singapore:['Kai Jo Min Ren Ash','Tan Lim Teo Lee Ng Koh'],
};
const englishNames:[string,string]=['Riley Rowan Alex Morgan Quinn','Lane Reed Ellis Dale Hart Bell'];
const regionalNames:Record<string,string>={
 Australia:'Banks Hayes Ward Clarke Doyle Gray',Canada:'Brooks Blair Lavoie Cole Fraser Scott',
 'New Zealand':'Shaw Walsh Lowe Grant King Ross','United States':'Rivera Brooks Lane Wells Stone Ford',
 'United Kingdom':'Frost Hill Vale Heath Finch Lake','South Africa':'Jacobs Adams Meyer Nel Ross Peters',
};

export async function seedCityLocals(c:PoolClient) {
 const {rows:cities}=await c.query<{id:string;country:string;name:Localized}>("SELECT id,country,name FROM places WHERE kind='city' ORDER BY country,id");
 let added=0,updated=0;
 const countryCounts=new Map<string,number>();
 for(const city of cities){
  const ordinal=countryCounts.get(city.country)??0;
  countryCounts.set(city.country,ordinal+1);
  const [given,family]=penNames[city.country]??englishNames;
  const surnames=(regionalNames[city.country]??family).split(' ');
  const key=createHash('sha256').update(city.id).digest('hex').slice(0,32);
  for(const [index,persona] of localPersonas.entries()){
   const id=`city-local-${key}-${index+1}`;
   const first=given.split(' ')[index],last=surnames[(ordinal+index)%surnames.length];
   const name=city.country==='China'?last+first:first+' '+last;
   const setting=localSetting(city.id,index);
   const avatar=setting?`/city-locals/v1/${city.id}/${index+1}.webp`:`/api/v1/seed/avatar/${id}.svg`;
   const mainland = city.country === 'China' && city.id !== 'city-hong-kong';
   const bio = mainland ? `我的城市是${city.name.zh}。${setting?.zh ?? persona.bio}`
                        : `I live in ${city.name.en}. ${setting?.en ?? persona.english}`;
   // A non-email identifier and a non-password marker prevent login and recovery.
   const inserted=await c.query(`INSERT INTO users(id,email,password_hash,name,avatar,bio,tags,city_ids,quote)
    VALUES($1,$1,'disabled',$2,$3,$4,$5::jsonb,ARRAY[$6]::text[],$7)
    ON CONFLICT(id) DO NOTHING`,[id,name,avatar,bio,JSON.stringify(persona.tags),city.id,persona.tip]);
   added+=inserted.rowCount??0;
   if(!inserted.rowCount){
    const changed=await c.query(`UPDATE users SET avatar=$2,bio=$3
     WHERE id=$1 AND email=id AND active AND city_ids=ARRAY[$4]::text[]
       AND (avatar,bio) IS DISTINCT FROM ($2,$3)`,[id,avatar,bio,city.id]);
    updated+=changed.rowCount??0;
   }
   const layout:ProfileLayout={schemaVersion:1,theme:'nocturne',accent:'#d9a670',blocks:[
    {id:'intro',type:'intro',span:2,size:'expanded'},
    {id:'prompt',type:'prompts',span:2,size:'compact',prompts:[{question:'如果只留半天？ / A half-day idea?',answer:persona.tip+' '+persona.enTip}]},
    {id:'skills',type:'skills',span:1,size:'compact'},
    {id:'cities',type:'cities',span:1,size:'compact',refs:[city.id]},
   ]};
   for(const table of ['profile_drafts','profile_publications','profile_history']){
    await c.query(`INSERT INTO ${table}(user_id,revision,layout) VALUES($1,1,$2) ON CONFLICT DO NOTHING`,[id,JSON.stringify(layout)]);
   }
  }
 }
 return {cities:cities.length,added,updated,total:cities.length*localPersonas.length};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 transaction(seedCityLocals).then(console.log).catch(()=>{console.error('City local provisioning failed');process.exitCode=1;}).finally(()=>pool.end());
}
