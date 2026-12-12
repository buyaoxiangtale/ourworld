import {useLayoutEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Bookmark,LockKeyhole,MapPin,Search} from 'lucide-react';
import {cityPopularityOrder,type Place} from '@yotrip/contracts';
import {api} from '../../api';
import {useApp} from '../../context';
import {useLoad} from '../../hooks';
import {useDialogFocus} from '../../useDialogFocus';
import {Button,Cover,Empty,ErrorBox,IconButton,Loading} from '../../ui';

export type CountryTarget=Pick<Place,'name'>&{id?:string};

interface CountryCitiesProps {
 country:CountryTarget;
 hidden:boolean;
 active:boolean;
 initialIndex?:number;
 backLabel?:string;
 favoriteIds:readonly string[];
 saving:boolean;
 onIndexChange:(index:number)=>void;
 onClose:()=>void;
 onFavorite:(city:Place,saved:boolean)=>void;
 onPeople:(city:Place)=>void;
 onStories:(city:Place)=>void;
 onMap:(city:Place)=>void;
 onSearch:()=>void;
}

async function loadCountryCities(countryId?:string) {
 if(!countryId)return [];
 const {items}=await api<{items:Place[]}>(`/places?kind=city&parentId=${encodeURIComponent(countryId)}`);
 // The web client can roll out before the API starts returning ranked results.
 const rank=new Map(cityPopularityOrder(countryId).map((id,i)=>[id,i]));
 return items.sort((a,b)=>(rank.get(a.id)??rank.size)-(rank.get(b.id)??rank.size));
}

export function CountryCities({country,hidden,active,initialIndex=0,backLabel,favoriteIds,saving,onIndexChange,onClose,onFavorite,onPeople,onStories,onMap,onSearch}:CountryCitiesProps){
 const {locale,t}=useApp(),focus=useDialogFocus(onClose,active,false);
 const cities=useLoad(()=>loadCountryCities(country.id),[country.id]);
 const items=cities.data||[],track=useRef<HTMLDivElement>(null),current=useRef(initialIndex);
 const [index,setIndex]=useState(initialIndex),[dragging,setDragging]=useState(false);
 const atEnd=index===items.length,lastCity=index===items.length-1;
 const unlockTitle=t('更多城市待解锁','More cities coming soon');
 const gesture=useRef<{id:number;x:number;y:number;left:number;dragging:boolean}|null>(null);
 const nearest=()=>{
  const element=track.current;if(!element)return 0;
  const center=element.scrollLeft+element.clientWidth/2;let best=0,distance=Infinity;
  Array.from(element.children).forEach((child,i)=>{const card=child as HTMLElement,delta=Math.abs(card.offsetLeft+card.offsetWidth/2-center);if(delta<distance){best=i;distance=delta;}});
  return best;
 };
 const go=(next:number,smooth=true)=>{
  const element=track.current;if(!element)return;
  const target=Math.max(0,Math.min(next,items.length)),card=element.children[target] as HTMLElement|undefined;if(!card)return;
  element.scrollTo({left:Math.max(0,card.offsetLeft+card.offsetWidth/2-element.clientWidth/2),behavior:smooth&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
 };
 useLayoutEffect(()=>{
  const element=track.current;if(!active||!element||!items.length)return;
  const target=Math.max(0,Math.min(current.current,items.length));if(target!==current.current){current.current=target;setIndex(target);onIndexChange(target);}go(target,false);
  const observer=new ResizeObserver(()=>go(current.current,false));observer.observe(element);return()=>observer.disconnect();
 },[active,cities.data]);
 const finish=()=>{const active=gesture.current;if(!active)return;gesture.current=null;setDragging(false);if(active.dragging)go(nearest());};
 return <section ref={focus} className="country-cities-page" hidden={hidden} inert={!active} role="dialog" aria-modal="false" aria-label={t('浏览城市','Browse cities')} onKeyDown={event=>{
  if((event.target as HTMLElement).closest('[role="dialog"]')!==event.currentTarget)return;
  if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();go(index+(event.key==='ArrowLeft'?-1:1));}
 }}>
  <header className="country-cities-header">
   <IconButton label={backLabel??t('返回国家信息','Back to country information')} onClick={onClose}><ArrowLeft size={23}/></IconButton>
   <div><span>{country.name[locale]}</span><h1>{t('浏览城市','Browse cities')}</h1></div>
   <IconButton label={t('搜索国家或城市','Search countries or cities')} onClick={onSearch}><Search size={21}/></IconButton>
  </header>
  {cities.loading?<Loading/>:cities.error?<ErrorBox message={cities.error} retry={cities.reload}/>:items.length?<>
   <div ref={track} className={`country-city-track ${dragging?'is-dragging':''}`} tabIndex={0} aria-label={t('左右滑动浏览城市','Swipe left or right to browse cities')} onScroll={()=>{if(!active)return;const next=nearest();if(next!==current.current){current.current=next;setIndex(next);onIndexChange(next);}}}
    onPointerDown={event=>{if(event.pointerType==='touch'||event.button!==0||(event.target as HTMLElement).closest('button,a'))return;gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY,left:event.currentTarget.scrollLeft,dragging:false};}}
    onPointerMove={event=>{const active=gesture.current;if(!active||active.id!==event.pointerId)return;const x=event.clientX-active.x,y=event.clientY-active.y;if(!active.dragging){if(Math.abs(x)<8||Math.abs(x)<=Math.abs(y))return;active.dragging=true;event.currentTarget.setPointerCapture(event.pointerId);setDragging(true);}event.preventDefault();event.currentTarget.scrollLeft=active.left-x;}}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} onDragStart={event=>event.preventDefault()}>
    {items.map((city,i)=>{
     const saved=favoriteIds.includes(city.id);
     return <article className={`country-city-card ${i===index?'is-active':''}`} key={city.id} role="group" aria-label={t(`城市 ${i+1}，共 ${items.length} 座`,`City ${i+1} of ${items.length}`)} inert={i!==index}>
     <Cover src={city.image} alt={city.name[locale]}/>
     <div className="country-city-tools" role="group" aria-label={t('地图与收藏','Map and favorites')}>
      <IconButton label={t('在地图上查看','View on map')} onClick={()=>onMap(city)}><MapPin size={20} aria-hidden="true"/></IconButton>
      <IconButton label={saved?t('取消收藏','Unsave'):t('收藏城市','Save city')} aria-pressed={saved} disabled={saving} onClick={()=>onFavorite(city,!saved)}><Bookmark size={19} fill={saved?'currentColor':'none'} aria-hidden="true"/></IconButton>
     </div>
     <div className="country-city-card-content">
      <span className="country-city-location"><MapPin size={14}/>{country.name[locale]}</span>
      <h2>{city.name[locale]}</h2>
      {locale==='zh'&&<span className="country-city-english">{city.name.en}</span>}
      <p>{city.description[locale]||t('从这座城市，开始下一段旅程。','Begin your next journey here.')}</p>
      <div className="country-city-actions">
       <Button onClick={()=>onPeople(city)}>{t('寻觅当地人','Meet the locals')}</Button>
       <Button kind="secondary" onClick={()=>onStories(city)}>{t('城市手记','City stories')}</Button>
      </div>
     </div>
    </article>;})}
    <article className={`country-city-card country-city-unlock ${atEnd?'is-active':''}`} inert={!atEnd} role="group" aria-label={unlockTitle}>
     <div className="country-city-orbit" aria-hidden="true">
      <LockKeyhole size={34} strokeWidth={1.5}/>
     </div>
     <h2>{unlockTitle}</h2>
     <Button kind="secondary" onClick={onSearch}><Search size={16}/>{t('探索其他地点','Explore other places')}</Button>
    </article>
   </div>
   <footer className="country-city-controls">
    <IconButton label={t('上一座城市','Previous city')} disabled={index===0} onClick={()=>go(index-1)}><ArrowLeft size={22}/></IconButton>
    <div>
     <span aria-live="polite" aria-atomic="true">{atEnd?t(`已收录 ${items.length} 座城市`,`${items.length} ${items.length===1?'city':'cities'} available`):`${index+1} / ${items.length}`}</span>
     <p>{atEnd?t('向右滑动，回看城市','Swipe right to revisit cities'):lastCity?t('向左滑动，查看更多','Swipe left for more'):t('左右滑动，发现下一座城市','Swipe to discover the next city')}</p>
    </div>
    <IconButton label={lastCity||atEnd?unlockTitle:t('下一座城市','Next city')} disabled={atEnd} onClick={()=>go(index+1)}><ArrowRight size={22}/></IconButton>
   </footer>
  </>:<Empty title={t('这里的城市尚未收录','No cities have been added here yet')} description={t('可以先看看其他目的地。','Explore another destination while we add more cities.')} action={<Button kind="secondary" onClick={onSearch}>{t('探索其他地点','Explore other places')}</Button>}/>}
 </section>;
}
