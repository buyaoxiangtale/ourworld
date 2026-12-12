import type { Locale, Place, PriceUnit } from '@yotrip/contracts';
import { isTranslationLocale, type TranslationLocale } from '@yotrip/contracts/translation-locale';
export type Translate=(zh:string,en:string)=>string;
export const translator=(locale:Locale):Translate=>(zh,en)=>locale==='zh'?zh:en;

const minuteMs=60_000;
const dateLocales={zh:'zh-CN',en:'en-GB'};
const relativeTime={zh:new Intl.RelativeTimeFormat(dateLocales.zh),en:new Intl.RelativeTimeFormat(dateLocales.en)};

export function formatDate(value:string,locale:Locale,now=new Date()){
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return '';
 const minutes=Math.max(0,Math.floor((now.getTime()-date.getTime())/minuteMs));
 if(minutes===0)return locale==='zh'?'刚刚':'Just now';
 if(minutes<60)return relativeTime[locale].format(-minutes,'minute');
 const hours=Math.floor(minutes/60);
 if(hours<24)return relativeTime[locale].format(-hours,'hour');
 const days=Math.floor(hours/24);
 if(days<=7)return relativeTime[locale].format(-days,'day');
 return date.toLocaleDateString(dateLocales[locale],{dateStyle:'medium'});
}

export function formatMessageTime(value:string,locale:Locale,now=new Date()){
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return '';
 const localDate=date.toDateString();
 const time=date.toLocaleTimeString(dateLocales[locale],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 if(localDate===now.toDateString())return time;
 const yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
 if(localDate===yesterday.toDateString())return (locale==='zh'?'昨天 ':'Yesterday ')+time;
 const day=date.toLocaleDateString(dateLocales[locale],date.getFullYear()===now.getFullYear()
  ?{month:'short',day:'numeric'}:{dateStyle:'medium'});
 return day+(locale==='zh'?' ':', ')+time;
}

export const readLocale=():Locale=>localStorage.getItem('ourworld.locale')==='en'?'en':'zh';

export type TranslationPreference = 'interface' | TranslationLocale;
export const translationPreferenceKey='ourworld.translation-language';
export function readTranslationPreference():TranslationPreference{
 const saved=localStorage.getItem(translationPreferenceKey);
 return isTranslationLocale(saved)?saved:'interface';
}
export const translationNames:Record<TranslationLocale,[string,string]>={
 zh:['中文','Simplified Chinese'],en:['英语','English'],'zh-TW':['繁体中文','Traditional Chinese'],
 es:['西班牙语','Spanish'],fr:['法语','French'],de:['德语','German'],
};

export function countryName(place:Place,catalogue:Place[]|undefined,locale:Locale){
 const country=catalogue?.find(candidate=>candidate.kind==='country'&&
  (candidate.id===place.parentId||candidate.country===place.country));
 return country?.name[locale]||(locale==='en'?place.country:'');
}

export const unitLabels:Record<PriceUnit,[string,string]>={hour:['小时','hour'],'half-day':['半日','half-day'],day:['天','day'],experience:['次','experience']};
