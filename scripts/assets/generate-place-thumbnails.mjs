import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const source = new URL('../../apps/api/assets/photos/', import.meta.url);
const output = new URL('../../apps/web/src/assets/place-thumbnails/', import.meta.url);
const { places, countries } = JSON.parse(await readFile(new URL('places.json', source), 'utf8'));
const cityCovers = JSON.parse(await readFile(new URL('city-covers.json', source), 'utf8'));

await mkdir(output, { recursive: true });
const writeThumbnail = (image, path) =>
  sharp(image).autoOrient().resize(171, 186, { fit: 'cover' }).webp({ quality: 76 })
    .toFile(fileURLToPath(new URL(path, output)));
for (const [slug, photo] of Object.entries(places)) {
  const image = await readFile(new URL(`places/${photo.file}`, source));
  // The 57 × 62 CSS pixel thumbnail needs a 3× variant for phone displays.
  await writeThumbnail(image, `${slug}.webp`);
}
await mkdir(new URL('city-covers/', output), { recursive: true });
for (const slug of Object.keys(cityCovers)) {
  const image = await readFile(new URL(`cities/${slug}.jpg`, source));
  await writeThumbnail(image, `city-covers/${slug}.webp`);
}
await writeFile(new URL('countries.json', output), JSON.stringify(countries, null, 2) + '\n');
console.log(`Generated ${Object.keys(places).length} place thumbnails and ${Object.keys(cityCovers).length} new city thumbnails.`);
