import type { Locale, Place, PriceUnit } from '@ourworld/contracts';
export type Translate=(zh:string,en:string)=>string;
export const translator=(locale:Locale):Translate=>(zh,en)=>locale==='zh'?zh:en;
export const formatDate=(value:string,locale:Locale)=>new Date(value).toLocaleString(locale==='zh'?'zh-CN':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});

export const readLocale=():Locale=>localStorage.getItem('ourworld.locale')==='en'?'en':'zh';

export function countryName(place:Place,catalogue:Place[]|undefined,locale:Locale){
 const country=catalogue?.find(candidate=>candidate.kind==='country'&&
  (candidate.id===place.parentId||candidate.country===place.country));
 return country?.name[locale]||(locale==='en'?place.country:'');
}

export const unitLabels:Record<PriceUnit,[string,string]>={hour:['小时','hour'],'half-day':['半日','half-day'],day:['天','day'],experience:['次','experience']};
