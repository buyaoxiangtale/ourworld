import countries from '../../assets/place-thumbnails/countries.json';

const files = import.meta.glob<string>('../../assets/place-thumbnails/*.webp', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
});

export function placeThumbnail(source?: string): string | undefined {
  const match = source?.match(/^\/api\/v1\/seed\/(city|country)\/([a-z0-9-]+)\.jpg$/);
  if (!match) return;
  const [, kind, key] = match;
  const prefix = `${kind}-`;
  const id = key.startsWith(prefix) ? key.slice(prefix.length) : key;
  const slug = kind === 'city' ? id : (countries as Record<string, string>)[id];
  return files[`../../assets/place-thumbnails/${slug}.webp`];
}
