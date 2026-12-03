import type {Locale, ProfileBlock, User} from '@yotrip/contracts';

// The place catalogue groups Hong Kong and mainland cities under the same country.
const mainlandCities = new Set(['city-beijing', 'city-chengdu', 'city-hangzhou', 'city-shanghai', 'city-xian']);

export function cityLocalProfileLanguage(user: User): Locale | undefined {
  if (!/^city-local-[a-f0-9]{32}-[1-5]$/.test(user.id)) return undefined;
  if (user.bio.startsWith('我的城市是')) return 'zh';
  if (user.bio.startsWith('I live in ')) return 'en';
  return mainlandCities.has(user.cityIds[0]) ? 'zh' : 'en';
}

export function cityLocalProfileText(bio: string, blocks: ProfileBlock[], language?: Locale) {
  if (!language) return {bio, blocks, hasTranslation: false};

  // Older publications can still contain the two-line biography and paired prompts.
  // Each field has its own separator in the seed format.
  let hasTranslation = false;
  function select(text: string, format: RegExp) {
    const pair = text.match(format);
    if (!pair) return text;
    hasTranslation = true;
    return pair[language === 'zh' ? 1 : 2].trim();
  }

  const originalBio = select(bio, /^(演示账号[^\r\n]+)\r?\n((?:Demo account|Fictional demo local) in .+)$/);
  // Both the chat header and the profile identify the demo account separately.
  const localizedBio = language === 'zh'
    ? originalBio.replace(/^演示账号(?:，非真实用户)?。\s*/, '')
    : originalBio.replace(/^(?:Demo account|Fictional demo local) in /, 'I live in ');
  const localizedBlocks = blocks.map(block => {
    if (block.type !== 'prompts' || !block.prompts?.length) return block;
    return {...block, prompts: block.prompts.map(prompt => ({
      question: select(prompt.question, /^(.+?)\s+\/\s+(.+)$/),
      answer: select(prompt.answer, /^(.+[。！？])\s+([A-Za-z].*)$/),
    }))};
  });
  return {bio: localizedBio, blocks: localizedBlocks, hasTranslation};
}
