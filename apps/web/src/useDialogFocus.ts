import {useEffect,useRef} from 'react';
import {useSlideExit} from './SlidePresence';

export function useDialogFocus(onClose:()=>void,active=true,modal=true){
 const root=useRef<HTMLElement|null>(null),close=useRef(onClose);close.current=onClose;
 useSlideExit(root);
 useEffect(()=>{
  const previous=document.activeElement as HTMLElement|null;
  const dialog=root.current;if(!active||!dialog)return;
  const controls=()=>Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
  // Announce the dialog without highlighting an action before the user chooses one.
  dialog.tabIndex=-1;
  if(!dialog.contains(document.activeElement))dialog.focus({preventScroll:true});
  const key=(event:KeyboardEvent)=>{
   // Candidate selection belongs to the input method, including Escape and Tab.
   if(event.isComposing||event.keyCode===229)return;
   const top=Array.from(document.querySelectorAll('[role="dialog"][aria-modal]')).filter(element=>element.getClientRects().length>0&&!element.closest('[inert]')).at(-1);
   if(top!==dialog)return;
   if(event.key==='Escape'){event.preventDefault();close.current();}
   if(modal&&event.key==='Tab'){
    const elements=controls(),first=elements[0],last=elements.at(-1);
    const active=document.activeElement;
    if(!first){event.preventDefault();return;}
    if(active===dialog||!dialog.contains(active)||(event.shiftKey?active===first:active===last)){
     event.preventDefault();
     (event.shiftKey?last:first)?.focus();
    }
   }
  };
  document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);if(previous?.isConnected&&(document.activeElement===document.body||dialog.contains(document.activeElement)))previous.focus({preventScroll:true});};
 },[active,modal]);return root;
}
