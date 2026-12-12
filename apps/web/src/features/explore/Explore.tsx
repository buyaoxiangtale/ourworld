import {contentLocale,placeText} from '@yotrip/contracts';
import {SlidePresence} from '../../SlidePresence';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {createPortal} from 'react-dom';
import { ArrowLeft, ArrowRight, Bookmark, Check, Globe2, Info, List, MapPin, MessageCircle, RotateCcw, Search, Trophy, Users, X } from 'lucide-react';
import type { GlobeCommand, GlobeEvent, CityMapLabel, PeopleFeed, Place, Conversation } from '@yotrip/contracts';
import { ApiError, api, getSession, send } from '../../api';
import { countryName, unitLabels } from '../../i18n';
import { useApp } from '../../context';
import { errorMessage, useLoad, useRealtime } from '../../hooks';
import { Avatar, Button, Cover, EarthSpinner, ErrorBox, IconButton, Loading, Modal, PageHeader, Sheet } from '../../ui';
import { useSwipeDeck } from './useSwipeDeck';
import {CountryDialog} from './CountryDialog';
import {ExploreSearch} from './ExploreSearch';
import {CountryCities,type CountryTarget} from './CountryCities';
import {PlaceDetailsLoading} from './PlaceDetailsLoading';
import {useCountryDetails} from './useCountryDetails';
import {cityCameraBounds,findCityAt,loadCityArea,type CityArea} from './city-map';
import {addGuestContact,MAX_GUEST_CONTACTS} from '../chat/pending-contacts';

type MapDestination={place:Place;area?:CityArea;centerOnPlace?:boolean;cityLabel?:CityMapLabel};
export type CityDestination={place:Place;view:'details'|'map'};

export function Explore({active,appViewport,onEntranceFinished,cityDestination,onCityDestinationHandled,onReturnToSavedCities,onOpenCityStories,onGlobePlace}:{
 active:boolean;appViewport:RefObject<HTMLElement|null>;onEntranceFinished:()=>void;
 cityDestination:CityDestination|null;onCityDestinationHandled:()=>void;onReturnToSavedCities:()=>void;
 onOpenCityStories:(city:Place)=>void;
 onGlobePlace:(place:Place|null)=>void;
}){
 const {t,locale,user,requireAuth,toast}=useApp();
 const iframe=useRef<HTMLIFrameElement>(null);
 const [ready,setReady]=useState(false);const [globeError,setGlobeError]=useState(false);
 const [entranceFinished,setEntranceFinished]=useState(false);
 const [offerRetry,setOfferRetry]=useState(false);
 const [globeVersion,setGlobeVersion]=useState(0);const [frameLoad,setFrameLoad]=useState(0);const recoveryAttempts=useRef(0);
 const activatedGlobe=useRef<HTMLIFrameElement|null>(null);
 const [showSearch,setShowSearch]=useState(false);
 useEffect(()=>{if(!active)setShowSearch(false);},[active]);
 const [citySelection,setCitySelection]=useState<MapDestination|null>(null);
 const [searchDestination,setSearchDestination]=useState<MapDestination|null>(null);
 const [selection,setSelection]=useState<{place:Place;fromSavedCities?:boolean}|null>(null);
 const selected=selection?.place;
 const [unknownCountry,setUnknownCountry]=useState<CountryTarget|null>(null);
 const [browsingCountry,setBrowsingCountry]=useState<{country:CountryTarget;index:number}|null>(null);
 const [peopleCity,setPeopleCity]=useState<Place|null>(null);
 const [favoriteIds,setFavoriteIds]=useState<string[]>([]);const [saving,setSaving]=useState(false);const [placeError,setPlaceError]=useState('');
 const [placeLookup,setPlaceLookup]=useState<{kind:'country'|'city';version:number}|null>(null);
 const camera=useRef<Record<string,unknown>|null>(null);
 const favoritesRequest=useRef(0);
 const selectionVersion=useRef(0);
 const nextSelection=()=>{
  setPlaceLookup(null);
  return ++selectionVersion.current;
 };
 const finishLookup=(version:number)=>setPlaceLookup(current=>current?.version===version?null:current);
 const mapPlaces=useRef<Place[]>([]);
 const catalog=useLoad(async()=>{const [countries,cities]=await Promise.all([api<{items:Place[]}>('/places?kind=country'),api<{items:Place[]}>('/places?kind=city')]);return [...countries.items,...cities.items];},[]);
 const {details:countryDetails,load:loadCountry,lookup:lookupCountry}=useCountryDetails();
 const command=(event:GlobeCommand['event'],data:Record<string,unknown>)=>iframe.current?.contentWindow?.postMessage({bridgeVersion:1,event,data} satisfies GlobeCommand,location.origin);
 const reportPlace=(place?:Place)=>{
  onGlobePlace(place?.kind==='city'||place?.kind==='country'?place:null);
 };
 const reloadGlobe=()=>{setReady(false);setGlobeError(false);setOfferRetry(false);setGlobeVersion(version=>version+1);};
 const retryGlobe=()=>{recoveryAttempts.current=0;reloadGlobe();};
 const frameReady=()=>{
  try {
   const frame=iframe.current?.contentWindow as (Window&{YoTripGlobe?:{ready?:boolean}})|null;
   return frame?.YoTripGlobe?.ready===true;
  } catch {
   return false;
  }
 };
 const markReady=()=>{recoveryAttempts.current=0;setReady(true);setGlobeError(false);setOfferRetry(false);};
 useEffect(()=>{
  if(entranceFinished||!ready)return;
  const timer=window.setTimeout(()=>{setEntranceFinished(true);onEntranceFinished();},460);
  return()=>clearTimeout(timer);
 },[entranceFinished,ready,onEntranceFinished]);
 useEffect(()=>{
  setFavoriteIds([]);
  if(!user)return;
  const refresh=()=>{
   const request=++favoritesRequest.current;
   api<{items:Place[]}>('/favorites').then(({items})=>{
    if(request===favoritesRequest.current)setFavoriteIds(items.map(place=>place.id));
   }).catch(()=>{});
  };
  refresh();
  window.addEventListener('yotrip:favorites',refresh);
  return()=>{favoritesRequest.current++;window.removeEventListener('yotrip:favorites',refresh);};
 },[user?.id]);
 useEffect(()=>{
  mapPlaces.current=catalog.data||[];
  if(ready)command('setMarkers',{places:mapPlaces.current,locale,cityDetail:true});
 },[ready,frameLoad,catalog.data,locale]);
 const globeActive=active&&!peopleCity&&!browsingCountry;
 useEffect(()=>{
  if(!ready)return;
  // An existing renderer retains its pose across activation changes.
  const newGlobe=activatedGlobe.current!==iframe.current;
  activatedGlobe.current=iframe.current;
  command('setActive',{active:globeActive,covered:showSearch});
  if(newGlobe&&citySelection&&!searchDestination){
   const {place,area,centerOnPlace,cityLabel}=citySelection;
   command('focusPlace',{place,locateOnly:true,area:area?.feature,bounds:cityCameraBounds(place),centerOnPlace,cityLabel});
  }else if(newGlobe&&camera.current)command('restoreCamera',camera.current);
 },[globeActive,ready,frameLoad,showSearch]);
 useEffect(()=>{
  if(!ready||!globeActive||!searchDestination)return;
  const {place,area,centerOnPlace}=searchDestination;
  command('focusPlace',{place,locateOnly:true,area:area?.feature,bounds:cityCameraBounds(place),centerOnPlace});
  setSearchDestination(null);
 },[ready,globeActive,frameLoad,searchDestination]);
 useEffect(()=>{
  if(ready||globeError)return;
  // Keep the in-flight downloads alive on slow connections. The user can choose to retry.
  const timeout=window.setTimeout(()=>{if(frameReady())markReady();else setOfferRetry(true);},15000);
  return()=>clearTimeout(timeout);
 },[ready,globeError,globeVersion]);
 useEffect(()=>{if(!globeError||recoveryAttempts.current>=1)return;const timer=window.setTimeout(()=>{recoveryAttempts.current++;reloadGlobe();},1000);return()=>clearTimeout(timer);},[globeError]);
 const applyFocusedBoundary=(place:Place,area:CityArea,cityLabel?:CityMapLabel)=>{
  setCitySelection(current=>({place,area,centerOnPlace:true,
   cityLabel:cityLabel??(current?.place.id===place.id?current.cityLabel:undefined)}));
  command('focusPlace',{place,area:area.feature,updateCityAreaOnly:true});
 };
 const locateCityArea=async(place:Place,version:number,centerOnPlace=false,cityLabel?:CityMapLabel)=>{
  const destination={place,centerOnPlace,cityLabel};
  setCitySelection(destination);
  if(centerOnPlace)command('focusPlace',{place,locateOnly:true,keepZoom:true,cityLabel});
  else setSearchDestination(destination);
  const area=await loadCityArea(place);
  if(!area||version!==selectionVersion.current)return;
  // Include the outline in a still-queued flight if the renderer is starting up.
  setSearchDestination(current=>current?.place.id===place.id?{...current,area}:current);
  setCitySelection(current=>current?.place.id===place.id?{...current,area}:current);
  command('focusPlace',{place,area:area.feature,updateCityAreaOnly:true});
 };
 useEffect(()=>{
  const receive=(e:MessageEvent<GlobeEvent>)=>{
   if(e.source!==iframe.current?.contentWindow||e.origin!==location.origin||e.data?.bridgeVersion!==1)return;
   const {event,data}=e.data;
   if(event==='rendererReady')markReady();
   if(event==='rendererError'){setReady(false);setGlobeError(true);}
   if(event==='countryLocked'){
    const version=nextSelection();
    const place=data.place as Place|undefined;
    reportPlace(place);
    if(place?.kind==='country')loadCountry(place);
    else if(typeof data.geoName==='string'&&data.geoName){
     void lookupCountry(data.geoName).promise.then(country=>{
      if(country&&version===selectionVersion.current)onGlobePlace(country);
     }).catch(()=>{});
    }
   }
   if(event==='cameraChanged'){
    camera.current=data;
    if('centerCountry' in data||data.cityAreaActive===false){
     // A pending atlas lookup must not replace a newer drag destination.
     nextSelection();
     reportPlace((data.centerCity??data.centerCountry) as Place|undefined);
    }
    if(data.cityAreaActive===false){
     setCitySelection(null);
     setSearchDestination(null);
    }else if(data.cityLabel&&typeof data.focusedCityId==='string'){
     const {focusedCityId}=data;
     const cityLabel=data.cityLabel as CityMapLabel;
     setCitySelection(current=>current?.place.id===focusedCityId?{...current,cityLabel}:current);
    }
   }
   if(event==='cityAreaTapped'&&typeof data.lng==='number'&&typeof data.lat==='number'){
    const version=nextSelection();
    const cityLocked=data.focusedLocalPlace===true;
    if(cityLocked)setPlaceLookup({kind:'city',version});
    const focusedCity=data.focusedCity as Place|undefined;
    const candidates=cityLocked?(focusedCity?[focusedCity]:[]):mapPlaces.current;
    void findCityAt(candidates,data.lng,data.lat).then(destination=>{
     if(version!==selectionVersion.current)return;
     if(!destination){
      if(cityLocked)command('clearCountryFocus',{});
      return;
     }
     const {place,area}=destination;
     reportPlace(place);
     if(cityLocked){
      if(data.focusedAreaReady!==true)applyFocusedBoundary(place,area);
      setPlaceError('');setBrowsingCountry(null);setUnknownCountry(null);
      setSelection({place});
      return;
     }
     setSearchDestination(null);setSelection(null);setUnknownCountry(null);
     setCitySelection({place,area,centerOnPlace:true});
     command('focusPlace',{place,locateOnly:true,keepZoom:true,area:area.feature});
    }).finally(()=>{if(cityLocked)finishLookup(version);});
   }
   if(event==='placeSelected'){
    const place=data.place as Place|undefined;
    if(place&&place.kind!=='country'&&place.kind!=='city')return;
    reportPlace(place);
    const version=nextSelection();
    setSearchDestination(null);
    setPlaceError('');setBrowsingCountry(null);
    if(place){
     setUnknownCountry(null);
     if(place.kind==='country')loadCountry(place);
     if(place.kind==='city'&&data.locateOnly===true){
      setSelection(null);
      void locateCityArea(place,version,true,data.cityLabel as CityMapLabel|undefined);
      return;
     }
     if(place.kind==='city'&&data.focusedAreaPending===true){
      const cityLabel=data.cityLabel as CityMapLabel|undefined;
      void loadCityArea(place).then(area=>{
       if(area&&version===selectionVersion.current)applyFocusedBoundary(place,area,cityLabel);
      });
     }
     setSelection({place});
    }
    else if(typeof data.geoName==='string'&&data.geoName){
     const name=data.geoName;
     const unknown={name:{en:name,zh:typeof data.geoNameZh==='string'&&data.geoNameZh.trim()?data.geoNameZh:name}};
     const openCountry=(country:Place|null)=>{onGlobePlace(country);setSelection(country?{place:country}:null);setUnknownCountry(country?null:unknown);};
     const lookup=lookupCountry(name);
     if(lookup.result!==undefined)openCountry(lookup.result);
     else{
      setPlaceLookup({kind:'country',version});
      void lookup.promise.then(country=>{
       if(version===selectionVersion.current)openCountry(country);
      },error=>{
       if(version===selectionVersion.current){openCountry(null);setPlaceError(errorMessage(error));}
      }).finally(()=>finishLookup(version));
     }
    }
   }
  };
  window.addEventListener('message',receive);return()=>window.removeEventListener('message',receive);
 },[]);
 const openPlace=async(place:Place,view:CityDestination['view']='map')=>{
  if(place.kind!=='city'&&place.kind!=='country')return;
  const version=nextSelection();
  setShowSearch(false);setUnknownCountry(null);setBrowsingCountry(null);setSearchDestination(null);
  setSelection(view==='details'?{place,fromSavedCities:true}:null);
  if(view==='details')return;
  reportPlace(place);
  setCitySelection(null);
  if(place.kind==='city')await locateCityArea(place,version);
  else setSearchDestination({place});
 };
 useLayoutEffect(()=>{
  if(!active||!cityDestination)return;
  setPeopleCity(null);
  setPlaceError('');
  void openPlace(cityDestination.place,cityDestination.view);
  onCityDestinationHandled();
 },[active,cityDestination,onCityDestinationHandled]);
 const clearCountryFocus=()=>{onGlobePlace(null);setSearchDestination(null);setCitySelection(null);command('clearCountryFocus',{});};
 // Canceling a search must preserve both the globe lock and the pending community filter.
 const openSearch=()=>setShowSearch(true);
 const leavePeople=()=>{
  nextSelection();
  setSearchDestination(null);
  setPeopleCity(null);
 };
 const returnToMap=()=>{
  leavePeople();
  setBrowsingCountry(null);
  setSelection(null);
  setUnknownCountry(null);
 };
 const returnToCityList=(city:Place)=>{
  leavePeople();
  if(browsingCountry)return;
  setSelection(null);
  const country=catalog.data?.find(place=>place.kind==='country'&&place.id===city.parentId)
   ??catalog.data?.find(place=>place.kind==='country'&&place.country===city.country);
  if(!country&&!city.parentId){openSearch();return;}
  const target=country??{id:city.parentId,name:{zh:city.country,en:city.country}};
  setBrowsingCountry({country:target,index:0});
 };
 const cityForDetails=selected?.kind==='city'?selected:null;
 const closeCityDetails=()=>{
  setSelection(null);
  if(selection?.fromSavedCities)onReturnToSavedCities();
 };
 const hideCountryCities=!!peopleCity;
 const hideCountryInfo=!active||!!browsingCountry||showSearch||hideCountryCities;
 const showCityDetails=active&&!browsingCountry&&!showSearch&&!hideCountryCities;
 const favorite=async(city:Place,save:boolean)=>{
  if(saving||!requireAuth(()=>void favorite(city,save)))return;
  const account=getSession()?.user.id;
  setSaving(true);
  try{
   await send(`/favorites/${encodeURIComponent(city.id)}`,undefined,save?'PUT':'DELETE');
   if(getSession()?.user.id!==account)return;
   setFavoriteIds(ids=>save?[...new Set([...ids,city.id])]:ids.filter(id=>id!==city.id));
   window.dispatchEvent(new Event('yotrip:favorites'));
   toast(save?t('已收藏这座城市','City saved to your favorites'):t('已取消收藏','Removed from your places'));
  }catch(e){toast(errorMessage(e),'error');}finally{setSaving(false);}
 };
 return <section className={`explore-page pure-earth ${peopleCity?'is-discovering':''}`} aria-label={t('探索地球','Explore the world')}>
  <button className="search-pill home-search" aria-label={t('搜索国家或城市','Search countries or cities')} onClick={openSearch}><span className="home-search-field"><Search size={18} aria-hidden="true"/><span>{t('搜索国家或城市','Search countries or cities')}</span></span></button>
  <div className="earth-stage">
   {!entranceFinished&&<div className="starlight globe-entrance-background" aria-hidden="true"/>}
   <div className="globe-entrance-scene" data-entrance={entranceFinished?'settled':ready?'revealing':'waiting'}>
    <iframe key={globeVersion} ref={iframe} title={t('可交互地球','Interactive globe')}
     src="/globe/index.html" className="globe-frame" loading="eager" aria-hidden={!ready&&!entranceFinished}
     tabIndex={!ready&&!entranceFinished?-1:undefined}
     onLoad={()=>{setFrameLoad(load=>load+1);if(frameReady())markReady();}} onError={()=>setGlobeError(true)}/>
    {active&&!ready&&!globeError&&<div className="globe-entrance-status">
     <Loading key={globeVersion} fromNavigationStart={globeVersion===0} className="globe-entrance-loading" label={t('正在加载地球','Loading the globe')} showLabel/>
     {offerRetry&&<Button kind="secondary" className="globe-entrance-retry" onClick={retryGlobe}>{t('重新加载地球','Reload globe')}</Button>}
    </div>}
   </div>
   {globeError&&<button className="globe-fallback" aria-label={t('重新加载地球','Reload globe')}
    onClick={retryGlobe}><Globe2 size={120}/><span>{t('点击重新加载地球','Tap to reload the globe')}</span></button>}
  </div>
  {active&&placeLookup&&<div className="map-details-loading"><PlaceDetailsLoading key={placeLookup.version} kind={placeLookup.kind}/></div>}
  {active&&<SlidePresence>{showSearch&&appViewport.current&&<ExploreSearch appViewport={appViewport.current} countries={catalog.data} onClose={()=>setShowSearch(false)} onChoose={openPlace}/>}</SlidePresence>}
  {selected?.kind==='country'&&<CountryDialog key={selected.id} country={selected} detail={countryDetails.get(selected.id)} hidden={hideCountryInfo} onRetry={()=>loadCountry(selected)} onClose={()=>{setSelection(null);clearCountryFocus();}} onBrowse={country=>setBrowsingCountry({country,index:0})}/>}
  {unknownCountry&&<Modal title={placeText(unknownCountry.name,locale)} hidden={hideCountryInfo} className="country-info-modal" modal={false} onClose={()=>{setUnknownCountry(null);clearCountryFocus();}} footer={<Button onClick={()=>setBrowsingCountry({country:unknownCountry,index:0})}>{t('浏览城市','Browse cities')}<ArrowRight size={18}/></Button>}><div className="unknown-country"><MapPin size={27}/><p>{t('这个国家的详细图片与介绍尚未收录。','Detailed images and information for this country are not available yet.')}</p><ErrorBox message={placeError||catalog.error}/><Button kind="secondary" onClick={()=>openSearch()}><Search size={16}/>{t('探索已收录地点','Explore available places')}</Button></div></Modal>}
  <SlidePresence>{browsingCountry&&<CountryCities key={browsingCountry.country.id||browsingCountry.country.name.en} country={browsingCountry.country} hidden={hideCountryCities} active={active&&!hideCountryCities&&!showSearch} initialIndex={browsingCountry.index} favoriteIds={favoriteIds} saving={saving} backLabel={selected?.kind!=='country'&&!unknownCountry?t('返回地图','Back to map'):undefined} onIndexChange={index=>setBrowsingCountry(value=>value?{...value,index}:value)} onClose={()=>setBrowsingCountry(null)} onFavorite={favorite} onPeople={setPeopleCity} onStories={onOpenCityStories} onMap={openPlace} onSearch={openSearch}/>}</SlidePresence>
  {appViewport.current&&createPortal(<SlidePresence>{cityForDetails&&<div className="city-detail-layer" hidden={!showCityDetails}><CitySheet key={cityForDetails.id} place={cityForDetails} active={showCityDetails} countries={catalog.data} favorite={favoriteIds.includes(cityForDetails.id)} busy={saving} onFavorite={()=>void favorite(cityForDetails,!favoriteIds.includes(cityForDetails.id))} backLabel={selection?.fromSavedCities?t('返回收藏城市','Back to saved cities'):undefined} onClose={closeCityDetails} onPeople={setPeopleCity} onStories={onOpenCityStories}/></div>}</SlidePresence>,appViewport.current)}
  {peopleCity&&<PeopleCards city={peopleCity} onClose={()=>setPeopleCity(null)} onMap={returnToMap} onCityList={()=>returnToCityList(peopleCity)}/>}
 </section>;
}

function CitySheet({place,active,countries,favorite,busy,backLabel,onFavorite,onClose,onPeople,onStories}:{place:Place;active:boolean;countries?:Place[];favorite:boolean;busy:boolean;backLabel?:string;onFavorite:()=>void;onClose:()=>void;onPeople:(place:Place)=>void;onStories:(place:Place)=>void}){
 const {locale,t}=useApp();
 const details=useLoad(()=>api<Place>(`/places/${encodeURIComponent(place.id)}`),[place.id]);
 const current=details.data||place;
 return <Sheet className="city-details-page compact-city-details" active={active} label={placeText(current.name,locale)} onClose={onClose} modal={false}>
  <div className="place-details kind-city">
   <div className="place-detail-toolbar">
    <button onClick={onClose}><ArrowLeft size={17}/>{backLabel??t('返回地球','Back to globe')}</button>
    {active&&details.loading&&<PlaceDetailsLoading kind="city"/>}
   </div>
   <div className="place-detail-content">
    {current.image&&<div className="city-cover place-detail-cover"><Cover src={current.image} alt={placeText(current.name,locale)}/></div>}
    <div className="city-title-row"><div><span className="eyebrow">{countryName(current,countries,locale)}</span><h2>{placeText(current.name,locale)}</h2></div><IconButton label={favorite?t('取消收藏','Unsave'):t('收藏城市','Save city')} onClick={onFavorite} disabled={busy} className={favorite?'is-saved':''}><Bookmark size={24} fill={favorite?'currentColor':'none'}/></IconButton></div>
    <div className="place-detail-description" tabIndex={0}>{current.description[contentLocale(locale)]?current.description[contentLocale(locale)].split(/\n\s*\n/).map((paragraph,i)=><p key={i}>{paragraph}</p>):<p className="muted">{t('详细介绍正在整理中。','More information is being prepared.')}</p>}</div>
    <ErrorBox message={details.error} retry={details.reload}/>
   </div>
   <div className="city-actions"><Button onClick={()=>onPeople(current)}><Users size={18}/>{t('寻觅当地人','Meet the locals')}<ArrowRight size={17}/></Button><Button kind="secondary" onClick={()=>onStories(current)}>{t('城市手记','City stories')}</Button></div>
  </div>
 </Sheet>;
}

function PeopleCards({city,onClose,onMap,onCityList}:{city:Place;onClose:()=>void;onMap:()=>void;onCityList:()=>void}){
 const {t,locale,requireAuth,toast,openProfile,conversationAdded}=useApp();const [feed,setFeed]=useState<PeopleFeed|null>(null);const [index,setIndex]=useState(0);const [error,setError]=useState('');const [feedError,setFeedError]=useState('');const [loading,setLoading]=useState(true);const loadedCursor=useRef<string|null>(null);const generation=useRef(0);
 const joiningPerson=useRef<string|undefined>(undefined);
 const feedAccount=useRef<string|undefined>(undefined);
 const recentContacts=useRef<{account?:string;ids:Set<string>}>({ids:new Set()});
 const contactIds=()=>{
  const account=getSession()?.user.id;
  if(recentContacts.current.account!==account)recentContacts.current={account,ids:new Set()};
  return recentContacts.current.ids;
 };
 const load=async(reset=false)=>{
  const account=getSession()?.user.id;
  reset=reset||feedAccount.current!==account;
  const requestGeneration=reset?++generation.current:generation.current;
  setLoading(true);setFeedError('');
  if(reset){feedAccount.current=account;joiningPerson.current=undefined;setFeed(null);setIndex(0);loadedCursor.current=null;}
  try{
   const query=!reset&&feed
    ?`?feedId=${encodeURIComponent(feed.feedId)}&cursor=${encodeURIComponent(feed.nextCursor||'')}`
    :'';
   const result=await api<PeopleFeed>(`/cities/${city.id}/people-feed${query}`);
   if(requestGeneration!==generation.current)return;
   const knownContacts=contactIds();
   const people=result.items.filter(person=>!/^(demo-|load-)/.test(person.id)&&!knownContacts.has(person.id));
   setFeed(previous=>({
    ...result,
    items:!reset&&previous
     ?[...previous.items,...people.filter(person=>!previous.items.some(item=>item.id===person.id))]
     :people,
   }));
  }catch(e){
   if(requestGeneration===generation.current)setFeedError(errorMessage(e));
  }finally{
   if(requestGeneration===generation.current)setLoading(false);
  }
 };
 useEffect(()=>{void load(true);},[city.id]);
 useRealtime(detail=>{
  const viewer=getSession()?.user.id;
  if(!viewer||!detail)return;
  if(detail.event==='people-feed.changed'){
   setError('');
   void load(true);
   return;
  }
  if(detail.event==='auth.ready'){
   if(feed&&!joiningPerson.current){contactIds().clear();void load(true);}
   return;
  }
  if(!['conversation.created','conversation.list-state','message.created','friendship.changed'].includes(detail.event))return;
  const {peerId,participantIds,senderId,state}=detail.data;
  if(detail.event==='message.created'&&senderId===viewer)return;
  const peer=typeof peerId==='string'?peerId:
   Array.isArray(participantIds)&&participantIds.includes(viewer)?participantIds.find(id=>id!==viewer):
   detail.event==='message.created'?senderId:undefined;
  if(typeof peer!=='string'||peer===viewer)return;
  if(state==='removed'&&(detail.event==='conversation.list-state'||detail.event==='friendship.changed')){
   contactIds().delete(peer);
   void load(true);
   return;
  }
  contactIds().add(peer);
  // A right swipe already advances this card after its exit animation.
  if(joiningPerson.current===peer)return;
  setFeed(current=>current&&{...current,items:current.items.filter((item,position)=>position<index||item.id!==peer)});
 });
 useEffect(()=>{if(feed&&feed.items.length-index<=3&&feed.nextCursor&&loadedCursor.current!==feed.nextCursor&&!loading){loadedCursor.current=feed.nextCursor;void load();}},[index,feed,loading]);
 // Warm the next portraits while the current card is on screen so a swipe never
 // waits on a fresh image request (demo photos used to take seconds to appear).
 useEffect(()=>{
  for(const next of (feed?.items??[]).slice(index+1,index+3)){
   const photo=next.cardPhoto||next.avatar;
   if(!photo)continue;
   const image=new Image();image.decoding='async';image.src=photo;
  }
 },[feed,index]);
 useEffect(()=>()=>{generation.current++;},[]);
 const person=feed?.items[index];
 const people=feed?.items??[];
 const roundComplete=people.length>0;
 const waitingForPeople=loading||(!feedError&&!!feed?.nextCursor&&loadedCursor.current!==feed.nextCursor);
 const advance=()=>{joiningPerson.current=undefined;setError('');if(feedAccount.current!==getSession()?.user.id){void load(true);return;}setIndex(n=>n+1);};
 const restart=()=>{setError('');void load(true);};
 const join=async()=>{
  if(!person)return false;
  if(!getSession()){
   const result=addGuestContact({id:person.id,name:person.name,avatar:person.avatar||person.cardPhoto||'',cityId:city.id,cityName:city.name});
   if(result==='full'){
    toast(t('游客最多保留 {0} 位待联系人。可在消息中移除一位再添加。','Guests can keep {0} pending contacts. Remove one in Messages to add another.',MAX_GUEST_CONTACTS),'error');
    return false;
   }
   toast(result==='added'?t('已加入待联系，可在消息中查看','Added to Pending contacts in Messages'):
    t('这位当地人已在待联系中','This local is already in Pending contacts'));
   return true;
  }
  joiningPerson.current=person.id;
  const requestGeneration=generation.current;
  const controller=new AbortController();
  let timer:number|undefined;
  setError('');
  try{
   const deadline=new Promise<never>((_,reject)=>{
    timer=window.setTimeout(()=>{
     const reason=new DOMException('Joining chat timed out','TimeoutError');
     controller.abort(reason);
     reject(reason);
    },8000);
   });
   const body=JSON.stringify({userId:person.id,cityId:city.id,restoreRemoved:true});
   const conversation=await Promise.race([api<Conversation>('/conversations/direct',{method:'POST',body,signal:controller.signal}),deadline]);
   if(requestGeneration===generation.current)contactIds().add(person.id);
   conversationAdded(conversation.id,person.id);
   toast(t('已加入对话，继续认识下一位','Added to chats. Keep exploring.'));
   return requestGeneration===generation.current;
  }catch(e){
   if(requestGeneration===generation.current){
    if(e instanceof ApiError&&e.code==='BLOCKED'){void load(true);return false;}
    if(contactIds().has(person.id))return true;
    joiningPerson.current=undefined;
    setError(errorMessage(e));
   }
   return false;
  }finally{window.clearTimeout(timer);}
 };
 const resumeSwipe=useRef<()=>void>(()=>{});
 const swipe=useSwipeDeck(person?.id,()=>!getSession()||requireAuth(()=>resumeSwipe.current()),join,advance,()=>{if(person)openProfile(person.id);});
 resumeSwipe.current=()=>void swipe.choose(1);
 const guide=person?.accountType==='guide'||person?.guideVerified===true;
 const agency=person?.accountType==='agency';
 const demo=person?.accountType==='demo'||/^(city-local-|demo-|load-)/.test(person?.id??'');
 const serviceApproved=person?.providerStatus==='approved'&&(guide||agency||demo);
 const priceRange=serviceApproved?person?.priceRange:undefined;
 const signature=person?.signature?.trim();
 const serviceBadge=demo?t('演示账号','Demo account'):
  !serviceApproved?null:agency?<><Trophy size={13}/>{t('认证旅行社','Certified agency')}</>:
  <><Check size={13}/>{t('专业向导','Professional guide')}</>;

 return <div className="people-overlay">
  <PageHeader title={placeText(city.name,locale)} back={onClose}/>
  {!person&&roundComplete&&!waitingForPeople&&!feedError&&<button type="button" className="people-map-dismiss" aria-label={t('返回地图','Back to map')} onClick={onMap}/>}
  {person?<>
   <div className="people-deck" ref={swipe.root} data-phase={swipe.phase}>
    {people.slice(index,index+3).map((candidate,depth)=>{
     const front=depth===0;
     return <article key={candidate.id} ref={front?swipe.card:undefined}
      className={front?'person-card deck-front':`person-card deck-back depth-${depth}`} aria-hidden={front?undefined:true}
      onPointerDown={front?swipe.onPointerDown:undefined} onPointerMove={front?swipe.onPointerMove:undefined}
      onPointerUp={front?swipe.onPointerUp:undefined} onPointerCancel={front?swipe.onPointerCancel:undefined}
      onLostPointerCapture={front?swipe.onLostPointerCapture:undefined} onDragStart={event=>event.preventDefault()}>
     <div className={front?'person-photo':'person-photo-preview'}>
      <Cover src={candidate.avatar||candidate.cardPhoto} thumbnail={candidate.avatar?candidate.cardPhoto:undefined} alt={front?candidate.name:''}/><div className="person-photo-shade"/>
      {front&&<>
      <div className="person-photo-name">
       <h2>{person.name}</h2>
       {serviceBadge&&<span>{serviceBadge}</span>}
       {priceRange&&<p className="person-meta">{priceRange.currency} {priceRange.min}–{priceRange.max} / {t(...unitLabels[priceRange.unit])}</p>}
       {signature&&<p className="person-signature">{signature}</p>}
      </div>
      <button className="person-details" aria-label={t('查看主页','View profile')} disabled={swipe.busy} onClick={()=>openProfile(person.id)}><Info size={24}/></button>
      <span className="swipe-indicator talk" aria-hidden="true"><MessageCircle size={104}/></span>
      <span className="swipe-indicator pass" aria-hidden="true"><X size={104}/></span>
      </>}
     </div>
     </article>;
    })}
    {swipe.phase==='connecting'&&<div className="people-connect-status" role="status">
     <EarthSpinner small/>{t('正在加入聊天','Joining chat')}
    </div>}
   </div>
   <ErrorBox message={error} retry={()=>void swipe.choose(1)}/><ErrorBox message={feedError} retry={()=>void load()}/>
  </>:<div className="people-feed-state">
   <div className="people-feed-panel">
    {waitingForPeople?<Loading className="people-feed-loading" label={t('正在寻找当地人','Finding locals')} showLabel small/>:feedError?<ErrorBox message={feedError} retry={()=>void load(!feed)}/>:<section className={`people-feed-result ${roundComplete?'people-round-complete':'people-feed-empty'}`}>
     <div className="round-summary">
      <div role="status">
       <h3>{roundComplete?t('已查看所有当地人','Round complete'):t('当前城市暂无当地人','No locals in this city yet')}</h3>
       <p>{roundComplete
        ?t('已浏览{1}的 {0} 位当地人',people.length===1?'You’ve seen {0} local in {1}.':'You’ve seen {0} locals in {1}.',people.length,placeText(city.name,locale))
        :t('去其他城市看看吧。','Try exploring another city.')}</p>
      </div>
      {roundComplete?<div className="round-portraits" aria-hidden="true">{people.slice(-3).map(local=><Avatar key={local.id} src={local.avatar} name={local.name} size="small"/>)}</div>
       :<span className="people-feed-empty-icon" aria-hidden="true"><MapPin size={18}/></span>}
     </div>
     <div className="round-actions">
      {roundComplete?<Button onClick={restart}><RotateCcw size={16} aria-hidden="true"/>{t('重新开始','Start a new round')}</Button>
       :<Button onClick={onCityList}><List size={16} aria-hidden="true"/>{t('返回城市列表','Back to city list')}</Button>}
      <Button kind="ghost" onClick={roundComplete?onCityList:onMap}>{roundComplete?t('换座城市','Change city'):t('返回地图','Back to map')}<ArrowRight size={15} aria-hidden="true"/></Button>
     </div>
    </section>}
   </div>
  </div>}
 </div>;
}
