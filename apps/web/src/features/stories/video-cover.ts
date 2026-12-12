// Decode the first displayed frame without playback, seeking or a second upload.
export function readVideoCover(src:string,onCover:(image:string)=>void,onDuration?:(seconds:number)=>void){
 const video=document.createElement('video');
 video.muted=true;
 video.playsInline=true;
 video.preload='auto';
 // WebKit can return transparent pixels for a detached video.
 video.className='story-cover-decoder';
 video.setAttribute('aria-hidden','true');
 video.tabIndex=-1;
 document.body.append(video);
 const canvas=document.createElement('canvas');
 canvas.width=264;
 canvas.height=176;
 const context=canvas.getContext('2d',{willReadFrequently:true});
 let closed=false;
 let retry:number|undefined;
 const timeout=window.setTimeout(close,10000);
 function close(){
  if(closed)return;
  closed=true;
  clearTimeout(timeout);
  clearTimeout(retry);
  video.onloadedmetadata=video.onloadeddata=video.onerror=null;
  video.removeAttribute('src');
  video.load();
  video.remove();
 }

 function capture(){
  if(closed||!context)return;
  if(video.readyState>=video.HAVE_CURRENT_DATA&&video.videoWidth&&video.videoHeight){
   const w=canvas.width,h=canvas.height;
   const scale=Math.max(w/video.videoWidth,h/video.videoHeight);
   const sw=w/scale,sh=h/scale;
   try{
    context.drawImage(video,(video.videoWidth-sw)/2,(video.videoHeight-sh)/2,sw,sh,0,0,w,h);
    // A black first frame is valid. Only retry an empty decoder surface.
    if(context.getImageData(w/2,h/2,1,1).data[3]){
     onCover(canvas.toDataURL('image/jpeg',.88));
     close();
     return;
    }
   }catch{
    // Restricted media should never block publishing.
    close();
    return;
   }
  }
  retry=window.setTimeout(capture,100);
 }
 video.onerror=close;
 video.onloadedmetadata=()=>{
  const duration=video.duration;
  if(Number.isFinite(duration)&&duration>0)onDuration?.(Math.ceil(duration));
 };
 video.onloadeddata=capture;
 video.src=src;
 return close;
}
