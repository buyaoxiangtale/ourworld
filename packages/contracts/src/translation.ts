import { detectAll } from 'tinyld/light';
import type { Locale } from './index.js';
import type { TranslationLocale } from './translation-locale.js';

type StoryText = { title: string; body: string };
const encoder = new TextEncoder();

export type StoryTranslation = StoryText & {source: StoryText};

export type TranslationIssue = 'network' | 'quota' | 'timeout' | 'service';
export class TranslationError extends Error {
  readonly issue: TranslationIssue;
  constructor(issue: TranslationIssue) { super(issue); this.issue = issue; }
}

export function textNeedsTranslation(source: string, locale: TranslationLocale) {
  const text = source.replace(/(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/[\p{Variation_Selector}\u20E3]/gu, '')
    .replace(/[^\p{L}\p{M}'’]+/gu, ' ').trim();
  const letters = text.replace(/[^\p{L}]/gu, '');
  if (!letters) return false;

  // The detector identifies Chinese without distinguishing its writing systems.
  if (locale === 'zh-TW') return true;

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
    if (/^(?:hello|hey|hi|ok(?:ay)?|perfect|thanks|wow)$/i.test(text)) return false;
    if (/^(?:(?:looks|really|so|very) )?(?:amazing|awesome|beautiful|cool|great|lovely|nice|pretty|wonderful)(?: (?:city|photos?|place|shot|view))?$/i.test(text)) return false;
  }
  const [best, next] = detectAll(text);
  return best?.lang !== locale || best.accuracy <= (next?.accuracy ?? 0) * 1.2;
}

export function storyNeedsTranslation(story: StoryText, locale: TranslationLocale) {
  return textNeedsTranslation(story.title + '\n' + story.body, locale);
}

export function journalProse(body: string) {
  return body.replace(/\n\n(?:Demo journal · City photograph|演示手记 · 城市摄影): [^\r\n]+(?:\r?\nderivative work: [^\r\n]+)?$/u, '');
}

function* chunks(line: string, maxBytes: number) {
  let start = 0;
  while (start < line.length) {
    let end = start, bytes = 0, sentenceEnd = start, wordEnd = start;
    for (const char of line.slice(start)) {
      bytes += encoder.encode(char).length;
      if (bytes > maxBytes) break;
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

type TranslatePart = (text: string, locale: TranslationLocale, signal: AbortSignal) => Promise<string>;

export async function translateText(text: string, locale: TranslationLocale, signal: AbortSignal, part: TranslatePart, maxBytes = 1999) {
  const output: string[] = [];
  const spaceBetweenWords = locale !== 'zh' && locale !== 'zh-TW';
  for (const line of text.split(/(\r\n|[\r\n])/u)) {
    let previous = '';
    let previousChanged = false;
    for (const chunk of chunks(line, maxBytes)) {
      const core = chunk.trim();
      if (!core) { output.push(chunk); continue; }
      const translated = /\p{L}/u.test(core) ? await part(core, locale, signal) : core;
      const offset = chunk.indexOf(core);
      const piece = chunk.slice(0, offset) + translated + chunk.slice(offset + core.length);
      if (spaceBetweenWords && (previousChanged || translated !== core) && previous && !/\s$/u.test(previous) && /^\p{L}/u.test(piece)) output.push(' ');
      output.push(piece);
      previous = piece;
      previousChanged = translated !== core;
    }
  }
  return output.join('');
}

export async function translateStory(story: StoryText, locale: TranslationLocale, signal: AbortSignal, seeded: boolean, part: TranslatePart): Promise<StoryText> {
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
