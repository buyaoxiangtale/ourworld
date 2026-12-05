import {useRef,useState} from 'react';
import type {Place} from '@yotrip/contracts';
import {api} from '../../api';

export type CountryDetail={status:'ready';place:Place}|{status:'error';cause:unknown};
type CountryLookup={promise:Promise<Place|null>;result?:Place|null};

export function useCountryDetails(){
 const [details,setDetails]=useState(new Map<string,CountryDetail>());
 const requested=useRef(new Set<string>());
 const lookups=useRef(new Map<string,CountryLookup>());

 const load=(country:Place)=>{
  const {id}=country;
  if(requested.current.has(id))return;
  requested.current.add(id);
  setDetails(current=>{
   if(!current.has(id))return current;
   const next=new Map(current);
   next.delete(id);
   return next;
  });
  const request=api<Place>(`/places/${encodeURIComponent(id)}`);
  const preloadCover=(src?:string)=>{
   if(!src)return;
   const cover=new Image();
   cover.decoding='async';
   cover.src=src;
  };
  preloadCover(country.image);
  void request.then(place=>{
   if(place.image!==country.image)preloadCover(place.image);
   setDetails(current=>new Map(current).set(id,{status:'ready',place}));
  },cause=>{
   requested.current.delete(id);
   setDetails(current=>new Map(current).set(id,{status:'error',cause}));
  });
 };

 const lookup=(name:string)=>{
  const key=name.toLowerCase();
  const cached=lookups.current.get(key);
  if(cached)return cached;
  const entry:CountryLookup={promise:api<{items:Place[]}>(`/places?q=${encodeURIComponent(name)}&kind=country`).then(({items})=>{
   const country=items.find(place=>[place.name.en,...(place.aliases??[])].some(alias=>alias.toLowerCase()===key))??null;
   if(country)load(country);
   return entry.result=country;
  }).catch(error=>{
   lookups.current.delete(key);
   throw error;
  })};
  lookups.current.set(key,entry);
  return entry;
 };

 return {details,load,lookup};
}
