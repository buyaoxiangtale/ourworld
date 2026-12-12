import {useEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Play} from 'lucide-react';
import {useApp} from '../../context';
import {Cover,ErrorBox,IconButton} from '../../ui';
import {readVideoCover} from './video-cover';

export function VideoThumbnail({src,className}:{src:string;className:string}){
 const {t}=useApp();
 const frame=useRef<HTMLSpanElement>(null);
 const [cover,setCover]=useState<string>();
 useEffect(()=>{
  const element=frame.current;
  if(!element||cover)return;
  // An entire country feed can contain many rows of offscreen videos.
  let cancel:(()=>void)|undefined;
  const observer=new IntersectionObserver(([entry])=>{
   cancel?.();
   cancel=entry.isIntersecting?readVideoCover(src,setCover):undefined;
  });
  observer.observe(element);
  return ()=>{observer.disconnect();cancel?.();};
 },[src,cover]);
 return <span ref={frame} className={className+' story-video-thumbnail'} role="img" aria-label={t('视频','Video')}>
  {cover&&<img src={cover} alt=""/>}
  <Play size={24} aria-hidden="true"/>
 </span>;
}

export function StoryVideo({src,paused}:{src:string;paused:boolean}){
 const {t}=useApp();
 const player=useRef<HTMLVideoElement>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{if(paused)player.current?.pause();},[paused]);
 return <div className="story-video">
  <video ref={player} src={src} controls playsInline preload="auto" aria-label={t('手记视频','Story video')} onError={()=>setFailed(true)}/>
  {failed&&<ErrorBox message={t('暂时无法播放视频。','The video cannot be played right now.')} retry={()=>{setFailed(false);player.current?.load();}}/>}
 </div>;
}

export function StoryGallery({images,previews,onOpenPhoto}:{images:string[];previews?: (string|null)[];
 onOpenPhoto:(index:number,trigger:HTMLButtonElement)=>void;
}){
 const {t}=useApp();
 const track=useRef<HTMLDivElement>(null);
 const [active,setActive]=useState(0);
 const [loaded,setLoaded]=useState<ReadonlySet<string>>(()=>new Set());
 const multiple=images.length>1;
 const goTo=(index:number)=>{
  const el=track.current;
  if(el)el.scrollTo({left:Math.max(0,Math.min(images.length-1,index))*el.clientWidth});
 };
 return <div className="story-gallery">
  <div className="story-photo">
   <div className="story-photo-track" ref={track} tabIndex={multiple?0:undefined}
    role="group" aria-label={t('手记照片','Story photos')}
    onScroll={e=>{
     const {scrollLeft,clientWidth}=e.currentTarget;
     if(clientWidth)setActive(Math.max(0,Math.min(images.length-1,Math.round(scrollLeft/clientWidth))));
    }}
    onKeyDown={e=>{
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();goTo(active+(e.key==='ArrowRight'?1:-1));}
    }}>
    {images.map((src,index)=><div key={`${src}:${index}`} className="story-photo-slide">
     {(index===active||loaded.has(src)||loaded.has(images[active])&&Math.abs(index-active)===1)&&<button
      type="button" className="story-photo-original" aria-haspopup="dialog" tabIndex={index===active?0:-1}
      aria-label={t('查看第 {0} 张手记原图','View original story photo {0}',index+1)}
      onClick={event=>onOpenPhoto(index,event.currentTarget)}>
      <Cover src={src} thumbnail={previews?.[index]??undefined} alt={t('手记照片 {0}','Story photo {0}',index+1)}
       loading="eager" fetchPriority={index===active?'high':'low'}
       onLoad={()=>setLoaded(current=>current.has(src)?current:new Set([...current,src]))}/>
     </button>}
    </div>)}
   </div>
   {multiple&&<>
    <span className="story-photo-count" aria-live="polite">{active+1} / {images.length}</span>
    <IconButton className="story-photo-prev" label={t('上一张','Previous photo')} disabled={active===0} onClick={()=>goTo(active-1)}><ChevronLeft size={20}/></IconButton>
    <IconButton className="story-photo-next" label={t('下一张','Next photo')} disabled={active===images.length-1} onClick={()=>goTo(active+1)}><ChevronRight size={20}/></IconButton>
   </>}
  </div>
  {multiple&&<div className="story-photo-dots" aria-hidden="true">{images.map((_,index)=><i key={index} className={index===active?'active':undefined}/>)}</div>}
 </div>;
}
