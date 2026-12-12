import {placeSearchQuery,placeText} from '@yotrip/contracts';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,Search,X} from 'lucide-react';
import type {Place} from '@yotrip/contracts';
import {api} from '../../api';
import {countryName} from '../../i18n';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {useSlideExiting} from '../../SlidePresence';
import {Cover,Empty,ErrorBox,IconButton,Loading,Sheet} from '../../ui';
import {placeThumbnail} from './place-thumbnails';

type DestinationPage={items:Place[];nextOffset?:number|null};
const searchKinds=['country','city'] as const;
type SearchOffsets=Record<typeof searchKinds[number],number|null>;
type SearchResult={offsets:SearchOffsets;attempt:number;error:string};
const firstPage:SearchOffsets={country:0,city:0};
const pageSize=12;

export function ExploreSearch({appViewport,countries,onClose,onChoose}:{appViewport:HTMLElement;countries?:Place[];
 onClose:()=>void;onChoose:(place:Place)=>void}){
 const {locale,t}=useApp();
 const viewportLayer=useRef<HTMLDivElement>(null);
 const results=useRef<HTMLDivElement>(null);
 const input=useRef<HTMLInputElement>(null);
 const exiting=useSlideExiting();
 const [desktop,setDesktop]=useState(()=>matchMedia('(min-width: 801px)').matches);
 useLayoutEffect(()=>{
  const query=matchMedia('(min-width: 801px)');
  const sync=()=>setDesktop(query.matches);
  query.addEventListener('change',sync);
  sync();
  return()=>query.removeEventListener('change',sync);
 },[]);
 useLayoutEffect(()=>{
  const layer=viewportLayer.current;
  if(exiting){
   // Let the keyboard close during the slide while keeping the last layout and focus styling.
   const focused=document.activeElement;
   if(focused instanceof HTMLInputElement&&layer?.contains(focused)){
    layer.setAttribute('data-exit-focus','');
    focused.blur();
   }
   return;
  }
  const viewport=window.visualViewport;
  // Stay in the initiating tap so iOS opens its keyboard without scrolling the page.
  input.current?.focus({preventScroll:true});
  if(desktop||!layer||!viewport)return;
  const sync=()=>{
   layer.style.setProperty('--search-viewport-top',`${Math.max(0,viewport.offsetTop)}px`);
   layer.style.setProperty('--search-viewport-height',`${viewport.height}px`);
  };
  sync();
  viewport.addEventListener('resize',sync);
  viewport.addEventListener('scroll',sync);
  window.addEventListener('resize',sync);
  return()=>{
   viewport.removeEventListener('resize',sync);
   viewport.removeEventListener('scroll',sync);
   window.removeEventListener('resize',sync);
  };
 },[desktop,exiting]);
 const [query,setQuery]=useState('');
 const [offsets,setOffsets]=useState(firstPage);
 const [attempt,setAttempt]=useState(0);
 const [result,setResult]=useState<SearchResult|null>(null);
 const [items,setItems]=useState<Place[]>([]);
 const [nextOffsets,setNextOffsets]=useState<SearchOffsets|null>(null);
 const pending=result?.offsets!==offsets||result.attempt!==attempt;
 const error=pending?'':result.error;
 const searchLabel=t('搜索国家或城市','Search a country or city');
 const updateQuery=(next:string)=>{
  if(results.current)results.current.scrollTop=0;
  setItems([]);setNextOffsets(null);setOffsets(firstPage);setResult(null);setQuery(next);
 };
 const retry=()=>setAttempt(value=>value+1);
 useEffect(()=>{
  if(exiting)return;
  const controller=new AbortController();
  let canceled=false;
  let deadline:number|undefined;
  const timer=window.setTimeout(async()=>{
   deadline=window.setTimeout(()=>{
    controller.abort(new DOMException('Place search timed out','TimeoutError'));
   },20000);
   try{
    const next:SearchOffsets={country:null,city:null};
    const pages=await Promise.all(searchKinds.map(async kind=>{
     const offset=offsets[kind];
     if(offset===null)return [];
     const params=new URLSearchParams({q:placeSearchQuery(query,locale),kind,limit:String(pageSize),offset:String(offset)});
     const page=await api<DestinationPage>(`/places?${params}`,{signal:controller.signal});
     next[kind]=page.nextOffset!=null&&page.nextOffset>offset?page.nextOffset:null;
     return page.items.filter(place=>place.kind===kind);
    }));
    if(controller.signal.aborted)throw controller.signal.reason;
    setItems(previous=>[...new Map([...previous,...pages.flat()].map(place=>[place.id,place])).values()]);
    setNextOffsets(searchKinds.some(kind=>next[kind]!==null)?next:null);
    setResult({offsets,attempt,error:''});
   }catch(cause){
    if(!canceled)setResult({offsets,attempt,error:errorMessage(controller.signal.reason??cause)});
   }finally{
    window.clearTimeout(deadline);
    controller.abort();
   }
  },offsets===firstPage?250:0);
  return()=>{
   canceled=true;
   window.clearTimeout(timer);
   window.clearTimeout(deadline);
   controller.abort();
  };
 },[query,offsets,attempt,exiting,locale]);
 useEffect(()=>{
  const list=results.current;
  if(!list||!nextOffsets||pending||error||exiting)return;
  const loadNext=()=>{
   if(list.clientHeight>0&&list.scrollHeight-list.clientHeight-list.scrollTop<=1){
    setOffsets(current=>current===offsets?nextOffsets:current);
   }
  };
  list.addEventListener('scroll',loadNext,{passive:true});
  // Fetch another page when the results are too short to scroll.
  loadNext();
  return()=>list.removeEventListener('scroll',loadNext);
 },[desktop,offsets,nextOffsets,pending,error,exiting]);

 return createPortal(<div ref={viewportLayer} className="explore-search-layer" onMouseDown={event=>{
  const target=event.target;
  const focused=document.activeElement;
  // Let the exit effect release focus after it has captured the closing layout.
  if(focused instanceof HTMLInputElement&&event.currentTarget.contains(focused)&&target instanceof Element&&
   (target.matches('.sheet-backdrop')||target.closest('.sheet-handle,.explore-search-close')))event.preventDefault();
 }}><Sheet className="explore-search-sheet" label={t('探索地点','Explore places')} onClose={onClose}>
  <form className="search-sheet-input" autoComplete="off" onSubmit={event=>{
   event.preventDefault();
   if(query.trim()&&!pending&&!error&&items[0])onChoose(items[0]);
  }}>
   <Search size={18} aria-hidden="true"/>
   <input ref={input} type="search" autoComplete="off" enterKeyHint="search" aria-label={searchLabel} placeholder={searchLabel} value={query}
    onChange={event=>updateQuery(event.target.value)}/>
   <IconButton type="button" className="explore-search-close" label={t('关闭','Close')} onClick={onClose}><X size={18}/></IconButton>
  </form>
  <div className="explore-search-results" ref={results}>
  <div className="section-heading">
   <span className="eyebrow">{query.trim()?t('搜索结果','SEARCH RESULTS'):t('探索地点','EXPLORE PLACES')}</span>
  </div>
  {items.length>0&&<div className="place-results">{items.map(place=>{const country=place.kind==='city'?countryName(place,countries,locale):undefined;return <button type="button" className="place-result" key={place.id}
   onClick={()=>onChoose(place)}>
   <Cover src={place.image} thumbnail={placeThumbnail(place.image)} alt=""/>
   <span><strong>{placeText(place.name,locale)}</strong><small>{country&&`${country} · `}{place.kind==='country'?t('国家','Country'):t('城市','City')}</small></span>
   <ArrowRight size={17} aria-hidden="true"/>
  </button>;})}</div>}
  {pending&&<Loading/>}
  <ErrorBox message={error} retry={retry}/>
  {!pending&&!error&&!nextOffsets&&items.length===0&&
   <Empty title={t('还没有找到这个地方','No places found')} description={t('换一个名称，或试试中英文别名。','Try another name or an alias in Chinese or English.')}/>}
  </div>
 </Sheet></div>,desktop?appViewport:document.body);
}
