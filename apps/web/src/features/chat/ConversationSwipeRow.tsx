import { useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useApp } from '../../context';

type Gesture = { id: number; x: number; y: number; width: number; start: number; horizontal: boolean };

export function ConversationSwipeRow({children, open, onReveal, onClose, onOpen, onUnread, onRemove}: {
 children: ReactNode;
 open: boolean;
 onReveal: () => void;
 onClose: () => void;
 onOpen: () => void;
 onUnread: () => void;
 onRemove: () => void;
}) {
 const {t}=useApp();
 const id=useId();
 const actions=useRef<HTMLDivElement>(null);
 const gesture=useRef<Gesture|null>(null);
 const ignoreClick=useRef(false);
 const [offset,setOffset]=useState<number|null>(null);
 const clamp=(value:number,width:number)=>Math.max(-width,Math.min(0,value));
 const finish=(event:PointerEvent<HTMLButtonElement>,cancelled=false)=>{
  const current=gesture.current;
  if(!current||current.id!==event.pointerId)return;
  gesture.current=null;
  setOffset(null);
  if(!current.horizontal||cancelled)return;
  const displacement=event.clientX-current.x;
  const next=clamp(current.start+displacement,current.width);
  if(next < -current.width*(open ? .68 : .32))onReveal();
  else onClose();
 };
 return <div className="conversation-swipe" data-open={open||undefined} data-dragging={offset!==null||undefined}
  onKeyDown={event=>{
   if(open&&event.key==='Escape'){
    event.preventDefault();
    event.currentTarget.querySelector('button')?.focus({preventScroll:true});
    onClose();
   }
  }}>
  <button className="conversation-row" type="button" aria-expanded={open} aria-controls={id}
   aria-keyshortcuts="ArrowLeft ArrowRight" style={offset===null?undefined:{transform:`translateX(${offset}px)`}}
   onPointerDown={event=>{
    if(!event.isPrimary||event.button!==0)return;
    const width=actions.current?.offsetWidth;
    if(!width)return;
    ignoreClick.current=false;
    gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY,width,start:open?-width:0,horizontal:false};
   }}
   onPointerMove={event=>{
    const current=gesture.current;
    if(!current||current.id!==event.pointerId)return;
    const dx=event.clientX-current.x,dy=event.clientY-current.y;
    if(!current.horizontal){
     if(Math.hypot(dx,dy)<8)return;
     if(Math.abs(dx)<=Math.abs(dy)*1.2){
      gesture.current=null;
      ignoreClick.current=true;
      return;
     }
     current.horizontal=true;
     ignoreClick.current=true;
     event.currentTarget.setPointerCapture(event.pointerId);
    }
    setOffset(clamp(current.start+dx,current.width));
   }}
   onPointerLeave={()=>{if(!gesture.current?.horizontal)gesture.current=null;}}
   onPointerUp={finish}
   onPointerCancel={event=>finish(event,true)}
   onLostPointerCapture={event=>{
    // Touch starts with implicit capture on the hit child. Moving capture to the row keeps the drag active.
    if(event.target===event.currentTarget)finish(event,true);
   }}
   onContextMenu={event=>{event.preventDefault();onReveal();}}
   onKeyDown={event=>{
    if(event.key==='ArrowLeft'){event.preventDefault();onReveal();}
    if(event.key==='ArrowRight'&&open){event.preventDefault();onClose();}
   }}
   onClick={event=>{
    if(ignoreClick.current&&event.detail>0){ignoreClick.current=false;return;}
    if(open)onClose();
    else onOpen();
   }}>{children}</button>
  <div className="conversation-swipe-actions" id={id} ref={actions} inert={!open}>
   <button type="button" className="conversation-action-unread" onClick={onUnread}>{t('标为未读','Mark unread')}</button>
   <button type="button" className="conversation-action-remove" onClick={onRemove}>{t('删除','Delete')}</button>
  </div>
 </div>;
}
