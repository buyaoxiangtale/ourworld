import { cityPopularityOrder, type Place } from '@yotrip/contracts';
import { z } from 'zod';
import { one, query } from './db.js';
import { assert, parse } from './security.js';
import * as shapes from './shapes.js';

// Search prioritizes exact names and aliases. Browsing applies the country order
// before LIMIT/OFFSET, with a stable English name and ID fallback for new cities.
export async function listPlaces(q: Record<string, unknown>): Promise<{ items: Place[]; nextOffset: number | null }> {
  const tokens = typeof q.q === 'string' ? q.q.slice(0, 100).normalize('NFKC').toLowerCase().split(/[\s,]+/).filter(Boolean) : [];
  const search = tokens.join(' ');
  const limit = parse(z.coerce.number().int().min(1).max(250).default(250), q.limit);
  const offset = parse(z.coerce.number().int().min(0).max(1000000).default(0), q.offset);
  const kind = typeof q.kind === 'string' && ['country', 'city', 'attraction'].includes(q.kind) ? q.kind : null;
  const parentId = typeof q.parentId === 'string' ? q.parentId : null;
  const popularity = !search && parentId && (!kind || kind === 'city') ? cityPopularityOrder(parentId) : [];
  const rows = await query(search ? `
   SELECT p.*
   FROM places p
   LEFT JOIN places parent ON parent.id=p.parent_id
   CROSS JOIN LATERAL (
    SELECT lower(normalize(p.name->>'zh', NFKC)) AS zh,
           lower(normalize(p.name->>'en', NFKC)) AS en,
           ARRAY(SELECT lower(normalize(alias, NFKC)) FROM unnest(p.aliases) AS a(alias)) AS aliases,
           lower(normalize(concat_ws(' ',p.country,parent.name->>'zh',parent.name->>'en',array_to_string(parent.aliases,' ')), NFKC)) AS context
   ) AS terms
   WHERE ($2::text IS NULL OR p.kind=$2) AND ($3::text IS NULL OR p.parent_id=$3)
    AND NOT EXISTS (
     SELECT 1 FROM unnest($6::text[]) AS t(token)
     WHERE strpos(concat_ws(' ',terms.zh,terms.en,array_to_string(terms.aliases,' '),terms.context),token)=0
    )
   ORDER BY CASE
    WHEN $1 IN (terms.zh,terms.en) THEN 0
    WHEN $1=ANY(terms.aliases) THEN 1
    WHEN starts_with(terms.zh,$1) OR starts_with(terms.en,$1) THEN 2
    WHEN EXISTS (SELECT 1 FROM unnest(terms.aliases) AS a(alias) WHERE starts_with(alias,$1)) THEN 3
    WHEN strpos(concat_ws(' ',terms.zh,terms.en,array_to_string(terms.aliases,' ')),$1)>0 THEN 4
    ELSE 5
   END, CASE p.kind WHEN 'country' THEN 1 WHEN 'city' THEN 2 ELSE 3 END,p.name->>'en',p.id
   LIMIT $4 OFFSET $5
  `: `
   SELECT * FROM places WHERE ($1::text IS NULL OR kind=$1) AND ($2::text IS NULL OR parent_id=$2)
   ORDER BY CASE kind WHEN 'country' THEN 1 WHEN 'city' THEN 2 ELSE 3 END,
            array_position($5::text[],id) NULLS LAST,name->>'en',id
   LIMIT $3 OFFSET $4
  `, search ? [search, kind, parentId, limit + 1, offset, tokens] : [kind, parentId, limit + 1, offset, popularity]);
  return { items: rows.slice(0, limit).map(shapes.place), nextOffset: rows.length > limit ? offset + limit : null };
}

export async function getPlace(id: string): Promise<Place> {
  const row = await one('SELECT * FROM places WHERE id=$1', [id]);
  assert(row, 404, 'NOT_FOUND', 'Place not found');
  return shapes.placeDetails(row);
}
