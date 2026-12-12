import { setTimeout as sleep } from 'node:timers/promises';
import { journalCatalogue } from './journal-translations.js';
import { translateText, translateStory, matchJournalTranslation, TranslationError } from '@yotrip/contracts';
import type { Locale } from '@yotrip/contracts';
import { one, query } from './db.js';
import { demoDisplayCopy } from './demo-copy.js';
import { MpsError, mpsConfigured, translateMpsChunk } from './tencent-translation.js';

type Table = 'users' | 'posts';
const retryDelay = {idle:3000, done:50, throttled:60_000, paused:3_600_000};
type TranslationResult = keyof typeof retryDelay;
type Job = {
  id:string; name:string; title:string; body:string; city_id:string; demo_source?:Locale; lease:string;
  translation_progress:Record<string,string>; translations:Partial<Record<Locale, unknown>>;
};

async function translateBioChunk(text: string, locale: Locale, signal: AbortSignal): Promise<string> {
  const query = new URLSearchParams({q:text, langpair:'autodetect|' + (locale === 'zh' ? 'zh-CN' : 'en')});
  let response: Response;
  try {
    response = await fetch('https://api.mymemory.translated.net/get?' + query, {signal, redirect:'error'});
  } catch {
    throw new TranslationError(signal.aborted ? 'timeout' : 'network');
  }
  if (response.status === 429) throw new TranslationError('quota');
  if (!response.ok) throw new TranslationError('service');
  const result = await response.json();
  const status = Number(result.responseStatus);
  if (status === 429 || result.quotaFinished === true) throw new TranslationError('quota');
  if (status === 403 && result.responseDetails === 'PLEASE SELECT TWO DISTINCT LANGUAGES') return text;
  const translated = result.responseData?.translatedText;
  if (status !== 200 || typeof translated !== 'string' || !translated.trim()) throw new TranslationError('service');
  return translated.trim();
}

async function copyForJob(table: Table, job: Job, locale: Locale, signal: AbortSignal) {
  // Checkpoint each provider-sized part. Long notes can cross a daily quota,
  // network outage or worker restart without retranslating their first pages.
  const progress = new Map(Object.entries(job.translation_progress));
  const translateChunk = table === 'users' ? translateBioChunk : translateMpsChunk;
  const part:typeof translateMpsChunk = async (text,_target,abort) => {
    const key = table === 'users' ? text : `mps:${locale}:${text}`;
    const cached = progress.get(key);
    if (cached !== undefined) return cached;
    const translated = await translateChunk(text,locale,abort);
    const saved = await one(`UPDATE ${table} SET translation_progress=translation_progress || $3::jsonb
      WHERE id=$1 AND translate_after=$2::timestamptz RETURNING id`,[job.id,job.lease,JSON.stringify({[key]:translated})]);
    if (!saved) throw new Error('Translation revision changed');
    progress.set(key,translated);
    return translated;
  };
  if (table === 'users') {
    const {bio} = demoDisplayCopy({id:job.id, name:job.name, bio:job.body});
    return translateText(bio, locale, signal, part, 500);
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
export async function prepareNextTranslation(table:Table):Promise<TranslationResult> {
  const eligible = table === 'users' ? "c.active AND c.bio <> ''" :
    'NOT c.hidden AND c.deleted_at IS NULL AND EXISTS (SELECT 1 FROM users u WHERE u.id=c.user_id AND u.active)';
  const fields = table === 'users' ? `c.name,c.bio AS body,
    CASE WHEN c.id ~ '^city-local-[a-f0-9]{32}-[1-5]$' AND c.email=c.id THEN
      (SELECT CASE WHEN p.country='China' AND p.id NOT IN ('city-hong-kong','city-macao') THEN 'zh' ELSE 'en' END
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
    const backoffSeconds = error instanceof MpsError ? error.backoffSeconds :
      error instanceof TranslationError && error.issue === 'quota' ? 3600 : 0;
    await query(`UPDATE ${table} SET translate_after=now()+$3::int*interval '1 second' WHERE id=$1 AND translate_after=$2::timestamptz`,
      [job.id,job.lease,backoffSeconds || 300]);
    if (backoffSeconds) {
      if (error instanceof MpsError) console.warn('MPS translation deferred:',error.code);
      return backoffSeconds >= 3600 ? 'paused' : 'throttled';
    }
    throw error;
  }
}

export function startTranslationWorker() {
  const stopping = new AbortController();
  const work = async (table:Table) => {
    while (!stopping.signal.aborted) {
      let result:TranslationResult = 'idle';
      try { result = await prepareNextTranslation(table); }
      catch { console.error('Content translation deferred:',table); }
      await sleep(retryDelay[result], undefined, {signal:stopping.signal}).catch(error => {
        if (!stopping.signal.aborted) throw error;
      });
    }
  };
  const tasks = [work('users')];
  if (mpsConfigured()) tasks.push(work('posts'));
  return async () => { stopping.abort(); await Promise.all(tasks); };
}
