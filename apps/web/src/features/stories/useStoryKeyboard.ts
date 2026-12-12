import {useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {useApp} from '../../context';

export const storyWritingFields='.story-writing input:not([readonly]),.story-writing textarea';

export function useStoryKeyboard(active=true,{composerLayer,readerLayer}:{
 composerLayer?:RefObject<HTMLDivElement|null>;readerLayer?:RefObject<HTMLDivElement|null>;
}={}){
 const {appViewport}=useApp();
 const [keyboardOpen,setKeyboardOpen]=useState(false);
 const onFinishTyping=useRef<()=>void>(null);
 useLayoutEffect(()=>{
  const shell=appViewport.current?.closest<HTMLElement>('.app-shell');
  const layer=composerLayer?.current;
  const surface=layer??readerLayer?.current??shell;
  const viewport=window.visualViewport;
  if(!active||!surface||!viewport)return;
  const webkitTouch=navigator.maxTouchPoints>0&&CSS.supports('-webkit-touch-callout','none');
  const keyboard=(navigator as Navigator & {virtualKeyboard?:EventTarget & {boundingRect:DOMRectReadOnly}}).virtualKeyboard;
  let layoutWidth=window.innerWidth;
  let restingHeight=viewport.height*viewport.scale;
  let readerHeight=viewport.height;
  let readerWidth=viewport.width;
  let holdReadingPosition=false;
  let composerHeight:number|undefined;
  let fieldHandoffUntil=0;
  let holdingComposerForHandoff=false;
  let lastKeyboardOpen:boolean|undefined;
  const viewportOrigin=()=>{
   const offsetTop=Math.max(0,viewport.offsetTop),offsetLeft=Math.max(0,viewport.offsetLeft);
   if(!layer)return [offsetTop,offsetLeft] as const;
   const {top,left}=layer.getBoundingClientRect();
   // At normal zoom, keep the iOS editor at the top of the page. Applying
   // WebKit's keyboard focus offset also moves the focused field down again.
   if(webkitTouch&&viewport.scale===1)return [-top,offsetLeft-left] as const;
   // During the keyboard animation the offset can arrive before the new height.
   const maxPan=Math.max(0,Math.max(restingHeight,window.innerHeight)/viewport.scale-viewport.height);
   return [Math.min(offsetTop,maxPan)-top,offsetLeft-left] as const;
  };
  const sync=(viewportSettled=false,[top,left]=viewportOrigin())=>{
   // Normalize pinch zoom. Some keyboards resize both viewports, others only the visual one.
   const height=viewport.height*viewport.scale;
   const field=document.activeElement;
   const composing=field?.matches(storyWritingFields);
   // A comment is written over the current page. Keep its layout through focus
   // and the keyboard's dismissal animation, even on layout-resizing browsers.
   const commenting=field?.matches('.story-comment-composer input')===true;
   const dismissed=viewportSettled&&readerHeight-viewport.height<90;
   if(viewport.width!==readerWidth||viewport.height>=readerHeight||(!commenting&&(!holdReadingPosition||dismissed))){
    readerHeight=viewport.height;
    readerWidth=viewport.width;
    holdReadingPosition=false;
   }
   if(commenting)holdReadingPosition=true;
   if(!layer)surface.style.setProperty('--story-reader-height',`${readerHeight}px`);
   // Keep the dock's resting position through the last frames of dismissal,
   // even if losing focus already made the keyboard count as closed.
   const widthChanged=layoutWidth!==window.innerWidth;
   const idle=!composing&&!commenting&&composerHeight===undefined;
   if(widthChanged||(idle&&(!layer||viewportSettled||height>=restingHeight))){
    restingHeight=height;
    layoutWidth=window.innerWidth;
   }
   const occluded=Math.max(restingHeight,window.innerHeight)-height;
   const reportedKeyboard=(keyboard?.boundingRect.height??0)>0;
   const visible=reportedKeyboard||(navigator.maxTouchPoints>0&&occluded>90);
   // Expansion while the editor is blurred is a closing animation. A new
   // focus event can still start a handoff if the user taps the other field.
   if(!composing&&composerHeight!==undefined&&visible&&viewport.height>composerHeight)fieldHandoffUntil=0;
   // Only hold the previous size when moving focus between writing fields.
   // A native keyboard dismissal can restore the viewport with focus intact.
   holdingComposerForHandoff=composerHeight!==undefined&&!visible&&!widthChanged&&performance.now()<fieldHandoffUntil;
   if(visible&&(composing||composerHeight!==undefined))composerHeight=viewport.height;
   else if(!holdingComposerForHandoff)composerHeight=undefined;
   // A browser toolbar can leave the restored viewport slightly shorter,
   // including when iOS closes the keyboard without moving focus.
   const updateRestingHeight=!!layer&&!visible&&composerHeight===undefined&&height<restingHeight;
   if(updateRestingHeight&&viewportSettled)restingHeight=height;
   const keyboardOpen=composerHeight!==undefined||(commenting&&visible);
   if(keyboardOpen!==lastKeyboardOpen){
    lastKeyboardOpen=keyboardOpen;
    setKeyboardOpen(keyboardOpen);
   }
   const availableHeight=composerHeight??viewport.height;
   surface.style.setProperty('--story-viewport-height',`${availableHeight}px`);
   surface.style.setProperty('--story-viewport-width',`${viewport.width}px`);
   surface.style.setProperty('--story-viewport-top',`${top}px`);
   surface.style.setProperty('--story-viewport-left',`${left}px`);
   if(layer)layer.style.setProperty('--story-composer-overlap',`${Math.max(0,restingHeight/viewport.scale-availableHeight)}px`);
   return updateRestingHeight;
  };
  let settleTimer:number|undefined;
  const measure=(origin?:ReturnType<typeof viewportOrigin>)=>{
   const shorterRestingViewport=sync(false,origin);
   window.clearTimeout(settleTimer);
   if(holdReadingPosition||shorterRestingViewport)settleTimer=window.setTimeout(()=>sync(true),holdReadingPosition?450:160);
  };
  // During native keyboard animations WebKit can change the visible area
  // several frames before delivering its scroll/resize notification.
  let focusFrame=0;
  let photoFrame=0;
  let fieldPaintFrame=0;
  let fieldWithPreview:HTMLInputElement|HTMLTextAreaElement|undefined;
  let heldPhotoPointer:number|undefined;
  const restoreFieldPaint=()=>{
   cancelAnimationFrame(fieldPaintFrame);
   if(fieldWithPreview)delete fieldWithPreview.dataset.focusPreview;
   fieldWithPreview=undefined;
  };
  const prepareFieldPaint=(event:FocusEvent|TouchEvent)=>{
   if(!webkitTouch||viewport.scale!==1||composerHeight!==undefined)return;
   const field=event.target;
   if(!(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement)||
    !field.matches(storyWritingFields)||field.disabled||field.readOnly)return;
   // Dismissing the iOS keyboard can leave focus on the field, in which
   // case tapping it again won't dispatch another focus event.
   if('touches' in event&&(field!==document.activeElement||event.touches.length))return;
   const preview=field.nextElementSibling;
   if(!(preview instanceof HTMLElement)||!preview.classList.contains('story-writing-preview'))return;
   restoreFieldPaint();
   // WebKit can pan the page while it reveals a newly focused control.
   // Briefly suppress the control's paint while keeping its native hit area.
   const {scrollLeft,scrollTop}=field;
   if(preview instanceof HTMLInputElement){
    preview.value=field.value;
    preview.placeholder=field.placeholder;
   }else preview.textContent=field.value||field.placeholder;
   field.dataset.focusPreview='';
   preview.scrollLeft=scrollLeft;
   preview.scrollTop=scrollTop;
   fieldWithPreview=field;
   fieldPaintFrame=requestAnimationFrame(()=>{
    fieldPaintFrame=requestAnimationFrame(restoreFieldPaint);
   });
  };
  const followViewport=(measureFirst=false)=>{
   cancelAnimationFrame(focusFrame);
   const until=performance.now()+900;
   let [previousTop,previousLeft]=viewportOrigin();
   let previousHeight=viewport.height,previousWidth=viewport.width;
   const follow=(time:number)=>{
    const origin=viewportOrigin();
    if(measureFirst||previousTop!==origin[0]||previousLeft!==origin[1]||
     previousHeight!==viewport.height||previousWidth!==viewport.width||
     (holdingComposerForHandoff&&time>=fieldHandoffUntil)){
     measureFirst=false;
     [previousTop,previousLeft]=origin;
     previousHeight=viewport.height;
     previousWidth=viewport.width;
     measure(origin);
    }
    if(time<until)focusFrame=requestAnimationFrame(follow);
   };
   focusFrame=requestAnimationFrame(follow);
  };
  const afterFocus=(event:FocusEvent)=>{
   const target=event.target;
   const writingField=target instanceof HTMLElement&&target.matches(storyWritingFields);
   if(writingField&&composerHeight!==undefined)fieldHandoffUntil=performance.now()+180;
   if(writingField||(target instanceof HTMLElement&&target.matches('.story-comment-field input'))){
    followViewport(true);
   }else{
    cancelAnimationFrame(focusFrame);
    focusFrame=requestAnimationFrame(()=>measure());
   }
  };
  const onViewportChange=()=>{
   measure();
   if(composerHeight!==undefined||document.activeElement?.closest('.story-writing'))followViewport();
  };
  const beforeWritingTap=(event:PointerEvent)=>{
   // Native dismissal can leave the field focused, so a tap may not fire focusin.
   if(!(event.target instanceof Element)||!event.target.matches(storyWritingFields))return;
   // Keep the fields under the finger if the keyboard closes mid-tap.
   if(layer&&event.pointerType==='touch'&&layer.querySelector('.story-editor-photos')?.getClientRects().length===0){
    cancelAnimationFrame(photoFrame);
    heldPhotoPointer=event.pointerId;
    layer.dataset.holdPhotos='';
   }
   followViewport(true);
  };
  const afterWritingTap=(event:PointerEvent)=>{
   if(!layer||event.pointerId!==heldPhotoPointer)return;
   heldPhotoPointer=undefined;
   photoFrame=requestAnimationFrame(()=>delete layer.dataset.holdPhotos);
  };
  onFinishTyping.current=()=>{
   fieldHandoffUntil=0;
   onViewportChange();
  };
  measure();
  keyboard?.addEventListener('geometrychange',onViewportChange);
  viewport.addEventListener('resize',onViewportChange);
  viewport.addEventListener('scroll',onViewportChange);
  window.addEventListener('resize',onViewportChange);
  if(layer)window.addEventListener('scroll',onViewportChange);
  layer?.addEventListener('pointerdown',beforeWritingTap);
  if(layer){
   layer.addEventListener('focus',prepareFieldPaint,true);
   layer.addEventListener('touchend',prepareFieldPaint,{passive:true});
   window.addEventListener('pointerup',afterWritingTap,true);
   window.addEventListener('pointercancel',afterWritingTap,true);
  }
  surface.addEventListener('focusin',afterFocus);
  surface.addEventListener('focusout',afterFocus);
  return ()=>{
   onFinishTyping.current=null;
   window.clearTimeout(settleTimer);
   keyboard?.removeEventListener('geometrychange',onViewportChange);
   viewport.removeEventListener('resize',onViewportChange);
   viewport.removeEventListener('scroll',onViewportChange);
   window.removeEventListener('resize',onViewportChange);
   if(layer)window.removeEventListener('scroll',onViewportChange);
   layer?.removeEventListener('pointerdown',beforeWritingTap);
   if(layer){
    layer.removeEventListener('focus',prepareFieldPaint,true);
    layer.removeEventListener('touchend',prepareFieldPaint);
    window.removeEventListener('pointerup',afterWritingTap,true);
    window.removeEventListener('pointercancel',afterWritingTap,true);
    delete layer.dataset.holdPhotos;
   }
   cancelAnimationFrame(focusFrame);
   cancelAnimationFrame(photoFrame);
   restoreFieldPaint();
   surface.removeEventListener('focusin',afterFocus);
   surface.removeEventListener('focusout',afterFocus);
   surface.style.removeProperty(layer?'--story-composer-overlap':'--story-reader-height');
   for(const name of ['height','width','top','left'])surface.style.removeProperty('--story-viewport-'+name);
  };
 },[appViewport,active,composerLayer,readerLayer]);
 return {keyboardOpen,onFinishTyping};
}
