import {placeText} from '@yotrip/contracts';
import {useState} from 'react';
import {X} from 'lucide-react';
import type {Place} from '@yotrip/contracts';
import {loadPlaceCatalogue} from './place-catalogue';
import {PlacePickerPage,PlacePickerRow} from './PlacePickerPage';
import {useApp} from '../../context';
import {errorMessage,useLoad} from '../../hooks';
import {countryName} from '../../i18n';
import {Button,Empty,ErrorBox,Loading,SaveClearButtons,type SaveClearAction} from '../../ui';

const normalize=(value:string)=>value.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase().trim();
const maxCities=50;

type CityPickerProps={onClose:()=>void;title?:string;description?:string;centered?:boolean;modal?:boolean;active?:boolean} & (
 {mode:'single';initialCityId:string;confirmText?:(city?:Place)=>string;onConfirm:(city:Place)=>void} |
 {mode?:'multiple';initialCityIds:string[];onConfirm:(cityIds:string[])=>void|Promise<void>;
  minSelection?:number;confirmText?:(count:number)=>string;allowClear?:boolean}
);

export function CityPicker(props:CityPickerProps){
 const {t,locale}=useApp();
 const single=props.mode==='single';
 const searchLabel=t('搜索城市','Search cities');
 const title=props.title??(single?t('选择城市','Choose a city'):t('服务城市','Service cities'));
 const description=props.description??(single?undefined:t('选择你熟悉、可以提供服务的城市','Choose the cities where you offer your services'));
 const [query,setQuery]=useState('');
 const [selected,setSelected]=useState(()=>new Set(single?[props.initialCityId].filter(Boolean):props.initialCityIds));
 const [pending,setPending]=useState<SaveClearAction|null>(null);
 const busy=pending!==null;
 const [error,setError]=useState('');
 const close=()=>{if(!busy)props.onClose();};
 const catalogue=useLoad(async()=>{
  const [cities,countries]=await Promise.all([loadPlaceCatalogue('city'),loadPlaceCatalogue('country')]);
  return {cities,countries};
 },[]);
 const cities=catalogue.data?.cities??[];
 const countries=new Map((catalogue.data?.countries??[]).map(country=>[country.country,country.name.zh]));
 const byId=new Map(cities.map(city=>[city.id,city]));
 const words=normalize(query).split(/\s+/).filter(Boolean);
 const filtered=cities.filter(city=>{
  const text=normalize([placeText(city.name,locale),countryName(city,catalogue.data?.countries,locale),city.name.zh,city.name.en,city.country,countries.get(city.country),...(city.aliases??[])].filter(Boolean).join(' '));
  return words.every(word=>text.includes(word));
 }).sort((a,b)=>placeText(a.name,locale).localeCompare(placeText(b.name,locale),locale));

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
  props.confirmText?.(selected.size)??t('保存所选城市（{0}）','Save selected cities ({0})',selected.size);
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

 return <PlacePickerPage title={title} description={description} onClose={close}
  centered={props.centered} modal={props.modal} active={props.active} busy={busy}
  search={{label:searchLabel,placeholder:searchLabel,
   value:query,onChange:setQuery}}>
  {!single&&selected.size>0&&<div className="service-cities-selected" aria-label={t('已选城市','Selected cities')}>
   {[...selected].map(id=>{
    const name=placeText(byId.get(id)?.name,locale);
    return <button type="button" key={id} disabled={busy} onClick={()=>toggle(id)} aria-label={t('移除城市','Remove city')+' '+(name||id)}>
     {name||t('已选城市','Selected city')}<X size={13}/>
    </button>;
   })}
  </div>}
  <div className="service-cities-count">
   <span>{query?t('找到 {0} 座城市','{0} cities found',filtered.length):t('全部 {0} 座城市','{0} cities in the catalogue',cities.length)}</span>
   {!single&&<span>{t('已选 {0} / {1}','{0} / {1} selected',selected.size,maxCities)}</span>}
  </div>
  <ErrorBox message={catalogue.error||error} retry={catalogue.error?catalogue.reload:undefined}/>
  <div className="service-cities-list" tabIndex={0}>
   {catalogue.loading?<Loading/>:!catalogue.error&&(filtered.length?filtered.map(city=>{
    const country=countryName(city,catalogue.data?.countries,locale);
    const checked=selected.has(city.id);
    return <PlacePickerRow key={city.id} label={placeText(city.name,locale)} description={country} selected={checked} multiple={!single}
     disabled={busy||!single&&!checked&&selected.size>=maxCities} onClick={()=>toggle(city.id)}/>;
   }):<Empty title={t('未找到城市','No cities found')} description={t('试试城市的中文名、英文名或国家名称。','Try a city name, alias or country.')}/>)}
  </div>
  <footer className="service-cities-footer">
   {canClear?<SaveClearButtons pending={pending} saveDisabled={catalogue.loading||!!catalogue.error||!canSave}
    onSave={()=>void save()} onClear={()=>void save('clear')} clearLabel={t('清空','Clear')}/>:
    <Button busy={busy} disabled={catalogue.loading||!!catalogue.error||!canSave} onClick={()=>void save()}>{confirmLabel}</Button>}
  </footer>
 </PlacePickerPage>;
}
