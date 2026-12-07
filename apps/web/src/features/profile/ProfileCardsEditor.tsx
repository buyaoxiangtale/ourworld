import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,ImagePlus,MapPin,RefreshCw,Search,Star,Trash2} from 'lucide-react';
import type {Place,ProfileBlock,ProfileDraft,ProfileFootprints,ProfileLayout} from '@yotrip/contracts';
import {api,send,upload} from '../../api';
import {useApp} from '../../context';
import {CityPicker} from '../../CityPicker';
import {errorMessage,useLoad} from '../../hooks';
import {Button,Cover,ErrorBox,IconButton,Loading} from '../../ui';
import {useDialogFocus} from '../../useDialogFocus';
import type {PhotoWallEditTarget} from './ProfilePhotoWall';
import {isPhotoGallery,photoWallPhotoKey,profileGalleryPhotos,readPhotoWall,resolveMainPhotos,writePhotoWall} from './profile-content';

// getRandomValues also works on the current public HTTP origin.
const newBlockId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
const galleryRefLimit=50;
/** Edit one section without exposing layout, themes or AI generation. */
export function ProfileCardsEditor({photoWallEditTarget,footprints,onClose,onPublished}:{photoWallEditTarget?:PhotoWallEditTarget;footprints?:ProfileFootprints;onClose:()=>void;onPublished:()=>void}){
 const {t,locale,appFrame}=useApp();const editorId=useId();const load=useLoad(()=>api<ProfileDraft>('/profile/draft'),[]);
 const [draft,setDraft]=useState<ProfileDraft>();const [photos,setPhotos]=useState<string[]>([]);
 const [slogan,setSlogan]=useState('');
 const [captions,setCaptions]=useState<ReadonlyMap<string,string>>(new Map());
 const [featuredPhotos,setFeaturedPhotos]=useState<ReadonlySet<string>>(new Set());
 const [photoCities,setPhotoCities]=useState<ReadonlyMap<string,string>>(new Map());
 const [chosenPlaces,setChosenPlaces]=useState<ReadonlyMap<string,Place>>(new Map());
 const [albumCityId,setAlbumCityId]=useState<string|null>(photoWallEditTarget==='unassigned'?'':null);
 const [cityPicker,setCityPicker]=useState<{photoKey?:string;trigger:HTMLButtonElement}|null>(null);
 const citySearch=useRef<HTMLButtonElement>(null);
 const photoInput=useRef<HTMLInputElement>(null);
 const replaceTarget=useRef<string|null>(null);
 const bindCities=footprints?.photoCityBinding===true;
 const missingCities=bindCities?photos.filter(url=>!photoCities.get(photoWallPhotoKey(url))).length:0;
 const cityName=(id:string)=> (chosenPlaces.get(id)??footprints?.cities.find(({city})=>city.id===id)?.city)?.name[locale];
 const cityIds=new Set([
  ...(footprints?.cities.map(({city})=>city.id)??[]),...chosenPlaces.keys(),
  ...photos.flatMap(url=>{const id=photoCities.get(photoWallPhotoKey(url));return id?[id]:[];}),
 ]);
 const albumPhotos=bindCities?photos.filter(url=>(photoCities.get(photoWallPhotoKey(url))??'')===albumCityId):photos;
 const showUnassigned=albumCityId==='';
 const canUpload=!bindCities||!!albumCityId;
 const closeCityPicker=()=>{
  setCityPicker(null);
  requestAnimationFrame(()=>(cityPicker?.trigger.isConnected?cityPicker.trigger:citySearch.current)?.focus({preventScroll:true}));
 };
 const focusedTarget=useRef(false);
 const [busy,setBusy]=useState(false);const [uploading,setUploading]=useState(false);const [error,setError]=useState('');
 const waiting=busy||uploading;
 const close=()=>{if(!waiting)onClose();};
 const focus=useDialogFocus(close);
 useEffect(()=>{
  if(!load.data)return;
  setDraft(load.data);
  setPhotos(profileGalleryPhotos(load.data.layout));
  const wall=readPhotoWall(load.data.layout);
  setSlogan(wall.slogan);
  setCaptions(wall.captions);
  setPhotoCities(wall.photoCities);
  setFeaturedPhotos(wall.featuredPhotos);
 },[load.data]);
 useEffect(()=>{
  if(!draft||photoWallEditTarget!=='slogan'||focusedTarget.current)return;
  const field=document.getElementById(`${editorId}-slogan`);
  field?.focus();
  focusedTarget.current=!!field;
 },[draft,editorId,photoWallEditTarget]);
 const choosePhotos=(replace:string|null=null)=>{
  const input=photoInput.current;
  if(!input||waiting)return;
  replaceTarget.current=replace;
  input.multiple=replace===null;
  input.click();
 };
 const uploadPhotos=async(files:File[])=>{
  if(!files.length||!canUpload||waiting)return;
  const replace=replaceTarget.current;
  setError('');
  if(!replace&&photos.length+files.length>galleryRefLimit){
   setError(t('照片墙最多上传 50 张照片。','Upload up to 50 photos to the wall.'));
   return;
  }
  setUploading(true);
  try{
   if(replace){
    const {url}=await upload(files[0]);
    const oldKey=photoWallPhotoKey(replace),newKey=photoWallPhotoKey(url);
    setPhotos(items=>items.map(photo=>photo===replace?url:photo));
    const caption=captions.get(oldKey);
    const city=photoCities.get(oldKey);
    if(caption!==undefined)setCaptions(items=>new Map(items).set(newKey,caption));
    if(city)setPhotoCities(items=>new Map(items).set(newKey,city));
    if(featuredPhotos.has(oldKey))setFeaturedPhotos(items=>{
     const next=new Set(items);next.delete(oldKey);next.add(newKey);return next;
    });
    return;
   }
   let firstPhoto=photos.length===0;
   for(const file of files){
    const result=await upload(file);
    const key=photoWallPhotoKey(result.url);
    setPhotos(items=>[...items,result.url]);
    if(albumCityId)setPhotoCities(items=>new Map(items).set(key,albumCityId));
    if(firstPhoto){
     setFeaturedPhotos(new Set([key]));
     firstPhoto=false;
    }
   }
  }catch(e){setError(errorMessage(e));}finally{setUploading(false);}
 };
 const movePhoto=(photo:string,neighbour:string)=>setPhotos(items=>{
  const next=[...items],index=next.indexOf(photo),other=next.indexOf(neighbour);
  [next[index],next[other]]=[next[other],next[index]];
  return next;
 });
 const save=async()=>{
  if(!draft||busy||uploading||missingCities)return;setBusy(true);setError('');
  try{
   const current=draft.layout;
   const matchesSection=isPhotoGallery;
   const originals=current.blocks.filter(matchesSection);
   const makeBlock=(original?:ProfileBlock):ProfileBlock=>({
    ...original,id:original?.id||newBlockId(),type:'gallery',span:original?.span||2,size:original?.size||'compact'
   });
   const replacement:ProfileBlock[]=[];
   const text=slogan.trim();
   const mainPhotos=resolveMainPhotos(photos,featuredPhotos);
   for(let start=0;start<photos.length||start===0&&text;start+=galleryRefLimit){
    const refs=photos.slice(start,start+galleryRefLimit);
    const content=writePhotoWall(start===0?text:'',refs,captions,mainPhotos);
    if(content&&content.length>10000){
     setError(t('照片介绍的总字数过长，请缩短后再保存。','The captions are too long in total. Shorten them before saving.'));
     return;
    }
    const storedCities=refs.flatMap(ref=>{
     const key=photoWallPhotoKey(ref),city=photoCities.get(key);
     return city?[[key,city]]:[];
    });
    const photoCityIds=storedCities.length?Object.fromEntries(storedCities):undefined;
    replacement.push({...makeBlock(originals[start/galleryRefLimit]),refs,content,photoCityIds});
   }
   const blocks=current.blocks.filter(b=>!matchesSection(b));
   const at=current.blocks.findIndex(matchesSection);
   blocks.splice(at<0?blocks.length:at,0,...replacement);
   if(!blocks.length)blocks.push({id:newBlockId(),type:'intro',span:2,size:'compact'});
   const layout:ProfileLayout={...current,blocks};
   const saved=await send<ProfileDraft>('/profile/draft',{revision:draft.revision,layout},'PUT');
   // Retain the new revision if publishing fails so retrying can succeed.
   setDraft(saved);await send('/profile/publish',{revision:saved.revision});
   onPublished();onClose();
  }catch(e){setError(errorMessage(e));}finally{setBusy(false);}
 };
 return <>{createPortal(<section ref={focus} className="profile-edit-page profile-gallery-editor keyboard-form" role="dialog" aria-modal="true"
  aria-labelledby={`${editorId}-title`} inert={!!cityPicker}>
  <header className="profile-edit-header">
   <div className="profile-edit-heading">
    <IconButton type="button" label={t('返回','Back')} disabled={waiting} onClick={close}><ArrowLeft size={22}/></IconButton>
    <h2 id={`${editorId}-title`}>{t('编辑我的足迹','Edit my footprints')}</h2>
   </div>
  </header>
  <div className="profile-edit-scroll">
  <form id={`${editorId}-form`} className="form-stack" onSubmit={e=>{e.preventDefault();void save();}}>
   <ErrorBox message={load.error||error} retry={load.error?load.reload:undefined}/>
   {load.loading?<Loading/>:draft&&<>
     {bindCities&&<div className="footprint-editor-city">
      {cityIds.size>0&&<label htmlFor={`${editorId}-city`}>{t('足迹城市','Footprint city')}</label>}
      <div className="footprint-editor-city-controls">
       {cityIds.size>0&&<select id={`${editorId}-city`} value={albumCityId||''} disabled={waiting}
        onChange={event=>setAlbumCityId(event.target.value)}>
        <option value="" disabled>{t('选择城市','Choose a city')}</option>
        {[...cityIds].map(id=><option value={id} key={id}>{cityName(id)??id}</option>)}
       </select>}
       <button ref={citySearch} type="button" className="button secondary" aria-haspopup="dialog" disabled={waiting}
        onClick={event=>setCityPicker({trigger:event.currentTarget})}>
        <Search size={16} aria-hidden="true"/>{cityIds.size?t('搜索城市','Search cities'):t('选择城市','Choose a city')}
       </button>
      </div>
      {missingCities>0&&<button type="button" className="footprint-unassigned" aria-pressed={showUnassigned} disabled={waiting} onClick={()=>setAlbumCityId('')}>
       {t(`待绑定城市的照片（${missingCities}）`,`Photos without a city (${missingCities})`)}
      </button>}
     </div>}
     {!bindCities&&<label className="photo-wall-field" htmlFor={`${editorId}-slogan`}>
      <span>{t('我的足迹介绍','Footprint introduction')}</span>
      <textarea id={`${editorId}-slogan`} rows={2} maxLength={160} value={slogan} disabled={busy}
       placeholder={t('用一句话介绍你的足迹','Introduce your footprints in one line')}
       onChange={event=>setSlogan(event.target.value)}/>
     </label>}
     {bindCities&&albumCityId!==null&&<div className="footprint-editor-album-header">
      <h3>{showUnassigned?t('待绑定城市的照片','Photos without a city'):t('城市照片','City photos')}</h3>
      <span>{t(`${albumPhotos.length} 张`,`${albumPhotos.length} photos`)}</span>
     </div>}
     {albumPhotos.length>0&&<div className={bindCities?'footprint-editor-album':'card-photo-editor-grid'} role="region"
      aria-label={bindCities?t('足迹照片编辑卡片','Footprint photo editing cards'):t('左右浏览照片编辑卡片','Browse photo editing cards')}
      tabIndex={!bindCities&&albumPhotos.length>1?0:undefined}
      onKeyDown={event=>{
       if(bindCities||event.target!==event.currentTarget||!['ArrowLeft','ArrowRight'].includes(event.key))return;
       const track=event.currentTarget;
       const first=track.children[0] as HTMLElement;
       const next=track.children[1] as HTMLElement|undefined;
       if(!next)return;
       event.preventDefault();
       const distance=next.offsetLeft-first.offsetLeft;
       track.scrollBy({left:event.key==='ArrowRight'?distance:-distance,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      }}>{albumPhotos.map((url,i)=>{
      const captionId=`${editorId}-caption-${i}`;
      const captionLabel=t(`照片 ${i+1} 的介绍`,`Caption for photo ${i+1}`);
      const key=photoWallPhotoKey(url);
      const isFeatured=featuredPhotos.has(key);
      const isOnlyMain=isFeatured&&featuredPhotos.size===1;
      return <article key={url}>
       <Cover src={url} alt={t(`照片 ${i+1}`,`Photo ${i+1}`)}/>
       <div className="photo-wall-field photo-wall-caption-editor">
        <textarea id={captionId} rows={2} maxLength={140} value={captions.get(key)||''} disabled={waiting}
         placeholder={captionLabel} aria-label={captionLabel}
         onChange={event=>{
          const value=event.target.value;
          setCaptions(items=>new Map(items).set(key,value));
         }}/>
        <button type="button" className="photo-wall-feature-toggle" aria-pressed={isFeatured}
         disabled={waiting||isOnlyMain} onClick={()=>setFeaturedPhotos(items=>{
          const next=new Set(items);
          if(next.has(key))next.delete(key);else next.add(key);
          return next;
         })}>
         <Star size={13} aria-hidden="true" />
         {isFeatured?t('主照片','Main photo'):t('设为主照片','Set as main photo')}
        </button>
       </div>
       <div className="photo-wall-photo-actions">
        {bindCities&&<IconButton type="button" className={showUnassigned?'footprint-bind-city':undefined}
         label={showUnassigned?t(`绑定照片 ${i+1} 的城市`,`Assign a city to photo ${i+1}`):t(`更改照片 ${i+1} 的城市`,`Change the city for photo ${i+1}`)}
         aria-haspopup="dialog" disabled={waiting} onClick={event=>setCityPicker({photoKey:key,trigger:event.currentTarget})}>
          <MapPin size={17} aria-hidden="true"/>{showUnassigned&&t('绑定城市','Assign city')}
         </IconButton>}
        {!showUnassigned&&<>
         <IconButton type="button" label={t('前移照片','Move photo earlier')} disabled={i===0||waiting} onClick={()=>movePhoto(url,albumPhotos[i-1])}>
          {bindCities?<ArrowUp size={16} aria-hidden="true"/>:<ArrowLeft size={16} aria-hidden="true"/>}
         </IconButton>
         <IconButton type="button" label={t('后移照片','Move photo later')} disabled={i===albumPhotos.length-1||waiting} onClick={()=>movePhoto(url,albumPhotos[i+1])}>
          {bindCities?<ArrowDown size={16} aria-hidden="true"/>:<ArrowRight size={16} aria-hidden="true"/>}
         </IconButton>
         {bindCities&&<IconButton type="button" label={t(`更换照片 ${i+1}`,`Replace photo ${i+1}`)} disabled={waiting} onClick={()=>choosePhotos(url)}><RefreshCw size={16} aria-hidden="true"/></IconButton>}
        </>}
        <IconButton type="button" label={t(`删除照片 ${i+1}`,`Remove photo ${i+1}`)} disabled={waiting} onClick={()=>{
         const remaining=photos.filter(photo=>photo!==url);
         setPhotos(remaining);
         setFeaturedPhotos(items=>resolveMainPhotos(remaining,items));
         if(showUnassigned&&missingCities===1)setAlbumCityId(null);
        }}><Trash2 size={16} aria-hidden="true"/></IconButton>
       </div>
      </article>;
     })}</div>}
     {canUpload&&<>
      <button type="button" className="file-button" disabled={waiting} onClick={()=>choosePhotos()}>
       <ImagePlus size={18} aria-hidden="true"/>{uploading?t('正在上传…','Uploading…'):t('添加照片','Add photos')}
      </button>
      <input ref={photoInput} type="file" accept="image/*" multiple hidden disabled={waiting} onChange={event=>{
       const files=Array.from(event.target.files||[]);
       event.target.value='';
       void uploadPhotos(files);
       replaceTarget.current=null;
      }}/>
     </>}
   </>}
  </form>
  </div>
  <footer className="profile-edit-footer">
   {missingCities>0&&<small role="status">{t(`还有 ${missingCities} 张照片待绑定城市`,`Choose a city for ${missingCities} remaining photo${missingCities===1?'':'s'}`)}</small>}
   <Button type="submit" form={`${editorId}-form`} busy={busy} disabled={!draft||uploading||missingCities>0}>{t('保存','Save')}</Button>
  </footer>
 </section>,appFrame.current??document.body)}
 {cityPicker&&<CityPicker centered mode="single"
  title={cityPicker.photoKey?t('选择照片城市','Choose a city for the photo'):t('选择足迹城市','Choose a footprint city')}
  initialCityId={(cityPicker.photoKey?photoCities.get(cityPicker.photoKey):albumCityId)??''}
  onClose={closeCityPicker} onConfirm={city=>{
   const key=cityPicker.photoKey;
   setChosenPlaces(current=>new Map(current).set(city.id,city));
   if(key)setPhotoCities(current=>new Map(current).set(key,city.id));
   if(!key||showUnassigned&&missingCities===1)setAlbumCityId(city.id);
   closeCityPicker();
  }}/>}
 </>;
}
