import { detectAll } from 'tinyld/light';
import type { Locale } from './index.js';

type StoryText = { title: string; body: string };
const encoder = new TextEncoder();

export type TranslationIssue = 'network' | 'quota' | 'timeout' | 'service';
export class TranslationError extends Error {
  readonly issue: TranslationIssue;
  constructor(issue: TranslationIssue) { super(issue); this.issue = issue; }
}

export function textNeedsTranslation(source: string, locale: Locale) {
  const text = source.replace(/(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/[\p{Variation_Selector}\u20E3]/gu, '')
    .replace(/[^\p{L}\p{M}'’]+/gu, ' ').trim();
  const letters = text.replace(/[^\p{L}]/gu, '');
  if (!letters) return false;

  if (locale === 'zh' && /^[\p{Script=Han}\p{Script=Latin}]+$/u.test(letters)) {
    const han = text.replace(/[^\p{Script=Han}]+/gu, ' ').trim();
    const hanCount = [...han.replaceAll(' ', '')].length;
    // Foreign names and transit codes can skew the ranking of Chinese text.
    // Check the Han text on its own to retain translations for recognizable Japanese.
    if (hanCount * 2 >= [...letters].length) return detectAll(han)[0]?.lang === 'ja';
  }

  if (locale === 'en') {
    if (!/^\p{Script=Latin}+$/u.test(letters)) return true;
    // Common short reactions can be too short for language detection.
    if (/^(?:amazing|awesome|beautiful|cool|great|hello|hey|hi|nice|thanks|wonderful|wow|looks great|nice photo|so beautiful)$/i.test(text)) return false;
  }
  const [best, next] = detectAll(text);
  return best?.lang !== locale || best.accuracy <= (next?.accuracy ?? 0) * 1.2;
}

export function storyNeedsTranslation(story: StoryText, locale: Locale) {
  return textNeedsTranslation(story.title + '\n' + story.body, locale);
}

function journalProse(body: string) {
  return body.replace(/\n\n(?:Demo journal · City photograph|演示手记 · 城市摄影): [^\r\n]+(?:\r?\nderivative work: [^\r\n]+)?$/u, '');
}

// MyMemory accepts up to 500 UTF-8 bytes per query. Prefer the last sentence
// or word boundary that fits, including when the text has no spaces.
function* chunks(line: string) {
  let start = 0;
  while (start < line.length) {
    let end = start, bytes = 0, sentenceEnd = start, wordEnd = start;
    for (const char of line.slice(start)) {
      bytes += encoder.encode(char).length;
      if (bytes > 500) break;
      end += char.length;
      if (/[.!?。！？]/u.test(char)) sentenceEnd = end;
      if (/\s/u.test(char)) wordEnd = end;
    }
    const boundary = Math.max(sentenceEnd, wordEnd);
    const next = end < line.length && boundary > start ? boundary : end;
    yield line.slice(start, next);
    start = next;
  }
}

export async function translateChunk(text: string, locale: Locale, signal: AbortSignal) {
  if (!/\p{L}/u.test(text)) return text;
  const query = new URLSearchParams({ q: text, langpair: 'autodetect|' + (locale === 'zh' ? 'zh-CN' : 'en') });
  let response: Response;
  try {
    response = await fetch('https://api.mymemory.translated.net/get?' + query, {
      signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new TranslationError(signal.aborted ? 'timeout' : 'network');
  }
  if (response.status === 429) throw new TranslationError('quota');
  if (!response.ok) throw new TranslationError('service');
  const result = await response.json();
  if (Number(result.responseStatus) === 429 || result.quotaFinished === true) throw new TranslationError('quota');
  if (Number(result.responseStatus) === 403 && result.responseDetails === 'PLEASE SELECT TWO DISTINCT LANGUAGES') return text;
  const translated = result.responseData?.translatedText;
  if (Number(result.responseStatus) !== 200 || typeof translated !== 'string' || !translated.trim()) {
    throw new TranslationError('service');
  }
  return translated.trim();
}

export async function translateText(text: string, locale: Locale, signal: AbortSignal, part = translateChunk) {
  const output: string[] = [];
  for (const line of text.split(/(\r\n|[\r\n])/u)) {
    let previous = '';
    let previousChanged = false;
    for (const chunk of chunks(line)) {
      const core = chunk.trim();
      if (!core) { output.push(chunk); continue; }
      const translated = await part(core, locale, signal);
      const offset = chunk.indexOf(core);
      const piece = chunk.slice(0, offset) + translated + chunk.slice(offset + core.length);
      if (locale === 'en' && (previousChanged || translated !== core) && previous && !/\s$/u.test(previous) && /^\p{L}/u.test(piece)) output.push(' ');
      output.push(piece);
      previous = piece;
      previousChanged = translated !== core;
    }
  }
  return output.join('');
}

export async function translateStory(story: StoryText, locale: Locale, signal: AbortSignal, seeded: boolean, part = translateChunk): Promise<StoryText> {
  if (!seeded && !storyNeedsTranslation(story, locale)) return { title: story.title, body: story.body };
  const body = seeded ? journalProse(story.body) : story.body;
  const title = await translateText(story.title, locale, signal, part);
  return { title, body: await translateText(body, locale, signal, part) };
}

export type JournalEntry = StoryText & { translation: StoryText & { locale: string } };

export function matchJournalTranslation(cities: Record<string, JournalEntry[]>, post: StoryText & {id:string;cityId:string}, locale: Locale): StoryText | null {
  if (!post.id.startsWith('city-journal-')) return null;
  const body = journalProse(post.body);
  const slug = post.cityId.replace(/^city-/, '');
  if (!Object.hasOwn(cities, slug)) return null;
  const note = cities[slug].find(note => note.title === post.title && note.body === body);
  if (!note) return null;
  if (note.translation.locale !== locale) return { title: post.title, body };
  return { title: note.translation.title, body: note.translation.body };
}
