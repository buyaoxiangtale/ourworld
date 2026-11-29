import {SlidePresence} from './SlidePresence';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {createPortal} from 'react-dom';
import { ArrowLeft, ArrowRight, Bookmark, Check, Globe2, Info, MapPin, Search, SlidersHorizontal, Trophy, Users, X } from 'lucide-react';
import type { GlobeCommand, GlobeEvent, PeopleFeed, Place, Conversation } from '@ourworld/contracts';
import { api, send } from './api';
import { useApp } from './context';
import { errorMessage, useLoad } from './hooks';
import { Button, Cover, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader, Sheet } from './ui';
import { Stories } from './Stories';
import { useSwipeDeck } from './useSwipeDeck';
import { unitLabels } from './features/profile/Profile';
import {CountryDialog} from './features/explore/CountryDialog';
import {ExploreSearch} from './features/explore/ExploreSearch';
import {CountryCities,type CountryTarget} from './features/explore/CountryCities';
import {loadCityArea,type CityArea} from './features/explore/city-map';

export function Explore({active,appViewport,onEntranceFinished}:{active:boolean;appViewport:RefObject<HTMLElement|null>;onEntranceFinished:()=>void}){
 const {t,locale,user,requireAuth,toast}=useApp();
 const iframe=useRef<HTMLIFrameElement>(null);
 const [ready,setReady]=useState(false);const [globeError,setGlobeError]=useState(false);
 const [entranceFinished,setEntranceFinished]=useState(false);
 const [slowBoot,setSlowBoot]=useState(false);
 const [offerRetry,setOfferRetry]=useState(false);
 const [globeVersion,setGlobeVersion]=useState(0);const [frameLoad,setFrameLoad]=useState(0);const recoveryAttempts=useRef(0);
 const activatedGlobe=useRef<HTMLIFrameElement|null>(null);
 const [showSearch,setShowSearch]=useState(false);
 const [citySelection,setCitySelection]=useState<{city:Place;place:Place;area:CityArea}|null>(null);
 const [searchDestination,setSearchDestination]=useState<{place:Place;area?:CityArea}|null>(null);
 const [selected,setSelected]=useState<Place|null>(null);const [unknownCountry,setUnknownCountry]=useState<{name:string;lat:number;lng:number}|null>(null);
 const [browsingCountry,setBrowsingCountry]=useState<{country:CountryTarget;index:number}|null>(null);const [browserCity,setBrowserCity]=useState<Place|null>(null);
 const [peopleCity,setPeopleCity]=useState<Place|null>(null);const [storyCity,setStoryCity]=useState<Place|null>(null);
 const [favoriteIds,setFavoriteIds]=useState<string[]>([]);const [saving,setSaving]=useState(false);const [placeError,setPlaceError]=useState('');
 const camera=useRef<Record<string,unknown>|null>(null);
 const pendingDestination=useRef<Place|null>(null);
 const selectionVersion=useRef(0);
 const catalog=useLoad(async()=>{const [countries,cities]=await Promise.all([api<{items:Place[]}>('/places?kind=country'),api<{items:Place[]}>('/places?kind=city')]);return [...countries.items,...cities.items];},[]);
 const command=(event:GlobeCommand['event'],data:Record<string,unknown>)=>iframe.current?.contentWindow?.postMessage({bridgeVersion:1,event,data} satisfies GlobeCommand,location.origin);
 const reloadGlobe=()=>{setReady(false);setGlobeError(false);setSlowBoot(false);setOfferRetry(false);setGlobeVersion(version=>version+1);};
 const retryGlobe=()=>{recoveryAttempts.current=0;reloadGlobe();};
 const frameReady=()=>{
  try {
   const frame=iframe.current?.contentWindow as (Window&{OurworldGlobe?:{ready?:boolean}})|null;
   return frame?.OurworldGlobe?.ready===true;
  } catch {
   return false;
  }
 };
 const markReady=()=>{recoveryAttempts.current=0;setReady(true);setGlobeError(false);setOfferRetry(false);};
 useEffect(()=>{
  if(entranceFinished||ready||globeError)return;
  const timer=window.setTimeout(()=>setSlowBoot(true),2000);
  return()=>clearTimeout(timer);
 },[entranceFinished,ready,globeError,globeVersion]);
 useEffect(()=>{
  if(entranceFinished||!ready)return;
  const timer=window.setTimeout(()=>{setEntranceFinished(true);onEntranceFinished();},460);
  return()=>clearTimeout(timer);
 },[entranceFinished,ready,onEntranceFinished]);
 useEffect(()=>{if(!user){setFavoriteIds([]);return;}api<{items:Place[]}>('/favorites').then(r=>setFavoriteIds(r.items.map(p=>p.id))).catch(()=>{});},[user?.id]);
 useEffect(()=>{const refresh=()=>{if(user)api<{items:Place[]}>('/favorites').then(r=>setFavoriteIds(r.items.map(p=>p.id))).catch(()=>{});};window.addEventListener('ourworld:favorites',refresh);return()=>window.removeEventListener('ourworld:favorites',refresh);},[user?.id]);
 useEffect(()=>{if(ready)command('setMarkers',{places:catalog.data||[],locale,cityDetail:true});},[ready,frameLoad,catalog.data,locale]);
 const globeActive=active&&!peopleCity&&!storyCity&&!browsingCountry;
 useEffect(()=>{
  if(!ready)return;
  // An existing renderer retains its pose across activation changes.
  const newGlobe=activatedGlobe.current!==iframe.current;
  activatedGlobe.current=iframe.current;
  command('setActive',{active:globeActive});
  if(pendingDestination.current){
   command('focusPlace',{place:pendingDestination.current});
   pendingDestination.current=null;
  }else if(newGlobe&&citySelection&&!searchDestination){
   const {place,area}=citySelection;
   command('focusPlace',{place,locateOnly:true,area:area.feature,bounds:area.bounds});
  }else if(newGlobe&&camera.current)command('restoreCamera',camera.current);
 },[globeActive,ready,frameLoad]);
 useEffect(()=>{
  if(!ready||!globeActive||!searchDestination)return;
  const {place,area}=searchDestination;
  command('focusPlace',{place,locateOnly:true,area:area?.feature,bounds:area?.bounds});
  setSearchDestination(null);
 },[ready,globeActive,frameLoad,searchDestination]);
 useEffect(()=>{
  if(ready||globeError)return;
  // Keep the in-flight downloads alive on slow connections. The user can choose to retry.
  const timeout=window.setTimeout(()=>{if(frameReady())markReady();else setOfferRetry(true);},15000);
  return()=>clearTimeout(timeout);
 },[ready,globeError,globeVersion]);
 useEffect(()=>{if(!globeError||recoveryAttempts.current>=1)return;const timer=window.setTimeout(()=>{recoveryAttempts.current++;reloadGlobe();},1000);return()=>clearTimeout(timer);},[globeError]);
 const locateCityArea=async(city:Place,place:Place,version:number)=>{
  const area=await loadCityArea(city,place);
  if(version!==selectionVersion.current)return;
  setCitySelection({city,place,area});
  setSearchDestination({place,area});
 };
 const openAttractionCity=async(attraction:Place,version:number)=>{
  try{
   const city=attraction.parentId?await api<Place>(`/places/${encodeURIComponent(attraction.parentId)}`):null;
   if(version!==selectionVersion.current)return;
   if(city?.kind==='city'&&Number.isFinite(city.lat)&&Number.isFinite(city.lng)){
    await locateCityArea(city,attraction,version);
    return;
   }
  }catch{
   if(version!==selectionVersion.current)return;
  }
  setSelected(attraction);
  toast(t('暂时无法定位景点所属城市','Could not locate the landmark’s city'));
 };
 useEffect(()=>{
  const receive=(e:MessageEvent<GlobeEvent>)=>{
   if(e.source!==iframe.current?.contentWindow||e.origin!==location.origin||e.data?.bridgeVersion!==1)return;
   const {event,data}=e.data;
   if(event==='rendererReady')markReady();
   if(event==='rendererError'){setReady(false);setGlobeError(true);}
   if(event==='cameraChanged'){camera.current=data;if(data.cityAreaActive===false)setCitySelection(null);}
   if(event==='placeSelected'){
    const version=++selectionVersion.current;
    pendingDestination.current=null;
    setSearchDestination(null);
    setPlaceError('');setBrowsingCountry(null);setBrowserCity(null);
    if(data.place){
     const place=data.place as Place;
     setUnknownCountry(null);
     setSelected(place);
    }
    else if(data.geoName){
     const name=String(data.geoName);const unknown={name,lat:Number(data.lat)||0,lng:Number(data.lng)||0};
     api<{items:Place[]}>(`/places?q=${encodeURIComponent(name)}&kind=country`).then(r=>{
      if(version!==selectionVersion.current)return;
      const exact=r.items.find(p=>p.name.en.toLowerCase()===name.toLowerCase()||(p.aliases||[]).some(alias=>alias.toLowerCase()===name.toLowerCase()));
      if(exact){setUnknownCountry(null);setSelected(exact);}else{setSelected(null);setUnknownCountry(unknown);}
     }).catch(error=>{if(version===selectionVersion.current){setSelected(null);setUnknownCountry(unknown);setPlaceError(errorMessage(error));}});
    }
   }
  };
  window.addEventListener('message',receive);return()=>window.removeEventListener('message',receive);
 },[]);
 const focusDestination=(place:Place,waitForActivation=false)=>{
  pendingDestination.current=null;
  if(ready&&!waitForActivation)command('focusPlace',{place});
  else pendingDestination.current=place;
 };
 const choose=(place:Place)=>{
  const version=++selectionVersion.current;
  setShowSearch(false);setUnknownCountry(null);setBrowsingCountry(null);setBrowserCity(null);
  if(place.kind==='attraction'){
   pendingDestination.current=null;
   setSelected(null);
   void openAttractionCity(place,version);
   return;
  }
  setSelected(place);
  focusDestination(place,!!browsingCountry&&active);
 };
 const locateSearchResult=async(place:Place)=>{
  const version=++selectionVersion.current;
  pendingDestination.current=null;
  setShowSearch(false);setUnknownCountry(null);setBrowsingCountry(null);setBrowserCity(null);setSelected(null);
  if(place.kind==='attraction'){await openAttractionCity(place,version);return;}
  const name=place.country.trim().toLowerCase();
  const matches=(candidate:Place)=>candidate.kind==='country'&&(
   candidate.id===place.parentId||[candidate.name.en,candidate.name.zh,candidate.country,...(candidate.aliases||[])].some(alias=>alias.toLowerCase()===name)
  );
  try{
   const country=place.kind==='country'?place:catalog.data?.find(matches)??
    (await api<{items:Place[]}>(`/places?q=${encodeURIComponent(place.country)}&kind=country`)).items.find(matches);
   if(version!==selectionVersion.current)return;
   if(country){setSearchDestination({place:country});return;}
  }catch{
   if(version!==selectionVersion.current)return;
  }
  toast(t('暂时无法定位所属国家','Could not locate the country'));
 };
 const clearCountryFocus=()=>{pendingDestination.current=null;setSearchDestination(null);setCitySelection(null);command('clearCountryFocus',{});};
 const showCityOnGlobe=(city:Place)=>{
  const version=++selectionVersion.current;
  pendingDestination.current=null;
  setSelected(null);setBrowserCity(null);setBrowsingCountry(null);
  void locateCityArea(city,city,version);
 };
 const openSearch=()=>{selectionVersion.current++;setSearchDestination(null);setShowSearch(true);};
 const cityForDetails=browserCity||(selected?.kind!=='country'?selected:null);
 const favorite=async()=>{const city=cityForDetails;if(!city||city.kind!=='city'||saving)return;if(!requireAuth(()=>void favorite()))return;setSaving(true);const exists=favoriteIds.includes(city.id);try{await send(`/favorites/${city.id}`,undefined,exists?'DELETE':'PUT');setFavoriteIds(ids=>exists?ids.filter(id=>id!==city.id):[...ids,city.id]);toast(exists?t('已取消收藏','Removed from your places'):t('已收藏这座城市','City saved to your favorites'));}catch(e){toast(errorMessage(e));}finally{setSaving(false);}};
 return <section className={`explore-page pure-earth ${peopleCity?'is-discovering':''}`} aria-label={t('探索地球','Explore the world')}>
  <button className="search-pill home-search" aria-label={t('搜索国家、城市、景点','Search countries, cities and landmarks')} onClick={()=>{clearCountryFocus();openSearch();}}><span className="home-search-field"><Search size={18} aria-hidden="true"/><span>{t('搜索国家、城市、景点','Search countries, cities and landmarks')}</span></span></button>
  <div className="earth-stage">
   {!entranceFinished&&<div className="starlight globe-entrance-background" aria-hidden="true"/>}
   <div className="globe-entrance-scene" data-entrance={entranceFinished?'settled':ready?'revealing':'waiting'}>
    <iframe key={globeVersion} ref={iframe} title={t('可交互地球','Interactive globe')}
     src="/globe/index.html" className="globe-frame" loading="eager" aria-hidden={!ready&&!entranceFinished}
     tabIndex={!ready&&!entranceFinished?-1:undefined}
     onLoad={()=>{setFrameLoad(load=>load+1);if(frameReady())markReady();}} onError={()=>setGlobeError(true)}/>
    {!entranceFinished&&<div className="globe-entrance-visual" aria-hidden="true">
     <div className="globe-entrance-orb">
      <div className="globe-entrance-grid"><i/><i/><i/></div>
      <div className="globe-entrance-scan"/>
     </div>
    </div>}
    {!ready&&!globeError&&((!entranceFinished&&slowBoot)||offerRetry)&&<div className="globe-entrance-status">
     <span role="status">{t('正在加载地球','Loading the globe')}</span>
     {offerRetry&&<Button kind="secondary" className="globe-entrance-retry" onClick={retryGlobe}>{t('重新加载地球','Reload globe')}</Button>}
    </div>}
   </div>
   {globeError&&<button className="globe-fallback" aria-label={t('重新加载地球','Reload globe')}
    onClick={retryGlobe}><Globe2 size={120}/><span>{t('点击重新加载地球','Tap to reload the globe')}</span></button>}
  </div>
  {citySelection&&!showSearch&&!selected&&!browsingCountry&&!peopleCity&&!storyCity&&<aside className="globe-city-selection">
   <div>
    <strong>{citySelection.city.name[locale]}</strong>
    <span>{citySelection.area.boundaryUrl?t('城市行政范围','City limits'):t('城市周边范围（示意）','City vicinity (approximate)')}</span>
    {citySelection.area.feature.properties&&<small>{citySelection.area.feature.properties.source} · {citySelection.area.feature.properties.year} · <a href={citySelection.area.feature.properties.sourceUrl} target="_blank" rel="noreferrer">geoBoundaries</a> · <a href={citySelection.area.feature.properties.licenseUrl} target="_blank" rel="noreferrer">{citySelection.area.feature.properties.license}</a> · <a href={citySelection.area.boundaryUrl} download>{t('边界数据','Boundary data')}</a></small>}
   </div>
   <IconButton label={t('取消城市高亮','Clear city highlight')} onClick={clearCountryFocus}><X size={17}/></IconButton>
  </aside>}
  <SlidePresence>{active&&showSearch&&<ExploreSearch onClose={()=>setShowSearch(false)} onChoose={locateSearchResult}/>}</SlidePresence>
  {selected?.kind==='country'&&!browsingCountry&&!showSearch&&!peopleCity&&!storyCity&&<CountryDialog key={selected.id} country={selected} onClose={()=>{setSelected(null);clearCountryFocus();}} onBrowse={country=>setBrowsingCountry({country,index:0})}/>}
  {unknownCountry&&!browsingCountry&&!showSearch&&<Modal title={unknownCountry.name} className="country-info-modal" onClose={()=>{setUnknownCountry(null);clearCountryFocus();}} footer={<Button onClick={()=>setBrowsingCountry({country:{name:{zh:unknownCountry.name,en:unknownCountry.name}},index:0})}>{t('浏览城市','Browse cities')}<ArrowRight size={18}/></Button>}><div className="unknown-country"><MapPin size={27}/><p>{t('这个国家的详细图片与介绍尚未收录。','Detailed images and information for this country are not available yet.')}</p><ErrorBox message={placeError||catalog.error}/><Button kind="secondary" onClick={()=>openSearch()}><Search size={16}/>{t('探索已收录地点','Explore available places')}</Button></div></Modal>}
  <SlidePresence>{browsingCountry&&!showSearch&&!peopleCity&&!storyCity&&<CountryCities key={browsingCountry.country.id||browsingCountry.country.name.en} country={browsingCountry.country} initialIndex={browsingCountry.index} inert={!!browserCity} onIndexChange={index=>setBrowsingCountry(value=>value?{...value,index}:value)} onClose={()=>setBrowsingCountry(null)} onChoose={city=>{setBrowserCity(city);focusDestination(city);}} onSearch={()=>openSearch()}/>}</SlidePresence>
  {active&&appViewport.current&&createPortal(<SlidePresence>{cityForDetails&&!showSearch&&!peopleCity&&!storyCity&&<div className="city-detail-layer"><CitySheet place={cityForDetails} favorite={favoriteIds.includes(cityForDetails.id)} busy={saving} onFavorite={favorite} onClose={()=>{pendingDestination.current=null;browserCity?setBrowserCity(null):setSelected(null);}} backLabel={browserCity?t('返回城市列表','Back to city list'):undefined} onChoose={choose} onSearch={openSearch} onPeople={setPeopleCity} onStories={setStoryCity} onGlobe={showCityOnGlobe}/></div>}</SlidePresence>,appViewport.current)}
  {peopleCity&&<PeopleCards city={peopleCity} onClose={()=>setPeopleCity(null)}/>}
  {storyCity&&<div className="full-overlay"><Stories city={storyCity} onClose={()=>setStoryCity(null)}/></div>}
 </section>;
}

function CitySheet({place,favorite,busy,onFavorite,onClose,backLabel,onChoose,onPeople,onStories,onSearch,onGlobe}:{place:Place;favorite:boolean;busy:boolean;onFavorite:()=>void;onClose:()=>void;backLabel?:string;onChoose:(place:Place)=>void;onPeople:(place:Place)=>void;onStories:(place:Place)=>void;onSearch:()=>void;onGlobe:(place:Place)=>void}){
 const {locale,t}=useApp();
 const details=useLoad(()=>api<Place>(`/places/${encodeURIComponent(place.id)}`),[place.id]);
 const current=details.data||place;
 const children=useLoad(async()=>place.kind==='attraction'&&place.parentId?[await api<Place>(`/places/${place.parentId}`)]:[],[place.id]);
 return <Sheet className={place.kind==='city'?'city-details-page compact-city-details':'city-details-page'} label={current.name[locale]} onClose={onClose}>
  <div className={`place-details kind-${place.kind}`}>
   <div className="place-detail-toolbar"><button onClick={onClose}><ArrowLeft size={17}/>{backLabel||t('返回地球','Back to globe')}</button><span>{place.kind==='city'&&<IconButton label={t('在地球上查看','View on globe')} onClick={()=>onGlobe(current)}><MapPin size={18}/></IconButton>}<IconButton label={t('搜索地点','Search places')} onClick={()=>onSearch()}><Search size={18}/></IconButton></span></div>
   <div className="place-detail-content">
    {current.image&&<div className="city-cover place-detail-cover"><Cover src={current.image} alt={current.name[locale]}/></div>}
    <div className="city-title-row"><div><span className="eyebrow">{current.country}</span><h2>{current.name[locale]}</h2>{locale==='zh'&&current.name.en!==current.name.zh&&<span className="place-secondary-name">{current.name.en}</span>}</div>{place.kind==='city'&&<IconButton label={favorite?t('取消收藏','Unsave'):t('收藏城市','Save city')} onClick={onFavorite} disabled={busy} className={favorite?'is-saved':''}><Bookmark size={24} fill={favorite?'currentColor':'none'}/></IconButton>}</div>
    <div className="place-detail-description" tabIndex={place.kind==='city'?0:undefined}>{current.description[locale]?current.description[locale].split(/\n\s*\n/).map((paragraph,i)=><p key={i}>{paragraph}</p>):<p className="muted">{t('详细介绍正在整理中。','More information is being prepared.')}</p>}</div>
    <ErrorBox message={details.error} retry={details.reload}/>
    {place.kind==='city'&&<div className="city-actions"><Button onClick={()=>onPeople(current)}><Users size={18}/>{t('找当地人','Meet the locals')}<ArrowRight size={17}/></Button><Button kind="secondary" onClick={()=>onStories(current)}>{t('城市故事','City stories')}</Button></div>}
   </div>
   {children.loading&&place.kind!=='city'&&<Loading/>}<ErrorBox message={children.error} retry={children.reload}/>
   <div>{children.data?.map(child=><button key={child.id} className="place-result" onClick={()=>onChoose(child)}><Cover src={child.image} alt={child.name[locale]}/><span><strong>{child.name[locale]}</strong><small>{child.description[locale].slice(0,65)}</small></span><ArrowRight size={18}/></button>)}</div>
  </div>
 </Sheet>;
}

function PeopleCards({city,onClose}:{city:Place;onClose:()=>void}){
 const {t,locale,requireAuth,toast,openProfile,conversationAdded}=useApp();const [feed,setFeed]=useState<PeopleFeed|null>(null);const [index,setIndex]=useState(0);const [error,setError]=useState('');const [feedError,setFeedError]=useState('');const [loading,setLoading]=useState(true);const loadedCursor=useRef<string|null>(null);const generation=useRef(0);const [rangeOpen,setRangeOpen]=useState(false);const [cityIds,setCityIds]=useState<string[]>([city.id]);const [coverage,setCoverage]=useState<'any'|'all'>('any');
 const load=async(reset=false)=>{const requestGeneration=reset?++generation.current:generation.current;setLoading(true);setFeedError('');if(reset){setFeed(null);setIndex(0);loadedCursor.current=null;}try{const query=!reset&&feed?`?feedId=${encodeURIComponent(feed.feedId)}&cursor=${encodeURIComponent(feed.nextCursor||'')}`:`?cityIds=${encodeURIComponent(cityIds.join(','))}&coverage=${coverage}`;const result=await api<PeopleFeed>(`/cities/${city.id}/people-feed${query}`);if(requestGeneration!==generation.current)return;setFeed(prev=>!reset&&prev?{...result,items:[...prev.items,...result.items.filter(p=>!prev.items.some(q=>q.id===p.id))]}:result);if(reset)setIndex(0);}catch(e){if(requestGeneration===generation.current)setFeedError(errorMessage(e));}finally{if(requestGeneration===generation.current)setLoading(false);}};
 useEffect(()=>{void load(true);},[city.id,cityIds.join(','),coverage]);
 useEffect(()=>{if(feed&&feed.items.length-index<=3&&feed.nextCursor&&loadedCursor.current!==feed.nextCursor&&!loading){loadedCursor.current=feed.nextCursor;void load();}},[index,feed,loading]);
 // Warm the next portraits while the current card is on screen so a swipe never
 // waits on a fresh image request (demo photos used to take seconds to appear).
 useEffect(()=>{for(const next of (feed?.items??[]).slice(index+1,index+3))if(next?.avatar){const image=new Image();image.decoding='async';image.src=next.avatar;}},[feed,index]);
 useEffect(()=>()=>{generation.current++;},[]);
 const person=feed?.items[index];
 const advance=()=>setIndex(n=>n+1);
 const join=async()=>{if(!person)return false;const requestGeneration=generation.current;setError('');try{await send<Conversation>('/conversations/direct',{userId:person.id,cityId:cityIds.find(id=>person.cityIds.includes(id))||city.id});conversationAdded();toast(t('已加入对话，继续认识下一位','Added to chats. Keep exploring.'));return requestGeneration===generation.current;}catch(e){if(requestGeneration===generation.current)setError(errorMessage(e));return false;}};
 const resumeSwipe=useRef<()=>void>(()=>{});
 const swipe=useSwipeDeck(person?.id,()=>requireAuth(()=>resumeSwipe.current()),join,advance);resumeSwipe.current=()=>void swipe.choose(1);
 return <div className="people-overlay">
  <PageHeader title={cityIds.length>1?t(`${cityIds.length} 个城市`,`${cityIds.length} cities`):city.name[locale]} back={onClose} actions={<button className="random-label" disabled={swipe.busy} aria-label={t('相遇范围','Places')} onClick={()=>setRangeOpen(true)}><SlidersHorizontal size={20}/></button>}/>
  {loading&&!person?<Loading/>:person?<>
   <div className="people-deck" ref={swipe.root} data-phase={swipe.phase}>
    {feed?.items.slice(index+1,index+3).map((next,depth)=><article className={`person-card deck-back depth-${depth+1}`} key={next.id} aria-hidden="true"><Cover src={next.avatar} alt=""/></article>)}
    <article ref={swipe.card} className="person-card deck-front" onPointerDown={swipe.onPointerDown} onPointerMove={swipe.onPointerMove} onPointerUp={swipe.onPointerUp} onPointerCancel={swipe.onPointerCancel}>
     <div className="person-photo">
      <Cover src={person.avatar} alt={person.name}/><div className="person-photo-shade"/>
      <div className="person-photo-name"><h2>{person.name}</h2><span>{/^(demo-|load-)/.test(person.id)?t('AI 演示人物','AI demo profile'):person.accountType==='agency'?person.providerStatus==='approved'?<><Trophy size={13}/>{t('认证旅行社','Certified agency')}</>:<>{person.providerStatus==='pending'?t('旅行社认证审核中','Agency certification pending'):t('旅行社认证未通过','Agency certification not passed')}</>:person.providerStatus==='approved'&&<><Check size={13}/>{t('资料已审核','Profile reviewed')}</>}</span>{(person.rating!==undefined||person.priceRange)&&<p className="person-meta">{[person.rating!==undefined?`★ ${person.rating}`:'',person.priceRange?`${person.priceRange.currency} ${person.priceRange.min}–${person.priceRange.max} / ${t(...unitLabels[person.priceRange.unit])}`:''].filter(Boolean).join(' · ')}</p>}{person.tags.length>0&&<p className="person-interests">{person.tags.slice(0,2).join(' · ')}</p>}</div>
      <button className="person-details" aria-label={t('查看主页','View profile')} disabled={swipe.busy} onClick={()=>openProfile(person.id)}><Info size={24}/></button>
      <span className="swipe-stamp yes">{t('聊一聊','LET’S TALK')}</span><span className="swipe-stamp no">{t('略过','PASS')}</span>
     </div>
    </article>
   </div>
   <ErrorBox message={error}/><ErrorBox message={feedError} retry={()=>void load()}/>
  </>:<><ErrorBox message={feedError} retry={()=>void load(!feed)}/>{!loading&&<Empty title={t(feed?.items.length?'这一轮，先到这里':'这座城市正在等待相遇',feed?.items.length?'A lovely place to pause':'Someone new is on the way')} description={t('可以重新开始，或去另一个城市看看。','Start a new round, or explore another city.')} action={<Button onClick={()=>{loadedCursor.current=null;void load(true);}}>{t('重新开始','A fresh round')}<ArrowRight size={16}/></Button>}/>}</>}
  {rangeOpen&&<PeopleRange city={city} selected={cityIds} coverage={coverage} onClose={()=>setRangeOpen(false)} onApply={(ids,mode)=>{setCityIds(ids);setCoverage(mode);setRangeOpen(false);}}/>}
 </div>;
}

function PeopleRange({city,selected,coverage,onClose,onApply}:{city:Place;selected:string[];coverage:'any'|'all';onClose:()=>void;onApply:(ids:string[],mode:'any'|'all')=>void}){
 const {t,locale}=useApp();const places=useLoad(()=>api<{items:Place[]}>('/places?kind=city'),[]);const [ids,setIds]=useState(selected);const [mode,setMode]=useState(coverage);
 return <Modal title={t('这次想去哪里','Where will this journey take you?')} onClose={onClose}><div className="form-stack"><p className="muted">{t('选定地点后，在符合服务范围的人中随机相遇。','Meet people at random within the places they can cover.')}</p><label>{t('城市','Places')}<div className="city-checkboxes">{places.data?.items.map(place=><label key={place.id}><input type="checkbox" checked={ids.includes(place.id)} disabled={place.id===city.id} onChange={e=>setIds(a=>e.target.checked?[...a,place.id]:a.filter(id=>id!==place.id))}/>{place.name[locale]}</label>)}</div></label><label>{t('寻找方式','Find people')}<select value={mode} onChange={e=>setMode(e.target.value as 'any'|'all')}><option value="any">{t('分别找人：任一城市提供服务','Separate locals: covers any selected city')}</option><option value="all">{t('一人全程：覆盖全部城市','One person: covers every selected city')}</option></select></label><ErrorBox message={places.error}/><Button onClick={()=>onApply(Array.from(new Set([city.id,...ids])),mode)}>{t('开始新一轮相遇','Start a fresh round')}<ArrowRight size={16}/></Button></div></Modal>;
}
