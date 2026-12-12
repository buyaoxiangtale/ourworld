import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { PoolClient } from 'pg';
import { importJournalTranslations } from './journal-translations.js';
import { pool } from './db.js';
import { CITY_COPY } from './city-copy.js';
import { COUNTRY_COPY, UPDATE_COUNTRY_COPY_SQL } from './country-copy.js';
import { fillDemoSignatures } from './demo-signatures.js';
import { CITIES_034, COUNTRIES } from './place-catalogue.js';

type Migration = (client:PoolClient) => Promise<unknown>;
const directory=new URL('../migrations/',import.meta.url);
const read=(file:string)=>readFile(new URL(file,directory),'utf8');
const previousCityCopy=()=>read('005_city_copy.json');

const dataMigrations=new Map<string,Migration>([
 ['019',client=>client.query(UPDATE_COUNTRY_COPY_SQL,[JSON.stringify(COUNTRY_COPY)])],
 ['021',fillDemoSignatures],
]);

const sqlParameters:Record<string,()=>Promise<string[]>>={
 '005':async()=>[await previousCityCopy()],
 '020':async()=>[await previousCityCopy(),JSON.stringify(CITY_COPY)],
 '034':async()=>{
  const parents=new Set(CITIES_034.map(city=>city.parentId));
  const countries=COUNTRIES.filter(country=>parents.has(country.id)).map(country=>({
   ...country,description:COUNTRY_COPY[country.slug],image:`/api/v1/seed/country/${country.slug}.jpg`,
  }));
  return [JSON.stringify([...countries,...CITIES_034])];
 },
};
const afterSql:Record<string,Migration>={
 '015':importJournalTranslations,
};

async function migrationPlan(){
 const plan=new Map(dataMigrations);
 for(const file of await readdir(directory)){
  const version=/^(\d{3})_[\w-]+\.sql$/.exec(file)?.[1];
  if(!version)continue;
  if(plan.has(version))throw new Error(`Duplicate migration version ${version}`);
  plan.set(version,async client=>{
   await client.query(await read(file),await sqlParameters[version]?.());
   await afterSql[version]?.(client);
  });
 }
 return [...plan].sort(([a],[b])=>a.localeCompare(b));
}

export async function migrate():Promise<void> {
 const plan=await migrationPlan();
 const client=await pool.connect();
 try {
  await client.query('SELECT pg_advisory_lock(74821091)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const {rows}=await client.query<{version:string}>('SELECT version FROM schema_migrations');
  const applied=new Set(rows.map(row=>row.version));
  for(const [version,run] of plan){
   if(applied.has(version))continue;
   await client.query('BEGIN');
   try{
    await run(client);
    await client.query('INSERT INTO schema_migrations(version) VALUES($1)',[version]);
    await client.query('COMMIT');
   }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
   }
  }
 }finally{
  await client.query('SELECT pg_advisory_unlock(74821091)').catch(()=>{});
  client.release();
 }
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 migrate().then(()=>console.log('Database migrated')).catch(error=>{
  console.error(error);
  process.exitCode=1;
 }).finally(()=>pool.end());
}
