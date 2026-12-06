import sharp from 'sharp';
import {BoundedLruCache} from './seed-assets.js';

const sizes = {cover: 480, detail: 1080} as const;
export type ImagePreviewSize = keyof typeof sizes;
type Preview = {body: Buffer; mime: string};

const cache = new BoundedLruCache<Preview>(96);
const pending = new Map<string, Promise<Preview>>();

export function imagePreviewSize(value: unknown): ImagePreviewSize | undefined {
 return value === 'cover' || value === 'detail' ? value : undefined;
}

export function imagePreviewUrl(image: string, publicBase: string, size: ImagePreviewSize): string | undefined {
 try {
  const base = new URL(publicBase);
  const url = new URL(image, base);
  if (url.origin !== base.origin || url.search || url.hash) return;
  if (/^\/api\/v1\/(?:media|uploads)\/[0-9a-f-]{36}$/i.test(url.pathname) ||
   /^\/api\/v1\/seed\/(?:avatar|city|country|city-cover|country-cover)\/[a-z0-9-]+\.jpg$/.test(url.pathname)) {
   return `${url.pathname}?preview=${size}`;
  }
 } catch { /* Older content can contain invalid image URLs. */ }
}

export function storyImagePreviews(images: string[], publicBase: string) {
 const details = images.map(image => imagePreviewUrl(image, publicBase, 'detail') ?? null);
 if (!details.some(Boolean)) return undefined;
 return {
  cover: images[0] ? imagePreviewUrl(images[0], publicBase, 'cover') : undefined,
  details,
 };
}

export async function makeImagePreview(key: string, size: ImagePreviewSize, mime: string, load: () => Promise<Buffer>): Promise<Preview | undefined> {
 const cacheKey = `${size}:${key}`;
 const cached = cache.get(cacheKey);
 if (cached) return cached;
 const existing = pending.get(cacheKey);
 if (existing) return existing;
 // Bound cold requests before reading originals into memory.
 if (pending.size >= 8) return undefined;
 const conversion = (async () => {
  const original = await load();
  let result = {body: original, mime};
  try {
   const edge = sizes[size];
   const body = await sharp(original, {limitInputPixels: 50_000_000})
    .rotate().resize(edge, edge, {fit: 'inside', withoutEnlargement: true})
    .webp({quality: size === 'cover' ? 77 : 82}).toBuffer();
   if (body.length < original.length) result = {body, mime: 'image/webp'};
  } catch { /* The original remains available if a preview cannot be encoded. */ }
  if (result.body.length <= 512 * 1024) cache.set(cacheKey, result);
  return result;
 })();
 pending.set(cacheKey, conversion);
 try { return await conversion; }
 finally { pending.delete(cacheKey); }
}
