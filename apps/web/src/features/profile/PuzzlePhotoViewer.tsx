import {useCallback, useLayoutEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, X} from 'lucide-react';
import {useApp} from '../../context';
import {Cover, IconButton} from '../../ui';
import {useDialogFocus} from '../../useDialogFocus';

export function usePuzzlePhotoPreview(userId?:string){
 const [preview,setPreview]=useState<{userId:string;index:number;photos:string[];label?:string;photoLabels?:string[];captions?:string[]}|null>(null);
 const trigger=useRef<SVGPathElement|HTMLElement>(null);
 const openPuzzle=(index:number,element:SVGPathElement|HTMLElement,photos:string[],label?:string,photoLabels?:string[],captions?:string[])=>{
  if(!userId)return;
  trigger.current=element;
  setPreview({userId,index,photos,label,photoLabels,captions});
 };
 const closePuzzle=useCallback(()=>{
  setPreview(null);
  requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
 },[]);
 return {puzzle:preview?.userId===userId?preview:null,openPuzzle,closePuzzle};
}

export function PuzzlePhotoViewer({photos, initialIndex, label, photoLabels, captions, blocked=false, onClose}: {
 photos: string[];
 initialIndex: number;
 label?: string;
 photoLabels?: string[];
 captions?: string[];
 blocked?: boolean;
 onClose: () => void;
}) {
 const {t} = useApp();
 const track = useRef<HTMLDivElement>(null);
 const [index, setIndex] = useState(initialIndex);
 const [position,setPosition]=useState({index:initialIndex,revision:0});
 const focus = useDialogFocus(onClose, !blocked);
 const multiple = photos.length > 1;

 useLayoutEffect(() => {
  const element = track.current;
  if (element) element.scrollTo({left: position.index * element.clientWidth, behavior: 'instant'});
 }, [position]);

 const move = (direction: number) => {
  const next = Math.max(0, Math.min(photos.length - 1, index + direction));
  if(next===index)return;
  // Replace the scrolling element so an in-progress swipe cannot override the requested photo.
  setIndex(next);
  setPosition(current=>({index:next,revision:current.revision+1}));
 };

 return <section ref={focus} className="public-profile-shell puzzle-photo-viewer" role="dialog" aria-modal="true"
  aria-label={label??t('拼图原图','Original puzzle photos')} inert={blocked} aria-hidden={blocked||undefined}
  onKeyDown={event=>{
   if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
   event.preventDefault();
   move(event.key === 'ArrowLeft' ? -1 : 1);
  }}>
  <header className="puzzle-photo-toolbar">
   {multiple&&<span role="status">{index + 1} / {photos.length}</span>}
   <IconButton type="button" label={t('关闭','Close')} onClick={onClose}><X size={22}/></IconButton>
  </header>
  <div className="puzzle-photo-track" key={position.revision} ref={track} onScroll={event=>{
   const {scrollLeft, clientWidth} = event.currentTarget;
   if (clientWidth) setIndex(Math.max(0, Math.min(photos.length - 1, Math.round(scrollLeft / clientWidth))));
  }}>
   {photos.map((photo, position)=><div className="puzzle-photo-slide" key={`${photo}:${position}`} aria-hidden={position!==index||undefined}>
    {Math.abs(position-index)<=1&&<Cover src={photo} alt={photoLabels?.[position]??t(`拼图照片 ${position+1}`,`Puzzle photo ${position+1}`)}
     loading={position===index?'eager':'lazy'} fetchPriority={position===index?'high':'low'}/>}
   </div>)}
  </div>
  {captions?.[index]&&<p className="puzzle-photo-caption">{captions[index]}</p>}
  {multiple&&<footer className="puzzle-photo-controls">
   <IconButton type="button" label={t('上一张','Previous photo')} disabled={index===0} onClick={()=>move(-1)}><ChevronLeft size={23}/></IconButton>
   <IconButton type="button" label={t('下一张','Next photo')} disabled={index===photos.length-1} onClick={()=>move(1)}><ChevronRight size={23}/></IconButton>
  </footer>}
 </section>;
}
