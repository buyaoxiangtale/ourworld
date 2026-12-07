import {useCallback, useLayoutEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, X} from 'lucide-react';
import {useApp} from '../../context';
import {Cover, IconButton} from '../../ui';
import {useDialogFocus} from '../../useDialogFocus';

export type PhotoAlbum = {
 photos: {src:string; alt?:string; caption?:string}[];
 label?:string;
 title?:string;
 description?:string;
};

export function usePuzzlePhotoPreview(userId?:string){
 const [preview,setPreview]=useState<{userId:string;index:number;album:PhotoAlbum}|null>(null);
 const trigger=useRef<SVGPathElement|HTMLElement>(null);
 const openPuzzle=(index:number,element:SVGPathElement|HTMLElement,album:PhotoAlbum)=>{
  if(!userId||!album.photos.length)return;
  trigger.current=element;
  setPreview({userId,index,album});
 };
 const closePuzzle=useCallback(()=>{
  setPreview(null);
  requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
 },[]);
 return {puzzle:preview?.userId===userId?preview:null,openPuzzle,closePuzzle};
}

export function PuzzlePhotoViewer({album, initialIndex, blocked=false, onClose}: {
 album: PhotoAlbum;
 initialIndex: number;
 blocked?: boolean;
 onClose: () => void;
}) {
 const {t} = useApp();
 const track=useRef<HTMLDivElement>(null);
 const notes=useRef<HTMLDivElement>(null);
 const [index, setIndex] = useState(initialIndex);
 const [position,setPosition]=useState({index:initialIndex,revision:0});
 const focus = useDialogFocus(onClose, !blocked);
 const {photos,label,title,description}=album;
 const multiple=photos.length>1;
 const viewerLabel=label??t('拼图原图','Original puzzle photos');
 const photoText=photos[index]?.caption?.trim()||description?.trim();
 const hasNotes=!!description?.trim()||photos.some(photo=>photo.caption?.trim());

 useLayoutEffect(() => {
  const element = track.current;
  if (element) element.scrollTo({left: position.index * element.clientWidth, behavior: 'instant'});
 }, [position]);
 useLayoutEffect(()=>{if(notes.current)notes.current.scrollTop=0;},[photoText]);

 const move = (direction: number) => {
  const next = Math.max(0, Math.min(photos.length - 1, index + direction));
  if(next===index)return;
  // Replace the scrolling element so an in-progress swipe cannot override the requested photo.
  setIndex(next);
  setPosition(current=>({index:next,revision:current.revision+1}));
 };

 return <section ref={focus} className="public-profile-shell puzzle-photo-viewer" role="dialog" aria-modal="true"
  aria-label={viewerLabel} inert={blocked} aria-hidden={blocked||undefined}
  onKeyDown={event=>{
   if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
   event.preventDefault();
   move(event.key === 'ArrowLeft' ? -1 : 1);
  }}>
  <header className="puzzle-photo-toolbar">
   <h2>{title?.trim()||viewerLabel}</h2>
   <IconButton type="button" label={t('关闭','Close')} onClick={onClose}><X size={22}/></IconButton>
  </header>
  <div className="puzzle-photo-track" key={position.revision} ref={track} onScroll={event=>{
   const {scrollLeft, clientWidth} = event.currentTarget;
   if (clientWidth) setIndex(Math.max(0, Math.min(photos.length - 1, Math.round(scrollLeft / clientWidth))));
  }}>
   {photos.map((photo, position)=><div className="puzzle-photo-slide" key={`${photo.src}:${position}`} aria-hidden={position!==index||undefined}>
    {Math.abs(position-index)<=1&&<Cover src={photo.src} alt={photo.alt??t(`拼图照片 ${position+1}`,`Puzzle photo ${position+1}`)}
     loading={position===index?'eager':'lazy'} fetchPriority={position===index?'high':'low'}/>}
   </div>)}
  </div>
  {hasNotes&&<div className="puzzle-photo-notes" data-empty={!photoText||undefined}
   aria-label={t('图片说明','Photo notes')} role="region" tabIndex={photoText?0:undefined} ref={notes}>
   {photoText&&<p className="puzzle-photo-caption">{photoText}</p>}
  </div>}
  {multiple&&<footer className="puzzle-photo-controls">
   <IconButton type="button" label={t('上一张','Previous photo')} disabled={index===0} onClick={()=>move(-1)}><ChevronLeft size={23}/></IconButton>
   <span role="status">{index + 1} / {photos.length}</span>
   <IconButton type="button" label={t('下一张','Next photo')} disabled={index===photos.length-1} onClick={()=>move(1)}><ChevronRight size={23}/></IconButton>
  </footer>}
 </section>;
}
