import {SlidePresence} from './SlidePresence';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import type { ActivityCounts, Locale, User } from '@yotrip/contracts';
import { api, connectRealtime, getSession, send, setSession } from './api';
import { AppContext, useApp, type ToastKind } from './context';
import { readLocale, translator } from './i18n';
import { Auth } from './Auth';
import { Explore, type CityDestination } from './Explore';
import { NavEarth } from './NavEarth';
import { NavPlanet } from './NavPlanet';
import { Button, ErrorBox, Loading, Modal } from './ui';
import { errorMessage, useLoad, useRealtime } from './hooks';
import { readConversationListState, saveConversationListState } from './conversation-list-state';
import { claimGuestContacts, usePendingContacts } from './features/chat/pending-contacts';
import { GuideVerificationDialog } from './features/profile/GuideVerificationDialog';
import { AgencyVerificationDialog } from './features/profile/AgencyVerificationDialog';

const Chat=lazy(()=>import('./Chat').then(module=>({default:module.Chat})));
const Stories=lazy(()=>import('./Stories').then(module=>({default:module.Stories})));
const Profile=lazy(()=>import('./features/profile/Profile').then(module=>({default:module.Profile})));
const PublicProfile=lazy(()=>import('./features/profile/Profile').then(module=>({default:module.PublicProfile})));
const Admin=lazy(()=>import('./Admin').then(module=>({default:module.Admin})));

export function App(){
 const appFrame=useRef<HTMLDivElement>(null);
 const appViewport=useRef<HTMLElement>(null);
 const [navAnimated,setNavAnimated]=useState(false);
 const animateNav=useCallback(()=>setNavAnimated(true),[]);
 const [locale,setLanguage]=useState<Locale>(readLocale);const [user,setUser]=useState<User|null>(()=>getSession()?.user||null);const [tab,setTab]=useState<'earth'|'community'|'chat'|'profile'>(()=>{if(new URLSearchParams(location.search).get('story'))return 'community';const restored=sessionStorage.getItem('ourworld.frontend.tab');return restored==='community'||restored==='chat'||restored==='profile'?restored:'earth';});const [auth,setAuth]=useState(false);const [profileId,setProfileId]=useState<string|null>(null);const [notification,setNotification]=useState<{message:string;kind:ToastKind}|null>(null);const [newConversation,setNewConversation]=useState(false);const [emailAction,setEmailAction]=useState(()=>{const params=new URLSearchParams(location.search);const verify=params.get('verify');const reset=params.get('reset');const token=params.get('token');if(verify)return {token:verify,reset:false};if(reset)return {token:reset,reset:true};return token&&/verify|reset/.test(location.pathname)?{token,reset:location.pathname.includes('reset')}:null;});const pendingAction=useRef<(()=>void)|undefined>(undefined);const toastTimer=useRef<number|undefined>(undefined);const t=translator(locale);
 const [visited,setVisited]=useState(()=>({community:tab==='community',chat:tab==='chat',profile:tab==='profile'}));
 const [pendingPeerId,setPendingPeerId]=useState<string|null>(null);
 const [verification,setVerification]=useState<'guide'|'agency'|null>(null);
 const pendingContacts=usePendingContacts(user?.id);
 const [cityDestination,setCityDestination]=useState<CityDestination|null>(null);
 const clearCityDestination=useCallback(()=>setCityDestination(null),[]);
 const [navigating,startNavigation]=useTransition();
 const activateTab=(next:typeof tab,destination:CityDestination|null=null)=>startNavigation(()=>{
  setProfileId(null);
  setCityDestination(destination);
  setTab(next);
 });
 useEffect(()=>{
  // A cancelled switch must not mount an unvisited tab behind the current one.
  if(tab!=='earth')setVisited(previous=>previous[tab]?previous:{...previous,[tab]:true});
 },[tab]);
 useEffect(()=>{sessionStorage.removeItem('ourworld.frontend.tab');},[]);
 const setLocale=(next:Locale)=>{setLanguage(next);localStorage.setItem('ourworld.locale',next);setNotification(null);};
 useEffect(()=>{
  document.documentElement.lang=locale==='zh'?'zh-CN':'en';
  document.title=locale==='zh'?'YoTrip · 与世界相遇':'YoTrip · Meet the world';
  document.querySelector('meta[name="description"]')?.setAttribute('content',locale==='zh'?'YoTrip，探索世界，遇见当地人。':'YoTrip — find a place, meet its people.');
 },[locale]);
 const toast=(message:string,kind:ToastKind='success',durationMs=3800)=>{setNotification({message,kind});clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setNotification(null),durationMs);};
 useEffect(()=>{
  let previous=getSession();
  const update=()=>{
   const next=getSession();
   if(previous&&(previous.user.id!==next?.user.id||previous.clientId!==next.clientId)){
    pendingAction.current=undefined;setAuth(false);setVerification(null);setPendingPeerId(null);
    setProfileId(null);setNewConversation(false);
   }
   previous=next;
   setUser(next?.user??null);
  };
  window.addEventListener('yotrip:session',update);
  return()=>window.removeEventListener('yotrip:session',update);
 },[]);
 const finishAuth=()=>{
  const session=getSession();
  const action=pendingAction.current;
  pendingAction.current=undefined;
  setAuth(false);setVerification(null);
  if(action&&session?.user.verified)window.setTimeout(()=>{
   if(getSession()?.clientId===session.clientId)action();
  },0);
 };
 const startSession=(session:NonNullable<Parameters<typeof setSession>[0]>)=>{
  claimGuestContacts(session.user.id);
  setSession(session);
 };
 useEffect(()=>{if(!user)return;return connectRealtime();},[user?.id,getSession()?.accessToken]);
 const activity=useLoad(async()=>user?.verified?{userId:user.id,counts:await api<ActivityCounts>('/activity/unread')}:undefined,[user?.id,user?.verified]);
 const activityCounts=activity.data?.userId===user?.id?activity.data?.counts:undefined;
 const hasUnreadActivity=(activityCounts?.reactions??0)>0||(activityCounts?.comments??0)>0;
 useRealtime(event=>{
  if(event.event==='activity.changed'||event.event==='auth.ready')activity.reload();
 });
 useEffect(()=>{const notify=(e:Event)=>{const kind=(e as CustomEvent).detail?.event;if(tab!=='chat'&&['conversation.created','message.created','group.created','group.message.created'].includes(kind))setNewConversation(true);};window.addEventListener('yotrip:realtime',notify);return()=>window.removeEventListener('yotrip:realtime',notify);},[tab]);
 const refreshUser=async()=>{const before=getSession();if(!before)return;const next=await api<User>('/me');const current=getSession();if(current?.clientId===before.clientId)setSession({...current,user:next});};
 useEffect(()=>{if(getSession())void refreshUser().catch(()=>{});},[]);
 const requireAuth=(action?:()=>void)=>{const current=getSession()?.user;if(current?.verified)return true;pendingAction.current=action;setAuth(true);return false;};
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
   if(widthChanged||(!editing&&!formMode&&!root.hasAttribute('data-soft-keyboard'))){
    restingHeight=height;
    layoutWidth=window.innerWidth;
   }
   const reduced=Math.max(restingHeight,window.innerHeight)-height>90;
   const keyboard=touch&&reduced&&!!(editing||root.hasAttribute('data-soft-keyboard'));
   root.toggleAttribute('data-soft-keyboard',keyboard);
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
   if(!field&&formMode&&!keyboard)settleTimer=window.setTimeout(()=>update(true),220);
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
   if(isEditorField(event.target)){
    // On focusout, the next active field is resolved after the event.
    if(event.type==='focusin')update();
    else queueMicrotask(()=>update());
    followViewport();
   }else if(event.target.matches('.message-composer textarea,.conversation-search input'))followViewport();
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
 const admin=location.pathname.startsWith('/admin');
 const conversationAdded=(conversationId:string,peerId?:string)=>{
  if(user&&readConversationListState(user.id,conversationId)!=='unread')saveConversationListState(user.id,conversationId);
  setNewConversation(true);
  window.dispatchEvent(new CustomEvent('yotrip:realtime',{detail:{event:'conversation.created',data:{conversationId,peerId,local:true}}}));
 };
 const account=getSession()?.clientId||'guest';
 const authOverlay=auth||!!verification||!!emailAction;
 const VerificationDialog=verification==='guide'?GuideVerificationDialog:AgencyVerificationDialog;
 const overlays=<>
  <Suspense fallback={null}><SlidePresence>{profileId&&<PublicProfile userId={profileId} blocked={authOverlay} onClose={()=>setProfileId(null)}
   onOpenCity={destination=>{setNotification(null);activateTab('earth',destination);}}/>}</SlidePresence></Suspense>
  {auth&&<Auth onClose={finishAuth} onSession={startSession} onRequestVerification={kind=>{setAuth(false);setVerification(kind);}}/>}
  {verification&&user?.verified&&<VerificationDialog user={user} onClose={finishAuth} onSubmitted={finishAuth}/>}
  {emailAction&&<EmailAction token={emailAction.token} reset={emailAction.reset} onClose={()=>{setEmailAction(null);history.replaceState({},'',admin?'/admin':'/');}}/>}
  {notification&&<div className="toast" role={notification.kind==='error'?'alert':'status'}>{notification.kind==='error'?<AlertCircle size={16} aria-hidden="true"/>:<Check size={16} aria-hidden="true"/>}{notification.message}</div>}
 </>;
 return <AppContext.Provider value={{appFrame,appViewport,user,locale,t,setLocale,toast,openAuth:()=>setAuth(true),requireAuth,openProfile:(id)=>{setNotification(null);startNavigation(()=>setProfileId(id));},refreshUser,conversationAdded}}>{admin?<>
  <Suspense fallback={<Loading/>}><Admin key={account}/></Suspense>{overlays}
 </>:<div ref={appFrame} className="app-frame"><div className="app-shell starlight" inert={!!profileId||authOverlay}><main ref={appViewport} className={`mobile-app ${tab==='earth'?'earth-mode':'paper-mode'}`}>
  <Suspense fallback={<div className="tab-panel"><Loading/></div>}>
   <div className="tab-panel earth-panel" aria-hidden={tab!=='earth'||undefined} inert={tab!=='earth'}><Explore active={tab==='earth'} appViewport={appViewport} onEntranceFinished={animateNav} cityDestination={cityDestination} onCityDestinationHandled={clearCityDestination} onReturnToSavedCities={()=>activateTab('profile')}/></div>
   {(visited.community||tab==='community')&&<div className="tab-panel" style={{display:tab==='community'?'block':'none'}}><Stories key={account} active={tab==='community'}/></div>}
   {(visited.chat||tab==='chat')&&<div className="tab-panel" style={{display:tab==='chat'?'block':'none'}}><Chat key={account} active={tab==='chat'} covered={!!profileId||authOverlay}
    pendingContacts={pendingContacts} pendingPeerId={pendingPeerId} onPendingPeerChange={setPendingPeerId}
    activityCounts={activityCounts} onActivityRead={activity.reload} onListSeen={()=>setNewConversation(false)}/></div>}
   {(visited.profile||tab==='profile')&&<div className="tab-panel" style={{display:tab==='profile'?'block':'none'}}><Profile key={account} active={tab==='profile'} onOpenCity={destination=>{setNotification(null);activateTab('earth',destination);}}/></div>}
  </Suspense>
  <Loading active={navigating} className="navigation-loading"/>
  <nav className="bottom-nav" aria-label={t('主导航','Main navigation')}>
    <button aria-label={t('地球','Explore')} aria-current={tab==='earth'?'page':undefined} data-tab="earth" className={tab==='earth'?'active':''} onClick={()=>{setNotification(null);activateTab('earth');}}>
      <span className="nav-planet" aria-hidden="true"><NavEarth animated={navAnimated} active={tab==='earth'}/></span>
    </button>
    <button aria-label={t('社区','Community')} aria-current={tab==='community'?'page':undefined} data-tab="community" className={tab==='community'?'active':''} onClick={()=>{setNotification(null);activateTab('community');}}>
      <span className="nav-planet"><NavPlanet kind="community" animated={navAnimated&&tab==='community'}/></span>
    </button>
    <button aria-label={t('聊天','Chats')} aria-current={tab==='chat'?'page':undefined} data-tab="chat" className={tab==='chat'?'active':''} onClick={()=>{setNotification(null);activateTab('chat');setNewConversation(false);}}>
      <span className="nav-planet"><NavPlanet kind="chat" animated={navAnimated&&tab==='chat'}/>{(newConversation||hasUnreadActivity)&&<i/>}</span>
    </button>
    <button aria-label={t('我的','Profile')} aria-current={tab==='profile'?'page':undefined} data-tab="profile" className={tab==='profile'?'active':''} onClick={()=>{setNotification(null);activateTab('profile');}}>
      <span className="nav-planet"><NavPlanet kind="profile" animated={navAnimated&&tab==='profile'}/></span>
    </button>
  </nav>
 </main></div>{overlays}</div>}</AppContext.Provider>;
}
function EmailAction({token,reset,onClose}:{token:string;reset:boolean;onClose:()=>void}){const {t}=useApp();const [busy,setBusy]=useState(!reset);const [error,setError]=useState('');const [done,setDone]=useState(false);const [password,setPassword]=useState('');useEffect(()=>{if(!reset){send('/auth/verify',{token}).then(()=>{setDone(true);if(getSession())return api<User>('/me').then(user=>setSession({...getSession()!,user}));}).catch(e=>setError(errorMessage(e))).finally(()=>setBusy(false));}},[token,reset]);return <Modal keyboardForm={reset&&!done} title={reset?t('重置密码','Reset password'):t('邮箱验证','Verify email')} onClose={onClose}>{busy?<Loading/>:done?<div className="auth-form"><span className="auth-symbol"><Check size={28}/></span><h2>{reset?t('密码已更新','Password updated'):t('验证完成','Email verified')}</h2><Button onClick={onClose}>{t('继续','Continue')}</Button></div>:<><ErrorBox message={error}/>{reset&&<form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await send('/auth/reset',{token,password});setDone(true);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('新密码','New password')}<input type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)}/></label><Button type="submit">{t('更新密码','Update password')}</Button></form>}</>}</Modal>;}
