import {useEffect,useId,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,ImagePlus,MapPin,Star,Trash2} from 'lucide-react';
import type {Place,ProfileBlock,ProfileDraft,ProfileFootprints,ProfileLayout} from '@yotrip/contracts';
import {api,send,upload} from '../../api';
import {useApp} from '../../context';
import {CityPicker} from '../../CityPicker';
import {errorMessage,useLoad} from '../../hooks';
import {Button,Cover,ErrorBox,IconButton,Loading,Modal} from '../../ui';
import type {PhotoWallEditTarget} from './ProfilePhotoWall';
import {isPhotoGallery,photoWallPhotoKey,profileGalleryPhotos,readPhotoWall,resolveMainPhotos,writePhotoWall} from './profile-content';

// getRandomValues also works on the current public HTTP origin.
const newBlockId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
const galleryRefLimit=50;
/** Edit one section without exposing layout, themes or AI generation. */
export function ProfileCardsEditor({photoWallEditTarget,footprints,onClose,onPublished}:{photoWallEditTarget?:PhotoWallEditTarget;footprints?:ProfileFootprints;onClose:()=>void;onPublished:()=>void}){
 const {t,locale}=useApp();const editorId=useId();const load=useLoad(()=>api<ProfileDraft>('/profile/draft'),[]);
 const [draft,setDraft]=useState<ProfileDraft>();const [photos,setPhotos]=useState<string[]>([]);
 const [slogan,setSlogan]=useState('');
 const [captions,setCaptions]=useState<ReadonlyMap<string,string>>(new Map());
 const [featuredPhotos,setFeaturedPhotos]=useState<ReadonlySet<string>>(new Set());
 const [photoCities,setPhotoCities]=useState<ReadonlyMap<string,string>>(new Map());
 const [chosenPlaces,setChosenPlaces]=useState<ReadonlyMap<string,Place>>(new Map());
 const [cityPicker,setCityPicker]=useState<{key:string;trigger:HTMLButtonElement}|null>(null);
 const bindCities=footprints?.photoCityBinding===true;
 const missingCities=bindCities?photos.filter(url=>!photoCities.get(photoWallPhotoKey(url))).length:0;
 const cityName=(id:string)=> (chosenPlaces.get(id)??footprints?.cities.find(({city})=>city.id===id)?.city)?.name[locale];
 const closeCityPicker=()=>{
  setCityPicker(null);
  requestAnimationFrame(()=>cityPicker?.trigger.focus({preventScroll:true}));
 };
 const focusedTarget=useRef(false);
 const [busy,setBusy]=useState(false);const [uploading,setUploading]=useState(false);const [error,setError]=useState('');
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
  if(!draft||!photoWallEditTarget||focusedTarget.current)return;
  const field=document.getElementById(`${editorId}-slogan`);
  field?.focus();
  focusedTarget.current=!!field;
 },[draft,editorId,photoWallEditTarget]);
 const uploadPhotos=async(files:File[])=>{
  if(!files.length)return;
  setError('');
  if(photos.length+files.length>galleryRefLimit){
   setError(t('照片墙最多上传 50 张照片。','Upload up to 50 photos to the wall.'));
   return;
  }
  setUploading(true);
  try{
   let firstPhoto=photos.length===0;
   for(const file of files){
    const result=await upload(file);
    setPhotos(items=>[...items,result.url]);
    if(firstPhoto){
     setFeaturedPhotos(new Set([photoWallPhotoKey(result.url)]));
     firstPhoto=false;
    }
   }
  }catch(e){setError(errorMessage(e));}finally{setUploading(false);}
 };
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
    const photoCityIds=bindCities&&refs.length?Object.fromEntries(refs.map(ref=>{
     const key=photoWallPhotoKey(ref);
     return [key,photoCities.get(key)!];
    })):undefined;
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
 return <><Modal profileEditor title={t('编辑我的足迹','Edit my footprints')} className="profile-gallery-editor" inert={!!cityPicker} onClose={onClose}>
  <form className="form-stack profile-card-editor" onSubmit={e=>{e.preventDefault();void save();}}>
   <ErrorBox message={load.error||error} retry={load.error?load.reload:undefined}/>
   {load.loading?<Loading/>:draft&&<>
     {!bindCities&&<label className="photo-wall-field" htmlFor={`${editorId}-slogan`}>
      <span>{t('我的足迹介绍','Footprint introduction')}</span>
      <textarea id={`${editorId}-slogan`} rows={2} maxLength={160} value={slogan} disabled={busy}
       placeholder={t('用一句话介绍你的足迹','Introduce your footprints in one line')}
       onChange={event=>setSlogan(event.target.value)}/>
     </label>}
     {photos.length>0&&<div className="card-photo-editor-grid" role="region"
      aria-label={t('左右浏览照片编辑卡片','Browse photo editing cards')} tabIndex={photos.length>1?0:undefined}
      onKeyDown={event=>{
       if(event.target!==event.currentTarget||!['ArrowLeft','ArrowRight'].includes(event.key))return;
       const track=event.currentTarget;
       const first=track.children[0] as HTMLElement;
       const next=track.children[1] as HTMLElement|undefined;
       if(!next)return;
       event.preventDefault();
       const distance=next.offsetLeft-first.offsetLeft;
       track.scrollBy({left:event.key==='ArrowRight'?distance:-distance,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      }}>{photos.map((url,i)=>{
      const captionId=`${editorId}-caption-${i}`;
      const captionLabel=t(`照片 ${i+1} 的介绍`,`Caption for photo ${i+1}`);
      const key=photoWallPhotoKey(url);
      const cityId=photoCities.get(key);
      const isFeatured=featuredPhotos.has(key);
      const isOnlyMain=isFeatured&&featuredPhotos.size===1;
      return <article key={url}>
       <Cover src={url} alt={t(`照片 ${i+1}`,`Photo ${i+1}`)}/>
       {bindCities&&<button type="button" className="photo-wall-photo-city" aria-haspopup="dialog"
        aria-label={t(`选择照片 ${i+1} 的城市`,`Choose a city for photo ${i+1}`)} disabled={busy||uploading}
        onClick={event=>setCityPicker({key,trigger:event.currentTarget})}>
        <MapPin size={16} aria-hidden="true"/>{cityId?(cityName(cityId)??t('已选城市','City selected')):t('选择城市','Choose a city')}
       </button>}
       <div className="photo-wall-field photo-wall-caption-editor">
        <textarea id={captionId} rows={2} maxLength={140} value={captions.get(key)||''} disabled={busy}
         placeholder={captionLabel} aria-label={captionLabel}
         onChange={event=>{
          const value=event.target.value;
          setCaptions(items=>new Map(items).set(key,value));
         }}/>
        <button type="button" className="photo-wall-feature-toggle" aria-pressed={isFeatured}
         disabled={busy||uploading||isOnlyMain} onClick={()=>setFeaturedPhotos(items=>{
          const next=new Set(items);
          if(next.has(key))next.delete(key);else next.add(key);
          return next;
         })}>
         <Star size={13} aria-hidden="true" />
         {isFeatured?t('主照片','Main photo'):t('设为主照片','Set as main photo')}
        </button>
       </div>
       <div className="photo-wall-photo-actions">
        <IconButton type="button" label={t('前移照片','Move photo earlier')} disabled={i===0||busy||uploading} onClick={()=>setPhotos(items=>{const next=[...items];[next[i-1],next[i]]=[next[i],next[i-1]];return next;})}><ArrowLeft size={16}/></IconButton>
        <IconButton type="button" label={t('后移照片','Move photo later')} disabled={i===photos.length-1||busy||uploading} onClick={()=>setPhotos(items=>{const next=[...items];[next[i+1],next[i]]=[next[i],next[i+1]];return next;})}><ArrowRight size={16}/></IconButton>
        <IconButton type="button" label={t(`删除照片 ${i+1}`,`Remove photo ${i+1}`)} disabled={busy||uploading} onClick={()=>{
         const remaining=photos.filter((_,j)=>j!==i);
         setPhotos(remaining);
         setFeaturedPhotos(items=>resolveMainPhotos(remaining,items));
        }}><Trash2 size={16}/></IconButton>
       </div>
      </article>;
     })}</div>}
     <label className="file-button"><ImagePlus size={18}/>{uploading?t('正在上传…','Uploading…'):t('添加照片','Add photos')}
      <input type="file" accept="image/*" multiple disabled={busy||uploading} onChange={event=>{
       const files=Array.from(event.target.files||[]);
       event.target.value='';
       void uploadPhotos(files);
      }}/>
     </label>
    {missingCities>0&&<small role="status">{t(`还有 ${missingCities} 张照片待绑定城市`,`Choose a city for ${missingCities} remaining photo${missingCities===1?'':'s'}`)}</small>}
    <Button type="submit" busy={busy} disabled={uploading||missingCities>0}>{t('保存','Save')}</Button>
   </>}
  </form>
 </Modal>
 {cityPicker&&<CityPicker mode="single" title={t('选择照片城市','Choose a city for the photo')} initialCityId={photoCities.get(cityPicker.key)??''}
  onClose={closeCityPicker} onConfirm={city=>{
   setPhotoCities(current=>new Map(current).set(cityPicker.key,city.id));
   setChosenPlaces(current=>new Map(current).set(city.id,city));
   closeCityPicker();
  }}/>}
 </>;
}
