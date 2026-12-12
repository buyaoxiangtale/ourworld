import assert from 'node:assert/strict';
import catalogue from '../../apps/api/src/place-catalogue.json' with {type:'json'};
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:8188/api/v1';
const checks = [];
async function json(path, options = {}) {
 const response = await fetch(base + path, { ...options, signal: AbortSignal.timeout(20000) });
 const body = await response.json();
 assert(response.ok, `${path}: ${response.status} ${body.code || ''}`);
 return body;
}
try {
 const countries = (await json('/places?kind=country')).items;
 const cities = (await json('/places?kind=city')).items;
 const countryIds = new Set(countries.map(place => place.id));
 const cityParents = new Map(cities.map(place => [place.id, place.parentId]));
 for (const {slug} of catalogue.countries) assert(countryIds.has('country-' + slug), slug);
 for (const {slug, country} of catalogue.cities) assert.equal(cityParents.get('city-' + slug), 'country-' + country, slug);
 checks.push(`${catalogue.cities.length} bundled cities belong to the expected countries`);
 const photos = new Set();
 const catalogOrigin = new URL(base).origin;
 for (const country of countries) {
  assert(country.description.zh.length > 120 && country.description.en.length > 200, country.id + ' needs distinct bilingual content');
  const detail = await json('/places/' + encodeURIComponent(country.id));
  assert.match(detail.image, /^\/api\/v1\/seed\/country-cover\/[a-z-]+\.jpg$/);
  assert.notEqual(detail.image, country.image, country.id + ' needs a dedicated detail photo');
  const credit = detail.imageCredit;
  assert(credit?.title.zh && credit.title.en && credit.author && credit.license, country.id + ' needs photo credits');
  assert.equal(new URL(credit.source).protocol, 'https:');
  assert.equal(new URL(credit.licenseUrl).protocol, 'https:');
  const image = await fetch(new URL(detail.image, catalogOrigin), {signal: AbortSignal.timeout(20000)});
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  const bytes = new Uint8Array(await image.arrayBuffer());
  assert(image.ok && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255, country.id + ' JPEG must load');
  photos.add(createHash('sha256').update(bytes).digest('hex'));
 }
 assert.equal(photos.size, countries.length, 'Country detail photos must differ');
 checks.push(`${countries.length} countries have bilingual introductions and distinct JPEGs with source credits`);
 const guides = ['paris', 'tokyo', 'shanghai', 'lisbon', 'rio'];
 for (const slug of guides) {
  const profile = await json('/users/demo-guide-' + slug);
  assert.equal(profile.user.providerStatus, 'approved');
  assert(profile.user.cityIds.length && profile.user.tags.length && profile.user.quote);
  assert(profile.layout && profile.packages.length, 'Guide needs a published layout and a service');
 }
 checks.push('Five guide examples have real public profiles, service cities, tags, quotations and services');
 for (const slug of ['lin', 'anna', 'oliver']) {
  const profile = await json('/users/demo-traveler-' + slug);
  assert.equal(profile.user.providerStatus, 'none');
  assert(profile.layout && profile.posts.length, 'Traveller needs a published profile and journal');
 }
 checks.push('Three traveller examples have published profiles and journals, without provider approval');
 const session = await json('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'traveler@yotrip.test', password: process.env.DEMO_PASSWORD || 'YoTrip2026!' }) });
 const draft = await json('/profile/draft', { headers: { Authorization: 'Bearer ' + session.accessToken } });
 // Only probe job creation on an isolated server explicitly started without a model.
 if (process.env.TEST_EXPECT_UNCONFIGURED_MODEL === 'true') {
  const response = await fetch(base + '/profile/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.accessToken }, body: JSON.stringify({ prompt: '照片放最上面，城市和特长各半行', baseRevision: draft.revision }) });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.code, 'MODEL_NOT_CONFIGURED');
  checks.push('Unconfigured Agent returns an explicit model configuration error');
 }
 mkdirSync('artifacts', { recursive: true });
 writeFileSync('artifacts/catalog-smoke-report.json', JSON.stringify({ passed: true, base, checks }, null, 2));
 console.log(JSON.stringify({ passed: true, checks }, null, 2));
} catch (error) {
 mkdirSync('artifacts', { recursive: true });
 writeFileSync('artifacts/catalog-smoke-report.json', JSON.stringify({ passed: false, base, checks, error: error.message }, null, 2));
 throw error;
}
