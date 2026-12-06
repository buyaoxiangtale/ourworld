import {useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,Check,MapPin,Search,X} from 'lucide-react';
import type {Place} from '@yotrip/contracts';
import {ApiError,api} from './api';
import {useApp} from './context';
import {errorMessage,useLoad} from './hooks';
import {countryName} from './i18n';
import {Button,Empty,ErrorBox,IconButton,Loading,ProfileEditorBackdrop,SaveClearButtons,type SaveClearAction} from './ui';
import {useDialogFocus} from './useDialogFocus';

type CataloguePage={items:Place[];nextOffset?:number|null};
export async function loadPlaceCatalogue(kind:'city'|'country'){
 const places:Place[]=[];let offset=0;
 while(true){
  const page=await api<CataloguePage>(`/places?kind=${kind}&limit=250&offset=${offset}`);places.push(...page.items);
  if(page.nextOffset==null)break;
  if(!Number.isInteger(page.nextOffset)||page.nextOffset<=offset)throw new ApiError(502,'REQUEST_FAILED','Invalid catalogue pagination');
  offset=page.nextOffset;
 }
 return [...new Map(places.filter(place=>place.kind===kind).map(place=>[place.id,place])).values()];
}
const normalize=(value:string)=>value.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase().trim();
const maxCities=50;

type CityPickerProps={onClose:()=>void;title?:string;description?:string} & (
 {mode:'single';initialCityId:string;confirmText?:(city?:Place)=>string;onConfirm:(city:Place)=>void} |
 {mode?:'multiple';initialCityIds:string[];onConfirm:(cityIds:string[])=>void|Promise<void>;
  minSelection?:number;confirmText?:(count:number)=>string;allowClear?:boolean;centered?:boolean}
);

export function CityPicker(props:CityPickerProps){
 const {t,locale,appViewport}=useApp();
 const single=props.mode==='single';
 const centered=!single&&props.centered;
 const title=props.title??(single?t('选择城市','Choose a city'):t('服务城市','Service cities'));
 const description=props.description??(single?undefined:t('选择你熟悉、可以提供服务的城市','Choose the cities where you offer your services'));
 const [query,setQuery]=useState('');
 const [selected,setSelected]=useState(()=>new Set(single?[props.initialCityId].filter(Boolean):props.initialCityIds));
 const [pending,setPending]=useState<SaveClearAction|null>(null);
 const busy=pending!==null;
 const [error,setError]=useState('');
 const close=()=>{if(!busy)props.onClose();};
 const focus=useDialogFocus(close);
 const catalogue=useLoad(async()=>{
  const [cities,countries]=await Promise.all([loadPlaceCatalogue('city'),loadPlaceCatalogue('country')]);
  return {cities,countries};
 },[]);
 const cities=catalogue.data?.cities??[];
 const countries=new Map((catalogue.data?.countries??[]).map(country=>[country.country,country.name.zh]));
 const byId=new Map(cities.map(city=>[city.id,city]));
 const words=normalize(query).split(/\s+/).filter(Boolean);
 const filtered=cities.filter(city=>{
  const text=normalize([city.name.zh,city.name.en,city.country,countries.get(city.country),...(city.aliases??[])].filter(Boolean).join(' '));
  return words.every(word=>text.includes(word));
 }).sort((a,b)=>a.name[locale].localeCompare(b.name[locale],locale));

 const toggle=(id:string)=>setSelected(previous=>{
  if(single)return new Set([id]);
  const next=new Set(previous);
  if(next.has(id))next.delete(id);
  else if(next.size<maxCities)next.add(id);
  return next;
 });
 const selectedCity=single?byId.get(selected.values().next().value??''):undefined;
 const canSave=single?!!selectedCity:selected.size>=(props.minSelection??0);
 const canClear=!single&&props.allowClear&&!(props.minSelection??0);
 const confirmLabel=single?(props.confirmText?.(selectedCity)??t('确认选择','Confirm selection')):
  props.confirmText?.(selected.size)??t(`保存所选城市（${selected.size}）`,`Save selected cities (${selected.size})`);
 const save=async(action:SaveClearAction='save')=>{
  const clear=action==='clear';
  if(busy||!(clear?canClear:canSave))return;
  if(props.mode==='single'){
   if(selectedCity)props.onConfirm(selectedCity);
   return;
  }
  setPending(action);setError('');
  try{await props.onConfirm(clear?[]:[...selected]);}
  catch(cause){setError(errorMessage(cause));}
  finally{setPending(null);}
 };

 const dialog=<section ref={focus} className={`service-cities-page${centered?' profile-editor-picker':''}`} role="dialog" aria-modal="true" aria-label={title}>
  <header className="service-cities-header">
   <IconButton label={t('返回','Back')} disabled={busy} onClick={close}><ArrowLeft size={22}/></IconButton>
   <div><h2>{title}</h2>{description&&<span>{description}</span>}</div>
  </header>
  <div className="service-cities-search">
   <Search size={19}/><input type="search" aria-label={t('搜索已收录的城市','Search the city catalogue')}
    placeholder={t('搜索城市、国家或地区','Search cities or countries')} value={query} disabled={busy} onChange={event=>setQuery(event.target.value)}/>
   {query&&<IconButton label={t('清空搜索','Clear search')} disabled={busy} onClick={()=>setQuery('')}><X size={17}/></IconButton>}
  </div>
  {!single&&selected.size>0&&<div className="service-cities-selected" aria-label={t('已选城市','Selected cities')}>
   {[...selected].map(id=>{
    const name=byId.get(id)?.name[locale];
    return <button type="button" key={id} disabled={busy} onClick={()=>toggle(id)} aria-label={t('移除城市','Remove city')+' '+(name||id)}>
     {name||t('已选城市','Selected city')}<X size={13}/>
    </button>;
   })}
  </div>}
  <div className="service-cities-count">
   <span>{query?t(`找到 ${filtered.length} 座城市`,`${filtered.length} cities found`):t(`全部 ${cities.length} 座城市`,`${cities.length} cities in the catalogue`)}</span>
   {!single&&<span>{t(`已选 ${selected.size} / ${maxCities}`,`${selected.size} / ${maxCities} selected`)}</span>}
  </div>
  <ErrorBox message={catalogue.error||error} retry={catalogue.error?catalogue.reload:undefined}/>
  <div className="service-cities-list" tabIndex={0}>
   {catalogue.loading?<Loading/>:!catalogue.error&&(filtered.length?filtered.map(city=>{
    const country=countryName(city,catalogue.data?.countries,locale);
    const checked=selected.has(city.id);
    return <button type="button" key={city.id} className="service-city-row" role={single?undefined:'checkbox'}
     aria-checked={single?undefined:checked} aria-pressed={single?checked:undefined} aria-label={`${city.name[locale]}${country?` · ${country}`:''}`}
     disabled={busy||!single&&!checked&&selected.size>=maxCities} onClick={()=>toggle(city.id)}>
     <span className="service-city-mark"><MapPin size={19}/></span>
     <span className="service-city-copy"><strong>{city.name[locale]}</strong><small>{country}</small></span>
     <span className={`service-city-check ${checked?'is-selected':''}`}>{checked&&<Check size={16}/>}</span>
    </button>;
   }):<Empty title={t('未找到城市','No cities found')} description={t('试试城市的中文名、英文名或国家名称。','Try a city name, alias or country.')}/>)}
  </div>
  <footer className="service-cities-footer">
   {canClear?<SaveClearButtons pending={pending} saveDisabled={catalogue.loading||!!catalogue.error||!canSave}
    onSave={()=>void save()} onClear={()=>void save('clear')} clearLabel={t('清空','Clear')}/>:
    <Button busy={busy} disabled={catalogue.loading||!!catalogue.error||!canSave} onClick={()=>void save()}>{confirmLabel}</Button>}
  </footer>
 </section>;
 return centered?<ProfileEditorBackdrop onClose={close}>{dialog}</ProfileEditorBackdrop>:createPortal(dialog,appViewport.current??document.body);
}
