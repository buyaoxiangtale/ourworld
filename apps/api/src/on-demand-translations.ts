import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { journalProse, textNeedsTranslation, translateText, TranslationError, type StoryTranslation, type TranslationLocale } from '@yotrip/contracts';
import { config } from './config.js';
import { redis } from './infrastructure.js';
import { translateMpsChunk } from './tencent-translation.js';

const cacheSeconds = 30 * 24 * 60 * 60;
const releaseLease = "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end";

export const translateCommentText = (id: string, source: string, locale: TranslationLocale) =>
  translateCachedText(`comment-translation:mps:${id}`, source, locale, 25_000);

export async function translatePostText(id: string, source: StoryTranslation['source'], locale: TranslationLocale): Promise<StoryTranslation> {
  const prose = id.startsWith('city-journal-') ? journalProse(source.body) : source.body;
  const [title, body] = await Promise.all([
    translateCachedText(`post-translation:mps:${id}:title`, source.title, locale, 50_000),
    translateCachedText(`post-translation:mps:${id}:body`, prose, locale, 50_000),
  ]);
  return {source, title, body};
}

async function translateCachedText(namespace: string, source: string, locale: TranslationLocale, timeoutMs: number): Promise<string> {
  if (!textNeedsTranslation(source, locale)) return source;

  const revision = createHash('sha256').update(source).digest('hex');
  const key = `${config.stateNamespace}:${namespace}:${locale}:${revision}`;
  const leaseKey = `${key}:lease`;
  const owner = randomUUID();
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const cached = await redis.get(key);
    if (cached !== null) return cached;
    if (await redis.set(leaseKey, owner, 'PX', timeoutMs + 5_000, 'NX')) {
      try {
        const ready = await redis.get(key);
        if (ready !== null) return ready;
        const signal = AbortSignal.timeout(Math.max(1, Math.floor(deadline - performance.now())));
        const body = await translateText(source, locale, signal, translateMpsChunk);
        await redis.set(key, body, 'EX', cacheSeconds);
        return body;
      } finally {
        await redis.eval(releaseLease, 1, leaseKey, owner).catch(() => {});
      }
    }
    await sleep(150);
  }
  throw new TranslationError('timeout');
}
