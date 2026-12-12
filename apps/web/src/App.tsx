import {SlidePresence} from './SlidePresence';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import type { ActivityCounts, Locale, Place, User } from '@yotrip/contracts';
import { TRANSLATION_LOCALES } from '@yotrip/contracts/translation-locale';
import { api, connectRealtime, getSession, setSession } from './api';
import { AppContext, type AppState, type ToastKind } from './context';
import { readLocale, readTranslationPreference, translationPreferenceKey, translator, type TranslationPreference } from './i18n';
import { Auth } from './features/account/Auth';
import { Explore, type CityDestination } from './features/explore/Explore';
import { NavEarth } from './NavEarth';
import { NavPlanet } from './NavPlanet';
import { Loading } from './ui';
import { useLoad, useRealtime } from './hooks';
import { useKeyboardViewport } from './useKeyboardViewport';
import { readConversationListState, saveConversationListState } from './features/chat/conversation-list-state';
import { claimGuestContacts, usePendingContacts } from './features/chat/pending-contacts';
import { GuideVerificationDialog } from './features/profile/GuideVerificationDialog';
import { AgencyVerificationDialog } from './features/profile/AgencyVerificationDialog';

const Chat=lazy(()=>import('./features/chat/Chat').then(module=>({default:module.Chat})));
const Stories=lazy(()=>import('./features/stories/Stories').then(module=>({default:module.Stories})));
const Profile=lazy(()=>import('./features/profile/Profile').then(module=>({default:module.Profile})));
const PublicProfile=lazy(()=>import('./features/profile/Profile').then(module=>({default:module.PublicProfile})));
const Admin=lazy(()=>import('./features/admin/Admin').then(module=>({default:module.Admin})));

export function App(){
 const appFrame=useRef<HTMLDivElement>(null);
 const appViewport=useRef<HTMLElement>(null);
 const [navAnimated,setNavAnimated]=useState(false);
 const animateNav=useCallback(()=>setNavAnimated(true),[]);
 const [locale,setLanguage]=useState<Locale>(readLocale);const [user,setUser]=useState<User|null>(()=>getSession()?.user||null);const [tab,setTab]=useState<'earth'|'community'|'chat'|'profile'>(()=>{if(new URLSearchParams(location.search).get('story'))return 'community';const restored=sessionStorage.getItem('ourworld.frontend.tab');return restored==='community'||restored==='chat'||restored==='profile'?restored:'earth';});const [auth,setAuth]=useState(false);const [profileId,setProfileId]=useState<string|null>(null);const [notification,setNotification]=useState<{message:string;kind:ToastKind}|null>(null);const [newConversation,setNewConversation]=useState(false);const pendingAction=useRef<(()=>void)|undefined>(undefined);const toastTimer=useRef<number|undefined>(undefined);const t=translator(locale);
 const [visited,setVisited]=useState(()=>({community:tab==='community',chat:tab==='chat',profile:tab==='profile'}));
 const [pendingPeerId,setPendingPeerId]=useState<string|null>(null);
 const [verification,setVerification]=useState<'guide'|'agency'|null>(null);
 const pendingContacts=usePendingContacts(user?.id);
 const [cityDestination,setCityDestination]=useState<CityDestination|null>(null);
 const [communityEntry,setCommunityEntry]=useState<{city:Place;visit:number}|null>(null);
 const clearCityDestination=useCallback(()=>setCityDestination(null),[]);
 const [navigating,startNavigation]=useTransition();
 const activateTab=(next:typeof tab,{destination=null,communityCity}:{
  destination?:CityDestination|null;communityCity?:Place;
 }={})=>startNavigation(()=>{
  setProfileId(null);
  setCityDestination(destination);
  if(communityCity){
   const url=new URL(location.href);
   if(url.searchParams.has('story')){
    url.searchParams.delete('story');
    history.replaceState(history.state,'',url);
   }
   setCommunityEntry(previous=>({city:communityCity,visit:(previous?.visit??0)+1}));
  }
  setTab(next);
 });
 useEffect(()=>{
  // A cancelled switch must not mount an unvisited tab behind the current one.
  if(tab!=='earth')setVisited(previous=>previous[tab]?previous:{...previous,[tab]:true});
 },[tab]);
 useEffect(()=>{sessionStorage.removeItem('ourworld.frontend.tab');},[]);
 const setLocale=(next:Locale)=>{setLanguage(next);localStorage.setItem('ourworld.locale',next);setNotification(null);};
 const [translationPreference,setTranslationPreference]=useState(readTranslationPreference);
 const {data:capabilities}=useLoad(()=>api<{translationLocales?:unknown}>('/health'),[user?.id]);
 const advertised=capabilities?.translationLocales;
 const translationLanguages=TRANSLATION_LOCALES.filter(target=>target==='zh'||target==='en'||(Array.isArray(advertised)&&advertised.includes(target)));
 const effectivePreference=translationPreference!=='interface'&&translationLanguages.includes(translationPreference)?translationPreference:'interface';
 const setTranslationLanguage=(next:TranslationPreference)=>{
  setTranslationPreference(next);
  localStorage.setItem(translationPreferenceKey,next);
 };
 const translation:AppState['translation']={locale:effectivePreference==='interface'?locale:effectivePreference,preference:effectivePreference,
  available:translationLanguages,setPreference:setTranslationLanguage};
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
 useEffect(()=>{if(!user?.verified)return;return connectRealtime();},[user?.verified,getSession()?.clientId]);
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
 useKeyboardViewport();
 const admin=location.pathname.startsWith('/admin');
 const conversationAdded=(conversationId:string,peerId?:string)=>{
  if(user&&readConversationListState(user.id,conversationId)!=='unread')saveConversationListState(user.id,conversationId);
  setNewConversation(true);
  window.dispatchEvent(new CustomEvent('yotrip:realtime',{detail:{event:'conversation.created',data:{conversationId,peerId,local:true}}}));
 };
 const account=getSession()?.clientId||'guest';
 const authOverlay=auth||!!verification;
 const VerificationDialog=verification==='guide'?GuideVerificationDialog:AgencyVerificationDialog;
 const overlays=<>
  <Suspense fallback={null}><SlidePresence>{profileId&&<PublicProfile userId={profileId} blocked={authOverlay} onClose={()=>setProfileId(null)}
   onOpenCity={destination=>{setNotification(null);activateTab('earth',{destination});}}/>}</SlidePresence></Suspense>
  {auth&&<Auth onClose={finishAuth} onSession={startSession} onRequestVerification={kind=>{setAuth(false);setVerification(kind);}}/>}
  {verification&&user?.verified&&<VerificationDialog user={user} onClose={finishAuth} onSubmitted={finishAuth}/>}
  {notification&&<div className="toast" role={notification.kind==='error'?'alert':'status'}>{notification.kind==='error'?<AlertCircle size={16} aria-hidden="true"/>:<Check size={16} aria-hidden="true"/>}{notification.message}</div>}
 </>;
 return <AppContext.Provider value={{appFrame,appViewport,user,locale,t,setLocale,translation,toast,openAuth:()=>setAuth(true),requireAuth,openProfile:(id)=>{setNotification(null);startNavigation(()=>setProfileId(id));},refreshUser,conversationAdded}}>{admin?<>
  <Suspense fallback={<Loading/>}><Admin key={account}/></Suspense>{overlays}
 </>:<div ref={appFrame} className="app-frame"><div className="app-shell starlight" inert={!!profileId||authOverlay}><main ref={appViewport} className={`mobile-app ${tab==='earth'?'earth-mode':'paper-mode'}`}>
  <Suspense fallback={<div className="tab-panel"><Loading/></div>}>
   <div className="tab-panel earth-panel" aria-hidden={tab!=='earth'||undefined} inert={tab!=='earth'}><Explore active={tab==='earth'} appViewport={appViewport} onEntranceFinished={animateNav} cityDestination={cityDestination} onCityDestinationHandled={clearCityDestination} onReturnToSavedCities={()=>activateTab('profile')}
    onOpenCityStories={communityCity=>{setNotification(null);activateTab('community',{communityCity});}}/></div>
   {(visited.community||tab==='community')&&<div key={communityEntry?.visit??0} className="tab-panel" style={{display:tab==='community'?'block':'none'}}>
    <Stories key={account} active={tab==='community'} initialCity={communityEntry?.city}/>
   </div>}
   {(visited.chat||tab==='chat')&&<div className="tab-panel" style={{display:tab==='chat'?'block':'none'}}><Chat key={account} active={tab==='chat'} covered={!!profileId||authOverlay}
    pendingContacts={pendingContacts} pendingPeerId={pendingPeerId} onPendingPeerChange={setPendingPeerId}
    activityCounts={activityCounts} onActivityRead={activity.reload} onListSeen={()=>setNewConversation(false)}/></div>}
   {(visited.profile||tab==='profile')&&<div className="tab-panel" style={{display:tab==='profile'?'block':'none'}}><Profile key={account} active={tab==='profile'} onOpenCity={destination=>{setNotification(null);activateTab('earth',{destination});}}/></div>}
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
