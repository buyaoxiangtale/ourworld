import type { PoolClient } from 'pg';
import { BASE_CITIES, COUNTRIES, CITIES } from './place-catalogue.js';

type CountryFields = {description?: Record<string, string>; image?: string; aliases?: string[]};

/** Replace only blank fields and known seed templates. Preserve edited translations and uploads. */
export function countryEnrichmentPatch(existing: CountryFields, target: typeof COUNTRIES[number]) {
  const current = existing.description ?? {};
  const zh = !current.zh || current.zh === `从${target.name.zh}开始探索世界` ? target.description.zh : current.zh;
  const en = !current.en || current.en === `Explore ${target.name.en} with local people` ? target.description.en : current.en;
  return {
    description: {...current, zh, en},
    image: existing.image || target.image,
    aliases: [...new Set([...(existing.aliases ?? []), ...target.aliases])],
  };
}

export async function seedCatalogue(c: PoolClient) {
  const changed = {countries: 0, updatedCountries: 0, cities: 0};
  for (const country of COUNTRIES) {
    const inserted = await c.query(
      `INSERT INTO places(id,kind,country,name,lat,lng,description,image,aliases)
       VALUES($1,'country',$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING`,
      [country.id, country.country, country.name, country.lat, country.lng, country.description, country.image, country.aliases],
    );
    if (inserted.rowCount) {
      changed.countries++;
      continue;
    }
    const row = (await c.query('SELECT * FROM places WHERE id=$1 FOR UPDATE', [country.id])).rows[0];
    if (row?.kind !== 'country') continue;
    const patch = countryEnrichmentPatch(row, country);
    if (row.description?.zh === patch.description.zh && row.description?.en === patch.description.en &&
        row.image === patch.image && JSON.stringify(row.aliases) === JSON.stringify(patch.aliases)) continue;
    await c.query('UPDATE places SET description=$2,image=$3,aliases=$4 WHERE id=$1',
      [country.id, patch.description, patch.image, patch.aliases]);
    changed.updatedCountries++;
  }
  for (const city of CITIES) {
    const inserted = await c.query(
      `INSERT INTO places(id,kind,parent_id,country,name,lat,lng,description,image,aliases)
       VALUES($1,'city',$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING`,
      [city.id, city.parentId, city.country, city.name, city.lat, city.lng, city.description, city.image, city.aliases],
    );
    changed.cities += inserted.rowCount ?? 0;
  }
  return changed;
}

const labels = [
  ['老城漫步', 'Old Town Walk'], ['当地市集', 'Local Market'],
  ['河畔日落', 'Riverside Sunset'], ['城市博物馆', 'City Museum'],
];
const landmarks: Record<string, {id:string; zh:string; en:string; lat:number; lng:number; aliases:string[]}> = {
  // https://www.wikidata.org/wiki/Q243
  paris: {id:'attraction-eiffel-tower', zh:'埃菲尔铁塔', en:'Eiffel Tower', lat:48.858296, lng:2.294479, aliases:['铁塔','Tour Eiffel']},
  // https://whc.unesco.org/document/216747 (Badaling)
  beijing: {id:'attraction-great-wall', zh:'八达岭长城', en:'Badaling Great Wall', lat:40.35, lng:116.017, aliases:['长城','万里长城','Great Wall']},
};

/** Return the original fixture paths for normalizing legacy local URLs without touching uploads. */
export async function seedAttractions(c: PoolClient) {
  const images = new Map<string, string>();
  const description = {zh:'示例地点，具体体验请与当地人沟通。', en:'Illustrative place. Discuss your experience with a local.'};
  for (const city of BASE_CITIES) {
    images.set(city.id, city.image);
    for (const [i, [zh, en]] of labels.entries()) {
      const landmark = i === 0 ? landmarks[city.slug] : undefined;
      const offset = (i - 1) * 0.015;
      const id = landmark?.id ?? `attraction-${city.slug}-${i}`;
      const name = {zh: landmark?.zh ?? `${city.name.zh} · ${zh}`, en: landmark?.en ?? `${city.name.en} · ${en}`};
      await c.query(
        `INSERT INTO places(id,kind,parent_id,country,name,lat,lng,description,image,aliases)
         VALUES($1,'attraction',$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING`,
        [id, city.id, city.country, name, landmark?.lat ?? city.lat + offset, landmark?.lng ?? city.lng + offset,
          description, city.image, landmark?.aliases ?? []],
      );
      images.set(id, city.image);
    }
  }
  return images;
}
