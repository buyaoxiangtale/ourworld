import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { swipeDirection, swipeMotion } from './swipe-physics';

const atRest={x:0,y:0};
const pointerSlop=10,doubleTapWindow=350,doubleTapRadius=28;
const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const springDamping=2*Math.sqrt(swipeMotion.springStiffness)*swipeMotion.springDampingPercent/100;

export function useSwipeDeck(key:string|undefined,authorize:()=>boolean,connect:()=>Promise<boolean>,advance:()=>void,openProfile:()=>void){
 const root=useRef<HTMLDivElement>(null),card=useRef<HTMLElement>(null);
 const animation=useRef(0),offset=useRef(atRest),width=useRef(320);
 const motionTimer=useRef<number|undefined>(undefined);
 const gesture=useRef<{id:number;x:number;y:number;origin:typeof atRest;samples:{x:number;t:number}[];axis:'x'|'y'|null;crossed:boolean}|null>(null);
 const lastTap=useRef<{x:number;y:number;time:number;pointerType:string}|null>(null);
 const [phase,setPhase]=useState<'idle'|'dragging'|'returning'|'connecting'|'committing'>('idle');
 const locked=useRef(false),alive=useRef(true),version=useRef(0);
 const callbacks=useRef({authorize,connect,advance,openProfile});callbacks.current={authorize,connect,advance,openProfile};
 const stopMotion=()=>{cancelAnimationFrame(animation.current);window.clearTimeout(motionTimer.current);};
 const measure=()=>{width.current=card.current?.clientWidth||320;};
 const paint=(x:number,y=0,opacity=1)=>{
  offset.current={x,y};
  const drag=x/width.current,p=Math.min(Math.abs(drag)*100/swipeMotion.distancePercent,1),style=root.current?.style;
  style?.setProperty('--swipe-x',`${x}px`);style?.setProperty('--swipe-y',`${y}px`);
  style?.setProperty('--swipe-angle',`${18*Math.tanh(drag*2.4)}deg`);style?.setProperty('--swipe-progress',String(p));
  style?.setProperty('--swipe-opacity',String(opacity));
  style?.setProperty('--right-progress',String(x>0?p:0));style?.setProperty('--left-progress',String(x<0?p:0));
 };
 const springBack=(velocity=0,connecting=false)=>{
  stopMotion();
  const settle=()=>{paint(0);if(!connecting)setPhase('idle');};
  if(reducedMotion()||Math.hypot(offset.current.x,offset.current.y)<.5){settle();return;}
  if(!connecting)setPhase('returning');
  let {x,y}=offset.current,vx=velocity,vy=0,last=performance.now();
  const tick=(now:number)=>{
   if(!alive.current)return;
   const dt=Math.min((now-last)/1000,.025);last=now;
   vx-=(swipeMotion.springStiffness*x+springDamping*vx)*dt;
   vy-=(swipeMotion.springStiffness*y+springDamping*vy)*dt;
   x+=vx*dt;y+=vy*dt;
   if(Math.hypot(x,y)<.5&&Math.hypot(vx,vy)<5){settle();return;}
   paint(x,y);animation.current=requestAnimationFrame(tick);
  };
  animation.current=requestAnimationFrame(tick);
 };
 const interrupt=(id?:number)=>{
  const current=gesture.current;
  if(id===undefined||current?.id===id)lastTap.current=null;
  if(!current||(id!==undefined&&current.id!==id))return;
  gesture.current=null;
  if(!locked.current)springBack();
 };
 const choose=async(direction:-1|1,velocity=0)=>{
  if(locked.current||!key)return;
  lastTap.current=null;
  if(direction>0&&!callbacks.current.authorize()){springBack();return;}
  gesture.current=null;locked.current=true;stopMotion();measure();
  const generation=version.current;
  if(direction>0){
   setPhase('connecting');
   // A quick response continues the throw from the point of release.
   // If it takes longer, settle the card so it stays readable while waiting.
   motionTimer.current=window.setTimeout(()=>springBack(0,true),160);
   let success=false;
   try{success=await callbacks.current.connect();}catch{ /* Restore the card on a failed connection. */ }
   if(!alive.current||generation!==version.current)return;
   if(!success){locked.current=false;springBack();return;}
  }
  stopMotion();setPhase('committing');
  const finish=()=>{
   stopMotion();
   if(!alive.current||generation!==version.current)return;
   callbacks.current.advance();
  };
  if(reducedMotion()){
   paint(offset.current.x,0,0);
   finish();
   return;
  }
  const initial=offset.current,span=width.current;
  const target=direction*Math.max(span*1.55,direction*initial.x+span*.25);
  const duration=Math.max(swipeMotion.exitMin,Math.min(swipeMotion.exitMax,Math.abs(target-initial.x)/Math.max(Math.abs(velocity),span*4)*1000));
  const start=performance.now();
  const tick=(now:number)=>{
   if(!alive.current||generation!==version.current)return;
   const progress=Math.min(1,(now-start)/duration);
   const travel=1-Math.pow(1-progress,3);
   paint(initial.x+(target-initial.x)*travel,initial.y-38*travel,Math.min(1,(1-progress)*3));
   if(progress<1){animation.current=requestAnimationFrame(tick);return;}
   finish();
  };
  animation.current=requestAnimationFrame(tick);
  // A suspended frame callback must not strand the deck on a background card.
  motionTimer.current=window.setTimeout(finish,duration+120);
 };
 useLayoutEffect(()=>{version.current++;locked.current=false;stopMotion();paint(0);setPhase('idle');gesture.current=null;lastTap.current=null;},[key]);
 useEffect(()=>{
  alive.current=true;
  const blur=()=>interrupt();
  window.addEventListener('blur',blur);
  return()=>{alive.current=false;version.current++;stopMotion();window.removeEventListener('blur',blur);};
 },[]);
 return {root,card,phase,busy:phase==='connecting'||phase==='committing',choose,
  onPointerDown:(e:PointerEvent<HTMLElement>)=>{
   if(locked.current||!e.isPrimary||e.button!==0)return;
   if(e.target instanceof Element&&e.target.closest('button,a')){lastTap.current=null;return;}
   stopMotion();measure();
   gesture.current={id:e.pointerId,x:e.clientX,y:e.clientY,origin:offset.current,samples:[{x:e.clientX,t:performance.now()}],axis:null,crossed:false};
   e.currentTarget.setPointerCapture(e.pointerId);
  },
  onPointerMove:(e:PointerEvent<HTMLElement>)=>{const g=gesture.current;if(!g||g.id!==e.pointerId)return;const x=e.clientX-g.x,y=e.clientY-g.y;
   if(e.pointerType==='mouse'&&!(e.buttons&1)){interrupt(e.pointerId);return;}
   if(!g.axis&&Math.hypot(x,y)>pointerSlop){g.axis=Math.abs(x)>Math.abs(y)*1.2?'x':'y';if(g.axis==='x')setPhase('dragging');}
   if(g.axis!=='x')return;const now=performance.now();g.samples=g.samples.filter(s=>now-s.t<100);g.samples.push({x:e.clientX,t:now});
   paint(g.origin.x+x,Math.max(-58,Math.min(58,g.origin.y+y*.62)));
   if(!g.crossed&&Math.abs(g.origin.x+x)>=width.current*swipeMotion.distancePercent/100){g.crossed=true;window.navigator.vibrate?.(8);}
  },
  onPointerUp:(e:PointerEvent<HTMLElement>)=>{
   const g=gesture.current;if(!g||g.id!==e.pointerId)return;
   gesture.current=null;
   const x=e.clientX-g.x,y=e.clientY-g.y,now=performance.now();
   const sample=g.samples.find(s=>now-s.t<120),velocity=sample?(e.clientX-sample.x)/Math.max(1,now-sample.t)*1000:0;
   const direction=g.axis==='x'?swipeDirection(g.origin.x+x,y,width.current,velocity):0;
   if(direction){void choose(direction,velocity);return;}
   springBack(g.axis==='x'?velocity:0);
   if(g.axis||Math.hypot(x,y)>pointerSlop||now-g.samples[0].t>doubleTapWindow||Math.hypot(g.origin.x,g.origin.y)>=.5){
    lastTap.current=null;
    return;
   }
   const first=lastTap.current;
   if(first&&first.pointerType===e.pointerType&&now-first.time<=doubleTapWindow&&Math.hypot(e.clientX-first.x,e.clientY-first.y)<=doubleTapRadius){
    lastTap.current=null;
    callbacks.current.openProfile();
   }else lastTap.current={x:e.clientX,y:e.clientY,time:now,pointerType:e.pointerType};
  },
  onPointerCancel:(e:PointerEvent<HTMLElement>)=>interrupt(e.pointerId),
  onLostPointerCapture:(e:PointerEvent<HTMLElement>)=>interrupt(e.pointerId),
 };
}
