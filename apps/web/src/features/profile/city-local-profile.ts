import type {Locale, User} from '@yotrip/contracts';

// The place catalogue groups Hong Kong and mainland cities under the same country.
const mainlandCities = new Set(['city-beijing', 'city-chengdu', 'city-hangzhou', 'city-shanghai', 'city-xian']);

export function cityLocalProfileLanguage(user: User): Locale | undefined {
  if (!/^city-local-[a-f0-9]{32}-[1-5]$/.test(user.id)) return undefined;
  if (user.bio.startsWith('我的城市是')) return 'zh';
  if (user.bio.startsWith('I live in ')) return 'en';
  return mainlandCities.has(user.cityIds[0]) ? 'zh' : 'en';
}

export function cityLocalProfileBio(bio: string, language?: Locale) {
  if (!language) return bio;

  const pair = bio.match(/^(演示账号[^\r\n]+)\r?\n((?:Demo account|Fictional demo local) in .+)$/);
  const originalBio = pair ? pair[language === 'zh' ? 1 : 2].trim() : bio;
  // Both the chat header and the profile identify the demo account separately.
  return language === 'zh'
    ? originalBio.replace(/^演示账号(?:，非真实用户)?。\s*/, '')
    : originalBio.replace(/^(?:Demo account|Fictional demo local) in /, 'I live in ');
}
