import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {placeSearchQuery,placeText,resolveInterfaceLocale,TRANSLATION_LOCALES} from '@yotrip/contracts';
import {interfaceNames,languageTags,translator} from '../../apps/web/src/i18n.ts';

test('manual language wins, then primary language and Chinese script, with English fallback',()=>{
 for(const [tag,expected] of Object.entries({
  zh:'zh','zh-Hans-HK':'zh','zh-Hant-CN':'zh-TW','zh-TW':'zh-TW',zh_HK:'zh-TW','zh-MO':'zh-TW',
  'zh-SG':'zh','es-419':'es','DE-ch':'de','fr-CA':'fr','en-GB':'en','it-IT':'en','':'en',
 })){
  assert.equal(resolveInterfaceLocale(null,tag),expected);
  assert.equal(resolveInterfaceLocale('invalid',tag),expected);
  for(const saved of TRANSLATION_LOCALES)assert.equal(resolveInterfaceLocale(saved,tag),saved);
 }
});

test('UI dictionaries agree on language coverage and interpolation markers',async()=>{
 let keys;
 for(const locale of TRANSLATION_LOCALES){
  assert.ok(interfaceNames[locale]&&languageTags[locale]);
  const t=translator(locale);
  assert.equal(t('constructor','constructor'),'constructor');
  assert.ok(t('查看{0}的主页','View {0}’s profile','Roy $&').includes('Roy $&'));
  if(locale==='en'||locale==='zh')continue;
  const messages=JSON.parse(await readFile(new URL('../../apps/web/src/locales/'+locale+'.json',import.meta.url),'utf8'));
  keys??=Object.keys(messages).sort();
  assert.deepEqual(Object.keys(messages).sort(),keys);
  const markers=s=>(s.match(/\{\d+\}/g)??[]).sort();
  for(const [key,value] of Object.entries(messages)){
   assert.ok(value.trim()&&!/[▁�]/.test(value),locale+' '+key);
   assert.deepEqual(markers(value),markers(key),locale+' '+key);
  }
 }
});

test('translated catalogue names map back to search terms',()=>{
 const name={zh:'慕尼黑',en:'Munich'};
 assert.equal(placeText(name,'de'),'München');
 assert.equal(placeSearchQuery(' München ','de'),'Munich');
 assert.equal(placeSearchQuery('Pékin','fr'),'Beijing');
 assert.equal(placeSearchQuery('Japón','es'),'Japan');
 assert.equal(placeSearchQuery('廣州','zh-TW'),'Guangzhou');
 assert.equal(placeSearchQuery('Unlisted city','es'),'Unlisted city');
});

test('demo translations cover every published bio and never substitute unknown text',async()=>{
 const {translatedDemoBio}=await import('../../apps/web/src/features/profile/demo-bios.ts');
 const {default:records}=await import('../../apps/web/src/features/profile/demo-bios.json',{with:{type:'json'}});
 for(const locale of ['zh-TW','es','fr','de']){
  assert.equal(translatedDemoBio('A new bio',locale),undefined);
  for(const source of Object.keys(records)){
   const result=translatedDemoBio(source,locale);
   assert.ok(result && !/undefined|\{0\}/.test(result));
  }
 }
});
