import {SlidePresence} from './SlidePresence';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import type { Locale, User } from '@yotrip/contracts';
import { api, connectRealtime, getSession, send, setSession } from './api';
import { AppContext, useApp, type ToastKind } from './context';
import { readLocale, translator } from './i18n';
import { Auth } from './Auth';
import { Explore } from './Explore';
import { NavEarth } from './NavEarth';
import { NavPlanet } from './NavPlanet';
import { Button, ErrorBox, Loading, Modal } from './ui';
import { errorMessage } from './hooks';
import { readConversationListState, saveConversationListState } from './conversation-list-state';

const Chat=lazy(()=>import('./Chat').then(module=>({default:module.Chat})));
const Stories=lazy(()=>import('./Stories').then(module=>({default:module.Stories})));
const Profile=lazy(()=>import('./features/profile/Profile').then(module=>({default:module.Profile})));
const PublicProfile=lazy(()=>import('./features/profile/Profile').then(module=>({default:module.PublicProfile})));
const Admin=lazy(()=>import('./Admin').then(module=>({default:module.Admin})));

export function App(){
 const appViewport=useRef<HTMLElement>(null);
 const [navAnimated,setNavAnimated]=useState(false);
 const animateNav=useCallback(()=>setNavAnimated(true),[]);
 const [locale,setLanguage]=useState<Locale>(readLocale);const [user,setUser]=useState<User|null>(()=>getSession()?.user||null);const [tab,setTab]=useState<'earth'|'community'|'chat'|'profile'>(()=>{if(new URLSearchParams(location.search).get('story'))return 'community';const restored=sessionStorage.getItem('ourworld.frontend.tab');return restored==='community'||restored==='chat'||restored==='profile'?restored:'earth';});const [auth,setAuth]=useState(false);const [profileId,setProfileId]=useState<string|null>(null);const [notification,setNotification]=useState<{message:string;kind:ToastKind}|null>(null);const [newConversation,setNewConversation]=useState(false);const [emailAction,setEmailAction]=useState(()=>{const params=new URLSearchParams(location.search);const verify=params.get('verify');const reset=params.get('reset');const token=params.get('token');if(verify)return {token:verify,reset:false};if(reset)return {token:reset,reset:true};return token&&/verify|reset/.test(location.pathname)?{token,reset:location.pathname.includes('reset')}:null;});const pendingAction=useRef<(()=>void)|undefined>(undefined);const toastTimer=useRef<number|undefined>(undefined);const t=translator(locale);
 const [visited,setVisited]=useState(()=>({chat:tab==='chat',profile:tab==='profile'}));
 const activateTab=(next:typeof tab)=>{
  if((next==='chat'||next==='profile')&&!visited[next])setVisited({...visited,[next]:true});
  setTab(next);
 };
 useEffect(()=>{sessionStorage.removeItem('ourworld.frontend.tab');},[]);
 const setLocale=(next:Locale)=>{setLanguage(next);localStorage.setItem('ourworld.locale',next);setNotification(null);};
 useEffect(()=>{
  document.documentElement.lang=locale==='zh'?'zh-CN':'en';
  document.title=locale==='zh'?'YoTrip · 与世界相遇':'YoTrip · Meet the world';
  document.querySelector('meta[name="description"]')?.setAttribute('content',locale==='zh'?'YoTrip，探索世界，遇见当地人。':'YoTrip — find a place, meet its people.');
 },[locale]);
 const toast=(message:string,kind:ToastKind='success')=>{setNotification({message,kind});clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setNotification(null),3800);};
 useEffect(()=>{const update=()=>{const next=getSession()?.user||null;setUser(next);if(!next){pendingAction.current=undefined;setAuth(false);setProfileId(null);setNewConversation(false);}if(next?.verified&&pendingAction.current){const action=pendingAction.current;pendingAction.current=undefined;setAuth(false);setTimeout(action,0);}};window.addEventListener('yotrip:session',update);return()=>window.removeEventListener('yotrip:session',update);},[]);
 useEffect(()=>{if(!user)return;return connectRealtime();},[user?.id,getSession()?.accessToken]);
 useEffect(()=>{const notify=(e:Event)=>{const kind=(e as CustomEvent).detail?.event;if(tab!=='chat'&&['conversation.created','message.created','group.created','group.message.created'].includes(kind))setNewConversation(true);};window.addEventListener('yotrip:realtime',notify);return()=>window.removeEventListener('yotrip:realtime',notify);},[tab]);
 const refreshUser=async()=>{const before=getSession();if(!before)return;const next=await api<User>('/me');const current=getSession();if(current?.clientId===before.clientId)setSession({...current,user:next});};
 useEffect(()=>{if(getSession())void refreshUser().catch(()=>{});},[]);
 const requireAuth=(action?:()=>void)=>{const current=getSession()?.user;if(current?.verified)return true;pendingAction.current=action;setAuth(true);return false;};
 useEffect(()=>{
  const viewport=window.visualViewport,root=document.documentElement,style=root.style;
  let restingHeight=viewport?.height??window.innerHeight;
  let layoutWidth=window.innerWidth;
  let focusFrame=0;
  const profileEditors='.profile-page .modal,.profile-card-sheet,.service-cities-page,.life-puzzle-story';
  const isProfileField=(element:Element)=>element.matches(
   'textarea,input:not([type="file"],[type="range"],[type="checkbox"],[type="radio"],[type="hidden"])')&&
   !!element.closest(profileEditors);
  const keepProfileFieldVisible=()=>{
   const field=document.activeElement;
   if(!field||!isProfileField(field)||!root.hasAttribute('data-soft-keyboard'))return;
   const scroller=field.closest('.modal-body,.profile-about-editor-body')??
    field.closest('.life-puzzle-story')?.closest('.tab-panel');
   if(!scroller)return;
   const box=field.getBoundingClientRect(),area=scroller.getBoundingClientRect();
   const viewportTop=viewport?.offsetTop??0;
   const top=Math.max(area.top,viewportTop)+8;
   const bottom=Math.min(area.bottom,viewportTop+(viewport?.height??window.innerHeight))-8;
   if(box.top>=top&&box.bottom>bottom)scroller.scrollTop+=Math.min(box.top-top,box.bottom-bottom);
   else if(box.top<top&&box.bottom<=bottom)scroller.scrollTop-=top-box.top;
  };
  const update=()=>{
   if(viewport&&viewport.scale!==1)return;
   const height=viewport?.height??window.innerHeight;
   const editing=document.activeElement?.matches('input,textarea,[contenteditable="true"]');
   if(layoutWidth!==window.innerWidth||(!editing&&!root.hasAttribute('data-soft-keyboard'))){
    restingHeight=height;
    layoutWidth=window.innerWidth;
   }
   const reduced=Math.max(restingHeight,window.innerHeight)-height>90;
   root.toggleAttribute('data-soft-keyboard',navigator.maxTouchPoints>0&&reduced&&!!(editing||root.hasAttribute('data-soft-keyboard')));
   style.setProperty('--app-height',`${height}px`);
   // iOS can pan the visual viewport again after the keyboard has resized it.
   style.setProperty('--app-viewport-top',`${viewport?.offsetTop??0}px`);
   keepProfileFieldVisible();
  };
  const followViewport=()=>{
   if(!viewport||!navigator.maxTouchPoints)return;
   cancelAnimationFrame(focusFrame);
   const until=performance.now()+900;
   const follow=(now:number)=>{
    // WebKit can pan the focused field before it dispatches a viewport event.
    if(style.getPropertyValue('--app-height')!==`${viewport.height}px`||
       style.getPropertyValue('--app-viewport-top')!==`${viewport.offsetTop}px`)update();
    if(now<until)focusFrame=requestAnimationFrame(follow);
   };
   focusFrame=requestAnimationFrame(follow);
  };
  const onViewportChange=()=>{
   update();
   // A native keyboard dismissal can leave the field focused while the viewport settles.
   if(document.activeElement?.closest('.group-picker,'+profileEditors))followViewport();
  };
  const onInputFocus=(event:FocusEvent)=>{
   if(!(event.target instanceof HTMLElement))return;
   if(isProfileField(event.target)){
    keepProfileFieldVisible();
    followViewport();
   }else if(event.target.matches('.message-composer textarea,.conversation-search input,.group-picker-identity input,.group-picker-search input'))followViewport();
  };
  update();
  viewport?.addEventListener('resize',onViewportChange);
  viewport?.addEventListener('scroll',onViewportChange);
  window.addEventListener('resize',onViewportChange);
  document.addEventListener('focusin',onInputFocus);
  document.addEventListener('focusout',onInputFocus);
  return()=>{
   root.removeAttribute('data-soft-keyboard');
   viewport?.removeEventListener('resize',onViewportChange);
   viewport?.removeEventListener('scroll',onViewportChange);
   window.removeEventListener('resize',onViewportChange);
   document.removeEventListener('focusin',onInputFocus);
   document.removeEventListener('focusout',onInputFocus);
   cancelAnimationFrame(focusFrame);
  };
 },[]);
 const admin=location.pathname.startsWith('/admin');
 const conversationAdded=(conversationId:string,peerId?:string)=>{
  if(user&&readConversationListState(user.id,conversationId)!=='unread')saveConversationListState(user.id,conversationId);
  setNewConversation(true);
  window.dispatchEvent(new CustomEvent('yotrip:realtime',{detail:{event:'conversation.created',data:{conversationId,peerId,local:true}}}));
 };
 return <AppContext.Provider value={{appViewport,user,locale,t,setLocale,toast,openAuth:()=>setAuth(true),requireAuth,openProfile:(id)=>{setNotification(null);setProfileId(id);},refreshUser,conversationAdded}}>{admin?<Suspense fallback={<Loading/>}><Admin key={getSession()?.clientId||'guest'}/></Suspense>:<div className="app-shell starlight" inert={!!(profileId||auth||emailAction)}><main ref={appViewport} className={`mobile-app ${tab==='earth'?'earth-mode':'paper-mode'}`}>
  <div className="tab-panel earth-panel" style={{display:tab==='earth'?'block':'none'}}><Explore active={tab==='earth'} appViewport={appViewport} onEntranceFinished={animateNav}/></div>
  {tab==='community'&&<div className="tab-panel"><Suspense fallback={<Loading/>}><Stories/></Suspense></div>}
  {visited.chat&&<div className="tab-panel" style={{display:tab==='chat'?'block':'none'}}><Suspense fallback={<Loading/>}><Chat key={getSession()?.clientId||'guest'} active={tab==='chat'} onListSeen={()=>setNewConversation(false)}/></Suspense></div>}
  {visited.profile&&<div className="tab-panel" style={{display:tab==='profile'?'block':'none'}}><Suspense fallback={<Loading/>}><Profile key={getSession()?.clientId||'guest'} active={tab==='profile'}/></Suspense></div>}
  <nav className="bottom-nav" aria-label={t('主导航','Main navigation')}>
    <button aria-label={t('地球','Explore')} aria-current={tab==='earth'?'page':undefined} data-tab="earth" className={tab==='earth'?'active':''} onClick={()=>{setNotification(null);activateTab('earth');}}>
      <span className="nav-planet" aria-hidden="true"><NavEarth animated={navAnimated} active={tab==='earth'}/></span>
    </button>
    <button aria-label={t('社区','Community')} aria-current={tab==='community'?'page':undefined} data-tab="community" className={tab==='community'?'active':''} onClick={()=>{setNotification(null);activateTab('community');}}>
      <span className="nav-planet"><NavPlanet kind="community" animated={navAnimated&&tab==='community'}/></span>
    </button>
    <button aria-label={t('聊天','Chats')} aria-current={tab==='chat'?'page':undefined} data-tab="chat" className={tab==='chat'?'active':''} onClick={()=>{setNotification(null);activateTab('chat');setNewConversation(false);}}>
      <span className="nav-planet"><NavPlanet kind="chat" animated={navAnimated&&tab==='chat'}/>{newConversation&&<i/>}</span>
    </button>
    <button aria-label={t('我的','Profile')} aria-current={tab==='profile'?'page':undefined} data-tab="profile" className={tab==='profile'?'active':''} onClick={()=>{setNotification(null);activateTab('profile');}}>
      <span className="nav-planet"><NavPlanet kind="profile" animated={navAnimated&&tab==='profile'}/></span>
    </button>
  </nav>
 </main></div>}{auth&&<Modal title={t('欢迎来到 YoTrip','Welcome to YoTrip')} onClose={()=>{setAuth(false);pendingAction.current=undefined;}}><Auth onClose={()=>setAuth(false)}/></Modal>}<Suspense fallback={<Loading/>}><SlidePresence>{profileId&&<PublicProfile userId={profileId} onClose={()=>setProfileId(null)}/>}</SlidePresence></Suspense> {emailAction&&<EmailAction token={emailAction.token} reset={emailAction.reset} onClose={()=>{setEmailAction(null);history.replaceState({},'',location.pathname.startsWith('/admin')?'/admin':'/');}}/>}{notification&&<div className="toast" role={notification.kind==='error'?'alert':'status'}>{notification.kind==='error'?<AlertCircle size={16} aria-hidden="true"/>:<Check size={16} aria-hidden="true"/>}{notification.message}</div>}</AppContext.Provider>;
}
function EmailAction({token,reset,onClose}:{token:string;reset:boolean;onClose:()=>void}){const {t}=useApp();const [busy,setBusy]=useState(!reset);const [error,setError]=useState('');const [done,setDone]=useState(false);const [password,setPassword]=useState('');useEffect(()=>{if(!reset){send('/auth/verify',{token}).then(()=>{setDone(true);if(getSession())return api<User>('/me').then(user=>setSession({...getSession()!,user}));}).catch(e=>setError(errorMessage(e))).finally(()=>setBusy(false));}},[token,reset]);return <Modal title={reset?t('重置密码','Reset password'):t('邮箱验证','Verify email')} onClose={onClose}>{busy?<Loading/>:done?<div className="auth-form"><span className="auth-symbol"><Check size={28}/></span><h2>{reset?t('密码已更新','Password updated'):t('验证完成','Email verified')}</h2><Button onClick={onClose}>{t('继续','Continue')}</Button></div>:<><ErrorBox message={error}/>{reset&&<form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await send('/auth/reset',{token,password});setDone(true);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('新密码','New password')}<input type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)}/></label><Button type="submit">{t('更新密码','Update password')}</Button></form>}</>}</Modal>;}
