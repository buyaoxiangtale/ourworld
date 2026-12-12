import {placeText} from '@yotrip/contracts';
import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {ChevronRight} from 'lucide-react';
import type {Page,Place,Post} from '@yotrip/contracts';
import {api} from '../../api';
import {useApp} from '../../context';
import {loadCountryCities} from '../explore/place-catalogue';

export type StoryPage=Page<Post>&{cities?:Place[]};
export type CountryPosition={top:number;offsets:Map<string,number>;cityId:string};
const previewSize=10;

// Small catalogues normally fit in one or two country pages. On larger feeds,
// go directly to the remaining cities instead of scanning the whole archive.
export async function loadCountryStories(countryId:string,suffix:string,signal:AbortSignal):Promise<StoryPage>{
 const load=(params:string|URLSearchParams)=>{
  signal.throwIfAborted();
  return api<Page<Post>>('/posts?'+params,{signal:typeof AbortSignal.any==='function'?
   AbortSignal.any([signal,AbortSignal.timeout(20000)]):undefined});
 };
 const [cities,first]=await Promise.all([
  loadCountryCities(countryId),load(suffix)
 ]);
 const groups=new Map(cities.map(city=>[city.id,[] as Post[]]));
 const collect=(page:Page<Post>)=>{
  for(const post of page.items){
   const row=groups.get(post.cityId);
   if(row&&row.length<previewSize&&!row.some(item=>item.id===post.id))row.push(post);
  }
 };
 collect(first);
 if(first.nextCursor){
  const params=new URLSearchParams(suffix);
  params.set('cursor',first.nextCursor);
  const second=await load(params);
  collect(second);
  if(second.nextCursor){
   params.delete('cursor');
   const pending=cities.filter(city=>groups.get(city.id)!.length<previewSize);
   const worker=async()=>{
    while(pending.length){
     const city=pending.shift()!;
     const cityParams=new URLSearchParams(params);
     cityParams.set('cityId',city.id);
     const page=await load(cityParams);
     groups.set(city.id,page.items.filter(post=>post.cityId===city.id).slice(0,previewSize));
    }
   };
   await Promise.all(Array.from({length:Math.min(3,pending.length)},worker));
  }
 }
 return {items:[...groups.values()].flat(),cities,nextCursor:null};
}

export function CountryStories({cities,posts,renderTile,onCity,restore}:{
 cities:Place[];posts:Post[];renderTile:(post:Post,index:number)=>ReactNode;
 onCity:(city:Place,position:CountryPosition)=>void;restore?:CountryPosition;
}){
 const {locale,t}=useApp();
 const root=useRef<HTMLDivElement>(null);
 const tracks=()=>Array.from(root.current!.querySelectorAll<HTMLElement>('[data-city-row]'));
 useLayoutEffect(()=>{
  if(!restore)return;
  for(const track of tracks()){
   track.scrollLeft=restore.offsets.get(track.dataset.cityRow!)??0;
   if(track.dataset.cityRow===restore.cityId)track.parentElement?.querySelector('button')?.focus({preventScroll:true});
  }
  root.current?.closest('.tab-panel')?.scrollTo({top:restore.top});
 },[restore]);
 const open=(city:Place)=>onCity(city,{
  cityId:city.id,top:root.current?.closest('.tab-panel')?.scrollTop??0,
  offsets:new Map(tracks().map(track=>[track.dataset.cityRow!,track.scrollLeft]))
 });
 const rows=new Map(cities.map(city=>[city.id,[] as Post[]]));
 for(const post of posts)rows.get(post.cityId)?.push(post);
 let index=0;
 return <div className="country-stories" ref={root}>
  {cities.map(city=>{
   const stories=rows.get(city.id);
   if(!stories?.length)return null;
   const name=placeText(city.name,locale);
   return <section key={city.id} aria-label={name}>
    <header className="country-story-heading">
     <h2><button onClick={()=>open(city)}>{name}</button></h2>
     <button onClick={()=>open(city)}>{t('查看全部','View all')}<ChevronRight size={16} aria-hidden="true"/></button>
    </header>
    <div className="country-story-track" data-city-row={city.id}>
     {stories.map(post=>renderTile(post,index++))}
    </div>
   </section>;
  })}
 </div>;
}
