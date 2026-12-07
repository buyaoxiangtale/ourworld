import {useId,useState} from 'react';
import {BookOpen, ImagePlus, LocateFixed, MapPin, Pencil} from 'lucide-react';
import type {Place, ProfileFootprints, ProfileLayout} from '@yotrip/contracts';
import {useApp} from '../../context';
import {Cover,IconButton} from '../../ui';
import {photoWallPhotoKey, readPhotoWall, resolveMainPhotos} from './profile-content';

export type PhotoWallEditTarget = 'slogan'|'unassigned';
type OpenPhotos=(index:number,trigger:HTMLButtonElement,photos:string[],label:string,captions:string[])=>void;

export function ProfilePhotoWall({layout, photos, photoPreviews, storyPhotoCities, headingId, heading, footprints, onEdit, onManageCities, onOpenCityStories, onLocateCity, onPreview}: {
 layout: ProfileLayout | null;
 photos: string[];
 photoPreviews?: Record<string,string>;
 storyPhotoCities:ReadonlyMap<string,string>;
 headingId: string;
 heading: string;
 footprints?:ProfileFootprints;
 onEdit?: (trigger:HTMLButtonElement,target?:PhotoWallEditTarget) => void;
 onManageCities?: (trigger:HTMLButtonElement) => void;
 onOpenCityStories:(trigger:HTMLButtonElement,city:Place)=>void;
 onLocateCity:(city:Place)=>void;
 onPreview:OpenPhotos;
}) {
 const {t} = useApp();
 const {slogan, captions, featuredPhotos, photoCities} = readPhotoWall(layout);
 const hasCityFootprints = Boolean(footprints?.cities.length);
 const showIntroduction = !footprints;
 const groupPhotos = footprints?.photoCityBinding===true;
 if (!onEdit && !hasCityFootprints && (groupPhotos||!photos.length) && !(showIntroduction && slogan)) return null;
 const primary: {url: string; index: number}[] = [];
 const secondary: typeof primary = [];
 const mainPhotos = resolveMainPhotos(photos, featuredPhotos);
 photos.forEach((url, index) => {
  const column = mainPhotos.has(photoWallPhotoKey(url)) ? primary : secondary;
  column.push({url, index});
 });

 const photoCard = ({url, index}: {url: string; index: number}) => {
  const caption = captions.get(photoWallPhotoKey(url))?.trim();
  return <figure className="photo-wall-card" key={`${url}-${index}`} title={caption}>
   <div className="photo-wall-image"><Cover src={url} thumbnail={photoPreviews?.[url]} alt={t(`照片 ${index + 1}`, `Photo ${index + 1}`)} /></div>
   {caption && <figcaption className="photo-wall-caption">
    <span className="photo-wall-quote" aria-hidden="true">“</span>
    <span className="photo-wall-caption-text">{caption}</span>
   </figcaption>}
  </figure>;
 };
 const orderedPhotos=[...primary,...secondary].map(photo=>photo.url);
 const captionFor=(url:string)=>captions.get(photoWallPhotoKey(url))?.trim()??'';
 const albumLabel=t('足迹照片','Footprint photos');
 const photosByCity=new Map<string,string[]>();
 let unbound=0;
 if(groupPhotos){
  const available=new Set(footprints.cities.map(({city})=>city.id));
  for(const url of photos){
   const cityId=photoCities.get(photoWallPhotoKey(url))??storyPhotoCities.get(url);
   if(!cityId||!available.has(cityId)){unbound++;continue;}
   const existing=photosByCity.get(cityId);
   if(existing)existing.push(url);else photosByCity.set(cityId,[url]);
  }
 }

 return <section className="owner-section photo-wall" aria-labelledby={headingId}>
  <div className="photo-wall-header">
   <h2 id={headingId}>{heading}</h2>
   {onEdit&&<button type="button" className="photo-wall-manage" aria-label={t('编辑我的足迹', 'Edit my footprints')} aria-haspopup="dialog" onClick={event=>onEdit(event.currentTarget)}>
    <Pencil size={17} aria-hidden="true" />{t('编辑','Edit')}
   </button>}
  </div>
  {footprints&&<FootprintCities cities={footprints.cities} photosByCity={photosByCity} photoPreviews={photoPreviews}
   onManage={onManageCities} onOpenStories={onOpenCityStories} onLocate={onLocateCity}
   onOpenPhotos={(index,trigger,photos,label)=>onPreview(index,trigger,photos,label,photos.map(captionFor))}/>}
  {showIntroduction&&(onEdit?<button type="button" className={slogan ? 'photo-wall-slogan' : 'photo-wall-slogan is-empty'}
   onClick={event=>onEdit(event.currentTarget,'slogan')} aria-label={t('编辑我的足迹介绍', 'Edit footprint introduction')}>
   <span>{slogan || t('用一句话介绍你的足迹', 'Introduce your footprints in one line')}</span>
  </button>:slogan&&<p className="photo-wall-slogan"><span>{slogan}</span></p>)}
  {groupPhotos?onEdit&&(unbound>0||!photos.length)&&<button type="button" className="footprint-photo-edit" onClick={event=>onEdit(event.currentTarget,unbound?'unassigned':undefined)}>
   <ImagePlus size={17} aria-hidden="true"/>{unbound?t(`${unbound} 张照片待绑定城市`,`${unbound} photos need a city`):t('添加足迹照片','Add footprint photos')}
  </button>:photos.length && footprints ? <div className="footprint-album">
   <h3>{albumLabel}</h3>
   <div className="footprint-album-grid">
    {orderedPhotos.slice(0,3).map((url,index)=>{
     const remaining=index===2?orderedPhotos.length-3:0;
     const previewLabel=remaining>0?t(`查看全部 ${orderedPhotos.length} 张照片`,`View all ${orderedPhotos.length} photos`):
      t(`查看足迹照片 ${index+1}`,`View footprint photo ${index+1}`);
     return <button className="footprint-album-photo" key={url} type="button" aria-haspopup="dialog" aria-label={previewLabel}
      onClick={event=>onPreview(index,event.currentTarget,orderedPhotos,albumLabel,orderedPhotos.map(captionFor))}>
      <Cover src={url} thumbnail={photoPreviews?.[url]} alt=""/>
      {remaining>0&&<span className="footprint-album-more" aria-hidden="true">+{remaining}</span>}
     </button>;
    })}
   </div>
  </div>:photos.length ? <div className={`photo-wall-grid${primary.length === 1 && secondary.length > 0 ? ' is-aligned' : ''}`}>
   {primary.length > 0 && <div className={`photo-wall-column photo-wall-primary${primary.length === 1 ? ' is-single' : ''}`}
    role="region" tabIndex={primary.length > 1 ? 0 : undefined} aria-label={t('主照片','Main photos')}>
    {primary.map(photoCard)}
   </div>}
   {secondary.length > 0 && <div className={`photo-wall-column photo-wall-secondary${secondary.length > 1 ? ' has-paired-rows' : ''}`} role="region"
    tabIndex={secondary.length > 1 ? 0 : undefined} aria-label={t('普通照片','Other photos')}>
    {secondary.map(photoCard)}
   </div>}
  </div> : onEdit&&<button type="button" className="photo-wall-upload profile-empty-action" onClick={event=>onEdit(event.currentTarget)}>
   <ImagePlus size={24} aria-hidden="true" />{t('添加照片', 'Add photos')}
  </button>}
 </section>;
}

function FootprintCities({cities,photosByCity,photoPreviews,onManage,onOpenStories,onLocate,onOpenPhotos}:{
 cities:ProfileFootprints['cities'];onManage?:(trigger:HTMLButtonElement)=>void;
 photosByCity:ReadonlyMap<string,string[]>;photoPreviews?:Record<string,string>;
 onOpenStories:(trigger:HTMLButtonElement,city:Place)=>void;onLocate:(city:Place)=>void;
 onOpenPhotos:(index:number,trigger:HTMLButtonElement,photos:string[],label:string)=>void;
}){
 const {t,locale}=useApp();
 const [expanded,setExpanded]=useState(false);
 const listId=useId();
 const visible=expanded?cities:cities.slice(0,2);
 if(!cities.length&&!onManage)return null;
 return <div className="footprint-cities">
  <div className="footprint-cities-heading">
   <h3><MapPin size={15} aria-hidden="true"/>{t(`${cities.length} 座城市`,cities.length===1?'1 city':`${cities.length} cities`)}</h3>
   {(onManage||cities.length>2)&&<div className="footprint-city-actions">
    {cities.length>2&&<button type="button" className="footprint-cities-toggle" aria-expanded={expanded} aria-controls={listId}
     onClick={()=>setExpanded(value=>!value)}>{expanded?t('收起城市','Show fewer cities'):t(`查看全部 ${cities.length} 座城市`,`View all ${cities.length} cities`)}</button>}
    {onManage&&<button type="button" className="footprint-manage-cities" aria-haspopup="dialog" onClick={event=>onManage(event.currentTarget)}>
     {t('管理足迹城市','Manage footprint cities')}
    </button>}
   </div>}
  </div>
  {cities.length>0?<ul className="footprint-city-list" id={listId}>{visible.map(({city,countryName,storyCount,cover})=>{
   const name=city.name[locale];
   const album=photosByCity.get(city.id);
   const albumLabel=t(`${name}的足迹照片`,`${name} footprint photos`);
   return <li className="footprint-city" key={city.id}>
    <div className="footprint-city-main">
     <div className="footprint-city-summary">
      <Cover className="footprint-city-cover" src={city.image||cover} thumbnail={cover} alt="" loading="lazy"/>
      <span className="footprint-city-copy"><strong>{name}</strong>
       <small>{[countryName[locale],storyCount>0?t(`${storyCount} 篇手记`,storyCount===1?'1 story':`${storyCount} stories`):''].filter(Boolean).join(' · ')}</small>
      </span>
     </div>
     {storyCount>0&&<button type="button" className="footprint-city-stories" aria-haspopup="dialog" aria-label={t(`查看${name}的手记`,`View ${name} stories`)}
      onClick={event=>onOpenStories(event.currentTarget,city)}>
      <BookOpen size={14} aria-hidden="true"/>{t('查看手记','View stories')}
     </button>}
     <IconButton type="button" className="footprint-city-locate" label={t(`在地图上查看${name}`,`Show ${name} on map`)} onClick={()=>onLocate(city)}>
      <LocateFixed size={18} aria-hidden="true"/>
     </IconButton>
    </div>
    {album&&<div className="footprint-city-photos" role="group" aria-label={albumLabel}>
     {album.slice(0,3).map((photo,index)=>{
      const remaining=index===2?album.length-3:0;
      return <button type="button" className="footprint-album-photo" key={photo} aria-haspopup="dialog"
       aria-label={remaining>0?t(`查看${name}全部 ${album.length} 张照片`,`View all ${album.length} ${name} photos`):
        t(`查看${name}的足迹照片 ${index+1}`,`View ${name} footprint photo ${index+1}`)}
       onClick={event=>onOpenPhotos(index,event.currentTarget,album,albumLabel)}>
       <Cover src={photo} thumbnail={photoPreviews?.[photo]} alt="" loading="lazy"/>
       {remaining>0&&<span className="footprint-album-more" aria-hidden="true">+{remaining}</span>}
      </button>;
     })}
    </div>}
   </li>;
  })}</ul>:<p className="footprint-cities-empty">{t('发布带城市的手记，或补录去过的城市。','Publish a city story or add a city you’ve visited.')}</p>}
 </div>;
}
