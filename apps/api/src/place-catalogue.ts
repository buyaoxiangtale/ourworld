import catalogue from './place-catalogue.json' with {type: 'json'};
import { COUNTRY_COPY } from './country-copy.js';
import { CITY_COPY } from './city-copy.js';

export const COUNTRIES = catalogue.countries.map(({slug, zh, en, lat, lng, aliases, photoCity}) => ({
  id: `country-${slug}`, slug, kind: 'country' as const, name: {zh, en}, country: en,
  lat, lng, aliases: [...new Set([zh, en, ...aliases])], photoCity,
  image: `/api/v1/seed/country/${slug}.svg`,
  description: {
    zh: `${COUNTRY_COPY[slug].zh}\n\n配图为应用内原创地标插画，非实景照片。`,
    en: `${COUNTRY_COPY[slug].en}\n\nThe image is an original landmark illustration, not a photograph.`,
  },
}));

const countriesBySlug = new Map(COUNTRIES.map(country => [country.slug, country]));

export const CITIES = catalogue.cities.map(({slug, zh, en, country, lat, lng, aliases, batch}) => {
  const parent = countriesBySlug.get(country);
  if (!parent) throw new Error(`Missing country for ${slug}`);
  const id = `city-${slug}`;
  const format = batch === 'base' ? 'svg' : 'jpg';
  return {
    id, slug, batch, kind: 'city' as const, parentId: parent.id, country: parent.country,
    name: {zh, en}, lat, lng, aliases, description: CITY_COPY[id],
    image: `/api/v1/seed/city/${slug}.${format}`,
  };
});

// Keep fixture order stable. New places must not reassign existing sample accounts and posts.
export const BASE_CITIES = CITIES.filter(city => city.batch === 'base');
export const CITIES_034 = CITIES.filter(city => city.batch === '034');
