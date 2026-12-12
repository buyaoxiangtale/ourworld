import { placeText, type Place, type PriceUnit } from '@yotrip/contracts';
import { resolveInterfaceLocale, type TranslationLocale } from '@yotrip/contracts/translation-locale';
import traditional from './locales/zh-TW.json' with {type:'json'};
import spanish from './locales/es.json' with {type:'json'};
import french from './locales/fr.json' with {type:'json'};
import german from './locales/de.json' with {type:'json'};

export const interfaceNames = {
 'zh':'简体中文','zh-TW':'繁體中文',en:'English',es:'Español',fr:'Français',de:'Deutsch',
} satisfies Record<TranslationLocale,string>;
export const languageTags = {zh:'zh-CN','zh-TW':'zh-TW',en:'en',es:'es',fr:'fr',de:'de'} as const;
const messages:Partial<Record<TranslationLocale,Record<string,string>>>={
 'zh-TW':traditional,es:spanish,fr:french,de:german,
};
export type Translate=(zh:string,en:string,...values:(string|number)[])=>string;
export const translator=(locale:TranslationLocale):Translate=>(zh,en,...values)=>{
 const catalog=messages[locale];
 const template=locale==='zh'?zh:catalog&&Object.hasOwn(catalog,en)?catalog[en]:en;
 return values.length?template.replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)])):template;
};

export const readLocale=()=>resolveInterfaceLocale(
 localStorage.getItem('ourworld.locale'),navigator.languages?.[0] || navigator.language,
);

const minuteMs=60_000;
const dateLocales={...languageTags,en:'en-GB'};
const relativeTime=new Map<TranslationLocale,Intl.RelativeTimeFormat>();
function relative(locale:TranslationLocale){
 let formatter=relativeTime.get(locale);
 if(!formatter){
  formatter=new Intl.RelativeTimeFormat(dateLocales[locale]);
  relativeTime.set(locale,formatter);
 }
 return formatter;
}

export function formatDate(value:string,locale:TranslationLocale,now=new Date()){
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return '';
 const minutes=Math.max(0,Math.floor((now.getTime()-date.getTime())/minuteMs));
 if(minutes===0)return translator(locale)('刚刚','Just now');
 if(minutes<60)return relative(locale).format(-minutes,'minute');
 const hours=Math.floor(minutes/60);
 if(hours<24)return relative(locale).format(-hours,'hour');
 const days=Math.floor(hours/24);
 if(days<=7)return relative(locale).format(-days,'day');
 return date.toLocaleDateString(dateLocales[locale],{dateStyle:'medium'});
}

export function formatMessageTime(value:string,locale:TranslationLocale,now=new Date()){
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return '';
 const localDate=date.toDateString();
 const time=date.toLocaleTimeString(dateLocales[locale],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 if(localDate===now.toDateString())return time;
 const yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
 if(localDate===yesterday.toDateString())return translator(locale)('昨天','Yesterday')+' '+time;
 const day=date.toLocaleDateString(dateLocales[locale],date.getFullYear()===now.getFullYear()
  ?{month:'short',day:'numeric'}:{dateStyle:'medium'});
 return day+(locale.startsWith('zh')?' ':', ')+time;
}

export function countryName(place:Place,catalogue:Place[]|undefined,locale:TranslationLocale){
 const country=catalogue?.find(candidate=>candidate.kind==='country'&&
  (candidate.id===place.parentId||candidate.country===place.country));
 return placeText(country?.name,locale)||(!locale.startsWith('zh')?place.country:'');
}

export const unitLabels:Record<PriceUnit,[string,string]>={hour:['小时','hour'],'half-day':['半日','half-day'],day:['天','day'],experience:['次','experience']};
