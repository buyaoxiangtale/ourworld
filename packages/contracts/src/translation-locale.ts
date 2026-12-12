export const TRANSLATION_LOCALES = ['zh', 'en', 'zh-TW', 'es', 'fr', 'de'] as const;
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];

export const isTranslationLocale = (value: unknown): value is TranslationLocale =>
  TRANSLATION_LOCALES.some(locale => locale === value);

export function resolveInterfaceLocale(saved: string | null, preferredLanguage: string): TranslationLocale {
  if (isTranslationLocale(saved)) return saved;
  const [language, ...parts] = preferredLanguage.toLowerCase().replaceAll('_', '-').split('-');
  if (language === 'zh') {
    if (parts[0] === 'hans') return 'zh';
    if (parts[0] === 'hant' || ['tw','hk','mo'].includes(parts[0])) return 'zh-TW';
    return 'zh';
  }
  return isTranslationLocale(language) ? language : 'en';
}

// The place catalogue and precomputed biographies contain only Chinese and English.
export const contentLocale = (language: TranslationLocale): 'zh' | 'en' =>
  language === 'zh' || language === 'zh-TW' ? 'zh' : 'en';
