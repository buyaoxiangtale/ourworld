import { journalCatalogue } from './journal-translations.js';
import { translateChunk, translateText, translateStory, matchJournalTranslation, TranslationError } from '@yotrip/contracts';
import type { Locale } from '@yotrip/contracts';
import { one, query } from './db.js';
import { demoDisplayCopy } from './demo-copy.js';

type Table = 'users' | 'posts';
type Job = {
  id:string; name:string; title:string; body:string; city_id:string; demo_source?:Locale; lease:string;
  translation_progress:Record<string,string>; translations:Partial<Record<Locale, unknown>>;
};
async function copyForJob(table: Table, job: Job, locale: Locale, signal: AbortSignal) {
  // Checkpoint each provider-sized part. Long notes can cross a daily quota,
  // network outage or worker restart without retranslating their first pages.
  const progress = new Map(Object.entries(job.translation_progress));
  const part:typeof translateChunk = async (text,target,abort) => {
    const cached = progress.get(text);
    if (cached !== undefined) return cached;
    const translated = await translateChunk(text,target,abort);
    const saved = await one(`UPDATE ${table} SET translation_progress=translation_progress || $3::jsonb
      WHERE id=$1 AND translate_after=$2::timestamptz RETURNING id`,[job.id,job.lease,JSON.stringify({[text]:translated})]);
    if (!saved) throw new Error('Translation revision changed');
    progress.set(text,translated);
    return translated;
  };
  if (table === 'users') {
    const {bio} = demoDisplayCopy({id:job.id, name:job.name, bio:job.body});
    return translateText(bio, locale, signal, part);
  }
  const story = {id:job.id, title:job.title, body:job.body, cityId:job.city_id};
  const seeded = job.id.startsWith('city-journal-');
  if (seeded) {
    const prepared = matchJournalTranslation(await journalCatalogue(), story, locale);
    if (prepared) return prepared;
  }
  return translateStory(story, locale, signal, seeded, part);
}

// The lease is also the revision token. Editing the original resets it in the
// same transaction, so an old or restarted worker cannot publish a stale copy.
export async function prepareNextTranslation(table:Table):Promise<'idle'|'done'|'quota'> {
  const eligible = table === 'users' ? "c.active AND c.bio <> ''" :
    'NOT c.hidden AND c.deleted_at IS NULL AND EXISTS (SELECT 1 FROM users u WHERE u.id=c.user_id AND u.active)';
  const fields = table === 'users' ? `c.name,c.bio AS body,
    CASE WHEN c.id ~ '^city-local-[a-f0-9]{32}-[1-5]$' AND c.email=c.id THEN
      (SELECT CASE WHEN p.country='China' AND p.id<>'city-hong-kong' THEN 'zh' ELSE 'en' END
       FROM places p WHERE c.city_ids=ARRAY[p.id] AND p.kind='city') END AS demo_source` : 'c.city_id,c.title,c.body';
  const job = await one<Job>(`
    WITH due AS (SELECT c.id FROM ${table} c WHERE ${eligible} AND c.translate_after<=now()
      ORDER BY (c.translations ? 'zh' AND c.translations ? 'en'),c.translate_after,c.id LIMIT 1 FOR UPDATE OF c SKIP LOCKED)
    UPDATE ${table} c SET translate_after=clock_timestamp()+interval '2 minutes' FROM due WHERE c.id=due.id
    RETURNING c.id,${fields},c.translations,c.translation_progress,c.translate_after::text AS lease`);
  if (!job) return 'idle';
  const locale = job.demo_source === 'en' ? 'zh' : job.demo_source === 'zh' ? 'en' : job.translations.zh === undefined ? 'zh' : 'en';
  try {
    const value = await copyForJob(table, job, locale, AbortSignal.timeout(90000));
    const complete = !!job.demo_source || job.translations[locale === 'zh' ? 'en' : 'zh'] !== undefined;
    await query(`UPDATE ${table} SET translations=translations || $3::jsonb,translation_progress='{}',
      translate_after=CASE WHEN $4::boolean THEN NULL ELSE now() END WHERE id=$1 AND translate_after=$2::timestamptz`,
      [job.id,job.lease,JSON.stringify(job.demo_source ? {[job.demo_source]:job.body,[locale]:value} : {[locale]:value}),complete]);
    return 'done';
  } catch (error) {
    const quota = error instanceof TranslationError && error.issue === 'quota';
    await query(`UPDATE ${table} SET translate_after=now()+$3::interval WHERE id=$1 AND translate_after=$2::timestamptz`,
      [job.id,job.lease,quota?'1 hour':'5 minutes']);
    if (quota) return 'quota';
    throw error;
  }
}

export function startTranslationWorker() {
  let stopped = false;
  const delay = (ms:number) => new Promise<void>(resolve => {timer=setTimeout(resolve,ms); wake=resolve;});
  let timer:ReturnType<typeof setTimeout> | undefined, wake:(()=>void) | undefined;
  const work = async (table:Table) => {
    try { return await prepareNextTranslation(table); }
    catch { console.error('Content translation deferred:',table); return 'idle'; }
  };
  const loop = (async () => {
    while (!stopped) {
      const results = await Promise.all([work('users'),work('posts')]);
      if (!stopped) await delay(results.includes('quota') ? 3600000 : results.includes('done') ? 50 : 3000);
    }
  })();
  return async () => { stopped=true; clearTimeout(timer); wake?.(); await loop; };
}
