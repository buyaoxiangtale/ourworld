import assert from 'node:assert/strict';
import test from 'node:test';
import {storyNeedsTranslation, textNeedsTranslation, translateStory, translateText, TranslationError} from '@yotrip/contracts';

test('new stories skip same-language translation before calling the provider', async () => {
  const signal = AbortSignal.timeout(1000);
  const mustNotTranslate = async () => assert.fail('same-language story reached the provider');
  for (const story of [
    {title: '巴黎旅行', body: '在 RER B 换乘 🚆'},
    {title: '香港', body: '去西貢睇風景同食海鮮'},
    {title: '新加坡', body: '夜景 🌙 https://example.com/marina-bay'},
  ]) {
    assert.equal(storyNeedsTranslation(story, 'zh'), false);
    assert.deepEqual(await translateStory(story, 'zh', signal, false, mustNotTranslate), story);
    assert.equal(storyNeedsTranslation(story, 'en'), true);
  }
  const english = {title: 'Rain in London', body: 'Hot tea by the river.'};
  assert.deepEqual(await translateStory(english, 'en', signal, false, mustNotTranslate), english);
  assert.equal(storyNeedsTranslation(english, 'zh'), true);
  for (const body of ['日本語', '東京駅で電車を待っていました。', '강변에서 사진을 찍었어요.']) {
    assert.equal(storyNeedsTranslation({title: '📷', body}, 'zh'), true);
  }
  const story = {title: '巴黎旅行', body: '在 RER B 换乘 🚆'};
  const translated = await translateStory(story, 'en', signal, false, async (text, locale) => {
    assert.equal(locale, 'en');
    return text === story.title ? 'A trip to Paris' : 'Changing trains on the RER B 🚆';
  });
  assert.deepEqual(translated, {title:'A trip to Paris', body:'Changing trains on the RER B 🚆'});
});

test('translates only the title and journal prose for legacy demo posts', async () => {
  const queries = [];
  const translate = async (text, locale) => {
    assert.equal(locale, 'zh');
    queries.push(text);
    return {Pier: '码头', Dawn: '清晨', Dusk: '黄昏'}[text];
  };
  const story = {title: 'Pier', body: 'Dawn\nDusk\n\nDemo journal · City photograph: A. Lee (CC BY-SA 3.0)'};
  const result = await translateStory(story, 'zh', new AbortController().signal, true, translate);
  assert.deepEqual(queries, ['Pier', 'Dawn', 'Dusk']);
  assert.deepEqual(result, {title: '码头', body: '清晨\n黄昏'});
  const ordinary = await translateStory(story, 'en', new AbortController().signal, false, async text => text);
  assert.deepEqual(ordinary, story);
});

test('long UTF-8 paragraphs fit the provider limit without losing characters or newlines', async () => {
  const parts = [];
  const translate = async text => {
    assert.ok(Buffer.byteLength(text) < 2000);
    assert.ok(text.isWellFormed());
    parts.push(text);
    return text;
  };
  const story = {title: '123', body: '海🌊'.repeat(700) + '\r\n\r\n' + 'word'.repeat(750)};
  assert.deepEqual(await translateStory(story, 'en', new AbortController().signal, false, translate), story);
  assert.ok(parts.length > 3);
  assert.ok(!parts.includes(story.title));
});

test('translation preserves spacing across chunk boundaries for each target script', async () => {
  const signal=new AbortController().signal;
  const source='我们去巴黎';
  assert.equal(textNeedsTranslation(source,'zh-TW'),true);
  assert.equal(textNeedsTranslation('👋','zh-TW'),false);
  for(const [locale,word] of [['en','part'],['es','parte'],['fr','partie'],['de','Teil']]){
    assert.equal(await translateText(source,locale,signal,async()=>word,6),`${word} ${word} ${word}`);
  }
  assert.equal(await translateText(source,'zh-TW',signal,async()=> '段',6),'段段段');
});

test('current and legacy demo journals show only the original or translated prose offline', async () => {
  const {preparedStory} = await import('../../apps/web/src/features/stories/preparedStory.ts');
  const {default: journals} = await import('../../packages/contracts/assets/city-local-journals.json', {with: {type: 'json'}});
  const {default: {places}} = await import('../../apps/api/assets/photos/places.json', {with: {type: 'json'}});
  for (const [slug, notes] of Object.entries(journals)) {
    for (const {title, body, translation} of notes) {
      const target = translation.locale;
      const source = target === 'zh' ? 'en' : 'zh';
      const caption = source === 'en' ? 'Demo journal · City photograph' : '演示手记 · 城市摄影';
      const {author, license} = places[slug];
      const post = {id: 'city-journal-example', cityId: 'city-' + slug, title, body: `${body}\n\n${caption}: ${author} (${license})`};
      const result = preparedStory(post, target);
      assert.equal(result.title, translation.title);
      assert.equal(result.body, translation.body);
      assert.deepEqual(preparedStory(post, source), {title, body});
      assert.deepEqual(preparedStory({...post, body}, target), result);
      assert.equal(preparedStory({...post, body: 'Edited by the author'}, target), null);
      assert.equal(preparedStory({...post, id: 'ordinary-post'}, target), null);
    }
  }
});

test('a provider failure rejects the whole translated story', async () => {
  for (const issue of ['network','quota','timeout']) {
    const translate = async text => {
      if (text === 'Dusk') throw new TranslationError(issue);
      return '码头';
    };
    await assert.rejects(translateStory({title:'Pier',body:'Dusk'},'zh',new AbortController().signal,false,translate),{issue});
  }
});
