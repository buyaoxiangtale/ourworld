import type { Locale, Post } from '@yotrip/contracts';
import catalogue from '../../../../../packages/contracts/assets/city-local-journals.json' with { type: 'json' };
import { matchJournalTranslation } from '@yotrip/contracts';

export function preparedStory(post: Pick<Post, 'id' | 'title' | 'body' | 'cityId'>, locale: Locale) {
  return matchJournalTranslation(catalogue, post, locale);
}
