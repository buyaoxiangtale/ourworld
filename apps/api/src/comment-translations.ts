import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { textNeedsTranslation, translateText, TranslationError, type Locale } from '@yotrip/contracts';
import { config } from './config.js';
import { redis } from './infrastructure.js';
import { translateMpsChunk } from './tencent-translation.js';

const requestTimeoutMs = 25_000;
const leaseMs = 30_000;
const cacheSeconds = 30 * 24 * 60 * 60;
const releaseLease = "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end";

export async function translateCommentText(id: string, source: string, locale: Locale): Promise<string> {
  if (!textNeedsTranslation(source, locale)) return source;

  const revision = createHash('sha256').update(source).digest('hex');
  const key = `${config.stateNamespace}:comment-translation:mps:${id}:${locale}:${revision}`;
  const leaseKey = `${key}:lease`;
  const owner = randomUUID();
  const deadline = performance.now() + requestTimeoutMs;
  while (performance.now() < deadline) {
    const cached = await redis.get(key);
    if (cached !== null) return cached;
    if (await redis.set(leaseKey, owner, 'PX', leaseMs, 'NX')) {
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
