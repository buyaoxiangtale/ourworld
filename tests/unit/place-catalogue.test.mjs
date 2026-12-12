import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import test from 'node:test';
import catalogue from '../../apps/api/src/place-catalogue.json' with {type:'json'};
import photos from '../../apps/api/assets/photos/places.json' with {type:'json'};
import covers from '../../apps/api/assets/photos/city-covers.json' with {type:'json'};
import countries from '../../apps/web/src/assets/place-thumbnails/countries.json' with {type:'json'};
import boundaries from '../../apps/web/src/features/explore/city-boundary-index.json' with {type:'json'};

const web = new URL('../../apps/web/', import.meta.url);
const slugs = catalogue.cities.map(city => city.slug);

test('city and country search thumbnails agree with the catalogue and attributed photos', async () => {
  const representatives = Object.fromEntries(catalogue.countries.map(c => [c.slug, c.photoCity]));
  assert.deepEqual(countries, representatives);
  assert.deepEqual(photos.countries, representatives);
  assert.deepEqual(Object.keys(photos.places).sort(), [...slugs].sort());
  assert.deepEqual(Object.keys(covers).sort(), [...slugs].sort());
  for (const slug of slugs) {
    for (const folder of ['', 'city-covers/']) {
      const image = new URL(`src/assets/place-thumbnails/${folder}${slug}.webp`, web);
      assert((await stat(image)).size > 0, image.pathname);
    }
  }
});

test('each city has an attributed map boundary with a matching search extent', async () => {
  assert.deepEqual(Object.keys(boundaries).sort(), slugs.map(slug => 'city-' + slug).sort());
  for (const {slug, lat, lng} of catalogue.cities) {
    const entry = boundaries['city-' + slug];
    assert.equal(entry.slug, slug);
    assert(entry.west <= lng && lng <= entry.east && entry.south <= lat && lat <= entry.north, slug);
    const path = new URL(`public/city-boundaries/${slug}.geojson`, web);
    const {geometry, properties} = JSON.parse(await readFile(path, 'utf8'));
    assert(['Polygon', 'MultiPolygon'].includes(geometry.type) && geometry.coordinates.length, slug);
    assert(properties.source && properties.license && properties.sourceUrl && properties.licenseUrl, slug);
  }
});
