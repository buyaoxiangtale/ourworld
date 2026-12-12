export const TRANSLATION_LOCALES = ['zh', 'en', 'zh-TW', 'es', 'fr', 'de'] as const;
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];

export const isTranslationLocale = (value: unknown): value is TranslationLocale =>
  TRANSLATION_LOCALES.some(locale => locale === value);
