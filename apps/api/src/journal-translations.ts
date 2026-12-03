import { readFile } from 'node:fs/promises';
import type { PoolClient } from 'pg';
import { matchJournalTranslation, type JournalEntry } from '@yotrip/contracts';

let catalogue: Promise<Record<string, JournalEntry[]>> | undefined;
export async function journalCatalogue() {
  catalogue ??= readFile(new URL('../../../packages/contracts/assets/city-local-journals.json', import.meta.url),'utf8')
    .then(JSON.parse).catch(error => { catalogue = undefined; throw error; });
  return await catalogue!;
}

export async function importJournalTranslations(c:PoolClient) {
  const notes = await journalCatalogue();
  const {rows} = await c.query<{id:string;cityId:string;title:string;body:string}>(`
    SELECT id,city_id AS "cityId",title,body FROM posts WHERE id LIKE 'city-journal-%'
      AND translate_after IS NOT NULL AND deleted_at IS NULL AND NOT hidden FOR UPDATE`);
  const ready = rows.flatMap(post => {
    const zh = matchJournalTranslation(notes,post,'zh'), en = matchJournalTranslation(notes,post,'en');
    return zh && en ? [{id:post.id,translations:{zh,en}}] : [];
  });
  if (ready.length) await c.query(`UPDATE posts p SET translations=r.translations, translate_after=NULL
    FROM jsonb_to_recordset($1::jsonb) AS r(id text,translations jsonb) WHERE p.id=r.id`,[JSON.stringify(ready)]);
}
