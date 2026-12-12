import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { PoolClient } from 'pg';
import { pool, transaction } from './db.js';
import { importJournalTranslations, journalCatalogue } from './journal-translations.js';

type Note = { title: string; body: string };
type Author = { id: string; city_id: string; avatar: string; image: string };
type Credit = { author: string; license: string };

export async function publishCityJournals(c: PoolClient, suppliedNotes?: Record<string, Note[]>) {
  const assets = new URL('../assets/', import.meta.url);
  const notes: Record<string, Note[]> = suppliedNotes ?? await journalCatalogue();
  const { places: credits }: { places: Record<string, Credit> } = JSON.parse(await readFile(new URL('photos/places.json', assets), 'utf8'));
  const { rows: authors } = await c.query<Author>(`
    SELECT u.id, p.id AS city_id, u.avatar, p.image
    FROM users u JOIN places p ON u.city_ids = ARRAY[p.id] AND p.kind = 'city'
    WHERE u.active AND u.role = 'user' AND u.email = u.id
      AND u.id ~ '^city-local-[a-f0-9]{32}-[1-5]$'
      AND p.id = ANY($1::text[])
    FOR SHARE OF u, p
  `, [Object.keys(notes).map(slug => `city-${slug}`)]);
  let inserted = 0;
  for (const author of authors) {
    const slug = author.city_id.replace(/^city-/, '');
    const slot = Number(author.id.slice(-1));
    const cityKey = createHash('sha256').update(author.city_id).digest('hex').slice(0, 32);
    const note = notes[slug]?.[slot - 1];
    const credit = credits[slug];
    if (author.id !== `city-local-${cityKey}-${slot}` || !note?.title || !note.body || !credit?.author || !credit.license ||
        author.image !== `/api/v1/seed/city/${slug}.jpg` || author.avatar !== `/city-locals/v1/${author.city_id}/${slot}.webp`) {
      throw new Error(`Journal, author or local media mismatch for ${author.city_id}, slot ${slot}`);
    }
    const images = slot === 1 || slot === 3 ? [author.image, author.avatar] : [author.avatar, author.image];
    // The stable post ID makes a rerun safe, including after an author edit or moderation.
    const key = createHash('sha256').update(author.id).digest('hex').slice(0, 32);
    const result = await c.query(`
      INSERT INTO posts(id,user_id,city_id,title,body,images)
      VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT (id) DO NOTHING
    `, [`city-journal-${key}`, author.id, author.city_id, note.title, note.body, JSON.stringify(images)]);
    inserted += result.rowCount ?? 0;
  }
  await importJournalTranslations(c);
  return { authors: authors.length, inserted, cities: new Set(authors.map(a => a.city_id)).size };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { console.log(await transaction(publishCityJournals)); }
  catch (error) { console.error(error instanceof Error ? error.message : 'City journal publication failed'); process.exitCode = 1; }
  finally { await pool.end(); }
}
