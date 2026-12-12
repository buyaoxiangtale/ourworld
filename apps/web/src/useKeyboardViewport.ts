import {useEffect} from 'react';

export function useKeyboardViewport(){
 useEffect(()=>{
  const viewport=window.visualViewport,root=document.documentElement,style=root.style;
  let restingHeight=viewport?.height??window.innerHeight;
  let layoutWidth=window.innerWidth;
  let focusFrame=0;
  let settleTimer:number|undefined;
  let formMode:'overlay'|undefined;
  let keyboardOpenedInForm=false;
  let focusScrollBody:HTMLElement|null=null;
  let measuredHeight=-1,measuredTop=-1,measuredPageTop=-1,measuredRest=-1;
  const keyboardEditors='.keyboard-form > .modal,.profile-card-sheet,.service-cities-page,.profile-edit-page';
  const isEditorField=(element:Element)=>element.matches(
   ':is(textarea,input:is(:not([type]),[type="text"],[type="number"],[type="search"],[type="email"],[type="password"],[type="tel"],[type="url"])):not([readonly],:disabled)')&&
   !!element.closest(keyboardEditors)&&!element.closest('[inert]');
  const editorScroller=(field:Element)=>field.closest<HTMLElement>('.modal-body,.profile-about-editor-body,.profile-edit-scroll');
  const clearFocusSpace=()=>{
   focusScrollBody?.removeAttribute('data-keyboard-focus-space');
   focusScrollBody?.style.removeProperty('--keyboard-focus-space');
   focusScrollBody=null;
  };
  const revealBeforeFocus=(field:HTMLElement)=>{
   const scroller=editorScroller(field);
   // The group picker keeps its search and name fields above a separate results list.
   if(!scroller||scroller.closest('.group-picker,.profile-field-editor')||!['auto','scroll'].includes(getComputedStyle(scroller).overflowY))return false;
   if(focusScrollBody&&focusScrollBody!==scroller)clearFocusSpace();
   const shift=Math.ceil(field.getBoundingClientRect().top-scroller.getBoundingClientRect().top-40);
   if(shift<=0)return false;
   // WebKit may pan the whole viewport to reveal a field before the keyboard
   // resizes it. Bring the field into the upper part of its own scroll area first.
   const extra=shift+scroller.scrollTop-(scroller.scrollHeight-scroller.clientHeight);
   if(extra>0){
    const space=parseFloat(scroller.style.getPropertyValue('--keyboard-focus-space'))||0;
    scroller.style.setProperty('--keyboard-focus-space',`${space+Math.ceil(extra)}px`);
    scroller.setAttribute('data-keyboard-focus-space','');
    focusScrollBody=scroller;
   }
   scroller.scrollBy({top:shift,behavior:'instant'});
   return true;
  };
  const keepFieldVisible=(field:Element,height:number,viewportTop:number)=>{
   const scroller=editorScroller(field);
   if(!scroller)return;
   const box=field.getBoundingClientRect(),area=scroller.getBoundingClientRect();
   const top=Math.max(area.top,viewportTop)+8;
   const bottom=Math.min(area.bottom,viewportTop+height)-8;
   if(bottom<=top)return;
   const fieldBottom=Math.min(box.bottom,box.top+bottom-top);
   const shift=box.top<top?box.top-top:Math.max(0,fieldBottom-bottom);
   if(Math.abs(shift)>1)scroller.scrollBy({top:shift,behavior:'instant'});
  };
  const visualTop=()=>Math.max(0,viewport?.offsetTop??0);
  const editorPageTop=(height:number)=>{
   const scrollTop=window.scrollY;
   const pageTop=viewport?.pageTop??scrollTop+visualTop();
   // An absolute frame needs document coordinates. The viewport's layout
   // offset can lag behind pageTop during the iOS keyboard animation.
   const maxPan=Math.max(0,Math.max(restingHeight,window.innerHeight)-height);
   return scrollTop+Math.min(maxPan,Math.max(0,pageTop-scrollTop));
  };
  const activeEditorField=()=>{
   const field=document.activeElement;
   return field&&isEditorField(field)?field:undefined;
  };
  const update=(settled=false)=>{
   if(viewport&&viewport.scale!==1)return;
   const height=viewport?.height??window.innerHeight;
   const top=visualTop();
   const editing=document.activeElement?.matches('input,textarea,[contenteditable="true"]');
   const field=activeEditorField();
   const touch=navigator.maxTouchPoints>0;
   const widthChanged=layoutWidth!==window.innerWidth;
   // Keep the resting size through the last frames of dismissal, even if
   // the browser blurs the input before expanding the visual viewport.
   const wasResizing=root.hasAttribute('data-keyboard-resizing');
   if(widthChanged||(!editing&&!formMode&&!wasResizing)){
    restingHeight=height;
    layoutWidth=window.innerWidth;
   }
   const reduced=Math.max(restingHeight,window.innerHeight)-height>90;
   const keyboard=touch&&reduced&&!!(editing||root.hasAttribute('data-soft-keyboard'));
   const resizing=touch&&height<restingHeight-1&&!!(editing||wasResizing)&&(!settled||keyboard);
   root.toggleAttribute('data-soft-keyboard',keyboard);
   root.toggleAttribute('data-keyboard-resizing',resizing);
   if(touch&&field)formMode='overlay';
   else if(editing||widthChanged||(!keyboard&&(height>=restingHeight-2||settled)))formMode=undefined;
   if(settled&&!formMode&&!keyboard)restingHeight=height;
   const pageTop=editorPageTop(height);
   if(root.dataset.profileInput!==formMode){
    if(formMode)root.dataset.profileInput=formMode;
    else root.removeAttribute('data-profile-input');
   }
   if(measuredHeight!==height)style.setProperty('--app-height',`${height}px`);
   if(measuredTop!==top)style.setProperty('--app-viewport-top',`${top}px`);
   if(measuredPageTop!==pageTop)style.setProperty('--app-viewport-page-top',`${pageTop}px`);
   if(measuredRest!==restingHeight)style.setProperty('--app-resting-height',`${restingHeight}px`);
   measuredHeight=height;measuredTop=top;measuredPageTop=pageTop;measuredRest=restingHeight;
   if(field&&keyboard){
    keyboardOpenedInForm=true;
    if(!field.closest('.profile-field-editor'))keepFieldVisible(field,height,pageTop-window.scrollY);
   }
   if(!formMode||(keyboardOpenedInForm&&!keyboard&&height>=restingHeight-2)){
    clearFocusSpace();
    keyboardOpenedInForm=false;
   }
   clearTimeout(settleTimer);
   if(!keyboard&&(resizing||(!field&&formMode)))settleTimer=window.setTimeout(()=>update(true),220);
  };
  const followViewport=()=>{
   if(!viewport||!navigator.maxTouchPoints)return;
   cancelAnimationFrame(focusFrame);
   const until=performance.now()+900;
   const follow=(now:number)=>{
    // WebKit can pan the focused field before it dispatches a viewport event.
    if(measuredHeight!==viewport.height||measuredTop!==visualTop()||measuredPageTop!==editorPageTop(viewport.height))update();
    if(now<until)focusFrame=requestAnimationFrame(follow);
   };
   focusFrame=requestAnimationFrame(follow);
  };
  const onViewportChange=()=>{
   // Commit the new geometry before the frame that displays the keyboard.
   update();
   if(document.activeElement?.closest(keyboardEditors))followViewport();
  };
  const onInputFocus=(event:FocusEvent)=>{
   if(!(event.target instanceof HTMLElement))return;
   if(isEditorField(event.target)||event.target.matches('input[type="search"]')){
    // On focusout, the next active field is resolved after the event.
    if(event.type==='focusin')update();
    else queueMicrotask(()=>update());
    followViewport();
   }else if(event.target.matches('.message-composer textarea'))followViewport();
  };
  const onEditorTap=(event:MouseEvent)=>{
   if(event.button!==0||event.defaultPrevented||!navigator.maxTouchPoints||!CSS.supports('-webkit-touch-callout','none'))return;
   const field=event.target;
   if(!(field instanceof HTMLElement)||!isEditorField(field))return;
   if(document.activeElement!==field){
    if(revealBeforeFocus(field))event.preventDefault();
    field.focus({preventScroll:true});
   }
   followViewport();
  };
  update();
  viewport?.addEventListener('resize',onViewportChange);
  viewport?.addEventListener('scroll',onViewportChange);
  window.addEventListener('resize',onViewportChange);
  window.addEventListener('scroll',onViewportChange,{passive:true});
  document.addEventListener('focusin',onInputFocus);
  document.addEventListener('focusout',onInputFocus);
  document.addEventListener('mousedown',onEditorTap);
  return()=>{
   root.removeAttribute('data-soft-keyboard');
   root.removeAttribute('data-keyboard-resizing');
   root.removeAttribute('data-profile-input');
   viewport?.removeEventListener('resize',onViewportChange);
   viewport?.removeEventListener('scroll',onViewportChange);
   window.removeEventListener('resize',onViewportChange);
   window.removeEventListener('scroll',onViewportChange);
   document.removeEventListener('focusin',onInputFocus);
   document.removeEventListener('focusout',onInputFocus);
   document.removeEventListener('mousedown',onEditorTap);
   cancelAnimationFrame(focusFrame);
   clearTimeout(settleTimer);
   clearFocusSpace();
  };
 },[]);
}
