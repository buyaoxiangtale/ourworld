import type { Locale, Place } from '@ourworld/contracts';
export type Translate=(zh:string,en:string)=>string;
export const translator=(locale:Locale):Translate=>(zh,en)=>locale==='zh'?zh:en;
export const formatDate=(value:string,locale:Locale)=>new Date(value).toLocaleString(locale==='zh'?'zh-CN':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});

export const readLocale=():Locale=>localStorage.getItem('ourworld.locale')==='en'?'en':'zh';

export function countryName(place:Place,catalogue:Place[]|undefined,locale:Locale){
 const country=catalogue?.find(candidate=>candidate.kind==='country'&&
  (candidate.id===place.parentId||candidate.country===place.country));
 return country?.name[locale]||(locale==='en'?place.country:'');
}
