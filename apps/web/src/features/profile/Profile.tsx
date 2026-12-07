import {SignOutButton} from '../../SignOutButton';
import {ProfilePhotoWall,type PhotoWallEditTarget} from './ProfilePhotoWall';
import {ProfileAbout,type ProfileAboutEditor} from './ProfileAbout';
import {PuzzlePhotoViewer,usePuzzlePhotoPreview} from './PuzzlePhotoViewer';
import {useDialogFocus} from '../../useDialogFocus';
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, BookOpen, Bookmark, CalendarDays, Check, ChevronRight, Compass, ExternalLink, Flag, Globe2, GraduationCap, Image, ImagePlus, Languages, LayoutGrid, Mail, MapPin, MessageCircle, MoreHorizontal, Pencil, Plus, Settings, ShieldCheck, Star, Trash2, Trophy, UserRound, Wallet } from 'lucide-react';
import { type Conversation, type Page, type Place, type Post, type ProfileFootprints, type ProfileLayout, type ProfileStoryStats, type ServicePackage, type User } from '@yotrip/contracts';
import { api, getSession, send, upload } from '../../api';
import { countryName, unitLabels } from '../../i18n';
import { useApp } from '../../context';
import type { CityDestination } from '../../Explore';
import { errorMessage, useLoad, useRealtime } from '../../hooks';
import { Avatar, Button, Cover, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader } from '../../ui';
import { ProfileStoryReader, ReportDialog, Stories, StoryComposer } from '../../Stories';
import {ProfileCardsEditor} from './ProfileCardsEditor';
import {EducationDialog,ServiceCitiesPage,educationText} from './ProfileItems';
import {CityPicker,loadPlaceCatalogue} from '../../CityPicker';
import {BiographyEditor} from './ProfileAboutEditor';
import {canShowServiceDetails,profileGalleryPhotos} from './profile-content';
import {ProfileAvatarEditor} from './ProfileAvatarEditor';
import {ProfileHobbiesPage} from './ProfileHobbies';
import {ProfileHobbyCards} from './ProfileHobbyCards';
import {LatestProfileStory,ProfileJourneyStats} from './ProfileJournal';
import {GuideVerificationDialog} from './GuideVerificationDialog';
import {BasicProfileEditor,genderText,PriceUnitSelect,type BasicProfileField} from './ProfileFields';
import {cityLocalProfileBio,cityLocalProfileLanguage} from './city-local-profile';
import {ProfileLanguagesPage,profileLanguagesText} from './ProfileLanguages';
import {MediaCredits} from './MediaCredits';
import {ProfileServicePackages,servicePackagePrice} from './ProfileServicePackages';

export interface ProfileResource {user:User;layout:ProfileLayout|null;photoPreviews?:Record<string,string>;posts:Post[];packages?:ServicePackage[];storyStats?:ProfileStoryStats;footprints?:ProfileFootprints;places:Place[];hasDirectConversation?:boolean;hasVisibleDirectConversation?:boolean;savedStoriesAvailable?:boolean}
const formatPrice=(range:NonNullable<User['priceRange']>,zh:boolean)=>`${range.currency} ${range.min}–${range.max} / ${unitLabels[range.unit][zh?0:1]}`;

function ProfileSettings({onClose}:{onClose:()=>void}){
 const {t,locale,setLocale,user}=useApp();
 const languageLabel=useId();
 const [creditsView,setCreditsView]=useState<'index'|'earth'|'photos'|null>(null);
 const creditsEntry=useRef<HTMLButtonElement>(null);
 const sourceTrigger=useRef<HTMLAnchorElement>(null);
 const creditsTitle=t('素材与署名','Media credits');
 const creditsPages=[
  {id:'earth',icon:Globe2,title:t('地球影像来源','Earth imagery credits'),
   description:t('卫星影像、地图数据与许可','Satellite imagery, map data and licences'),url:`/globe/credits.html?lang=${locale}`},
  {id:'photos',icon:Image,title:t('摄影素材与来源','Photography credits'),
   description:t('照片作者、来源与许可','Photographers, image sources and licences'),url:`/api/v1/photo-credits?lang=${locale}`},
 ] as const;
 const credits=creditsPages.find(page=>page.id===creditsView);
 const openCredits=(event:MouseEvent<HTMLAnchorElement>,page:typeof creditsPages[number])=>{
  if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  sourceTrigger.current=event.currentTarget;
  setCreditsView(page.id);
 };
 const closeCreditsPage=()=>{
  setCreditsView('index');
  requestAnimationFrame(()=>sourceTrigger.current?.focus({preventScroll:true}));
 };
 const closeCreditsList=()=>{
  setCreditsView(null);
  requestAnimationFrame(()=>creditsEntry.current?.focus({preventScroll:true}));
 };
 return <>
  <Modal title={t('设置','Settings')} onClose={onClose} hidden={creditsView!==null} className="profile-settings-dialog">
   <div className="settings-list">
    <div className="settings-language">
     <span id={languageLabel}>{t('界面语言','Interface language')}</span>
     <div className="settings-language-options" role="group" aria-labelledby={languageLabel}>
      <button type="button" lang="zh-CN" aria-pressed={locale==='zh'} onClick={()=>setLocale('zh')}>
       简体中文{locale==='zh'&&<Check size={15} aria-hidden="true"/>}
      </button>
      <button type="button" lang="en" aria-pressed={locale==='en'} onClick={()=>setLocale('en')}>
       English{locale==='en'&&<Check size={15} aria-hidden="true"/>}
      </button>
     </div>
    </div>
    <button ref={creditsEntry} type="button" className="profile-settings-row" aria-haspopup="dialog" onClick={()=>setCreditsView('index')}>
     <span className="profile-settings-row-icon"><BookOpen size={19} aria-hidden="true"/></span>
     <span className="profile-settings-row-title">{creditsTitle}</span>
     <ChevronRight size={18} aria-hidden="true"/>
    </button>
    {user&&<div className="profile-settings-account">
     {user.email&&<div className="profile-settings-account-email"><Mail size={18} aria-hidden="true"/><span>{user.email}</span></div>}
     {user.role==='admin'&&<a className="button secondary" href="/admin">{t('打开管理后台','Open administration')}<ExternalLink size={16}/></a>}
     <SignOutButton/>
    </div>}
   </div>
  </Modal>
  {creditsView&&<Modal title={creditsTitle} onClose={closeCreditsList} back hidden={!!credits} className="profile-credits-index">
   <ul className="profile-credits-list">
    {creditsPages.map(page=><li key={page.id}>
     <a className="profile-settings-row" href={page.url} aria-label={page.title} aria-haspopup="dialog"
      onClick={event=>openCredits(event,page)}>
      <span className="profile-settings-row-icon"><page.icon size={19} aria-hidden="true"/></span>
      <span className="profile-settings-row-copy">
       <strong className="profile-settings-row-title">{page.title}</strong>
       <small>{page.description}</small>
      </span>
      <ChevronRight size={18} aria-hidden="true"/>
     </a>
    </li>)}
   </ul>
  </Modal>}
  {credits&&<Modal title={credits.title} heading={<span className="profile-credits-parent">{creditsTitle}</span>}
   onClose={closeCreditsPage} back wide className="profile-credits-dialog">
   <MediaCredits key={credits.url} kind={credits.id} url={credits.url}/>
  </Modal>}
 </>;
}

async function loadProfileWithStoryStats(userId:string){
 const profile=await api<ProfileResource>(`/users/${encodeURIComponent(userId)}`);
 if(profile.storyStats)return profile;
 // The earlier profile response includes the first 20 stories without totals.
 const cities=new Set(profile.posts.map(post=>post.cityId).filter(Boolean));
 let storyCount=profile.posts.length;
 let cursor=storyCount===20?profile.posts.at(-1)?.id:null;
 try{
  while(cursor){
   const query=new URLSearchParams({userId,cursor});
   const page=await api<Page<Post>>(`/posts?${query}`);
   storyCount+=page.items.length;
   for(const post of page.items)cities.add(post.cityId);
   cursor=page.nextCursor;
  }
 }catch{return profile;}
 return {...profile,storyStats:{storyCount,cityCount:cities.size}};
}

export function Profile({active,onOpenCity}:{active:boolean;onOpenCity:(destination:CityDestination)=>void}){
 const [myStories,setMyStories]=useState<'journal'|'saved'|'compose'|Post|null>(null);
 const [journalCity,setJournalCity]=useState<Place>();
 const [footprintTrigger,setFootprintTrigger]=useState<HTMLButtonElement|null>(null);
 const myStoriesTrigger=useRef<HTMLElement>(null);
 const journalButton=useRef<HTMLButtonElement>(null);
 const hobbiesTrigger=useRef<HTMLButtonElement>(null);
 const packagesTrigger=useRef<HTMLButtonElement>(null);
 const [cardEditor,setCardEditor]=useState<{trigger:HTMLButtonElement;target?:PhotoWallEditTarget}|null>(null);
 const openEditor=(trigger:HTMLButtonElement,target?:PhotoWallEditTarget)=>setCardEditor({trigger,target});
 const closeEditor=()=>{
  setCardEditor(null);
  requestAnimationFrame(()=>cardEditor?.trigger.focus({preventScroll:true}));
 };
 const openMyStories=(trigger:HTMLElement,view:'journal'|'saved'|'compose'|Post='journal',city?:Place)=>{
  myStoriesTrigger.current=trigger;
  setJournalCity(city);
  setMyStories(view);
 };
 const closeMyStories=()=>{
  setMyStories(null);
  resource.reload();
  requestAnimationFrame(()=>myStoriesTrigger.current?.focus({preventScroll:true}));
 };
 const {t,user,openAuth,requireAuth}=useApp();const [bioEditor,setBioEditor]=useState(false);const [settings,setSettings]=useState(false);const [cityPicker,setCityPicker]=useState(false);const [education,setEducation]=useState(false);const [languagePicker,setLanguagePicker]=useState(false);const [profileField,setProfileField]=useState<BasicProfileField|null>(null);const [guide,setGuide]=useState(false);const [verification,setVerification]=useState(false);const [packages,setPackages]=useState(false);const [interests,setInterests]=useState(false);const [saved,setSaved]=useState(false);
 const closeFootprintCities=()=>{
  setFootprintTrigger(null);
  requestAnimationFrame(()=>footprintTrigger?.focus({preventScroll:true}));
 };
 const openInterests=(trigger:HTMLButtonElement)=>{
  hobbiesTrigger.current=trigger;
  setInterests(true);
 };
 const closeInterests=()=>{
  setInterests(false);
  requestAnimationFrame(()=>hobbiesTrigger.current?.focus({preventScroll:true}));
 };
 const openPackages=(trigger:HTMLButtonElement)=>{
  packagesTrigger.current=trigger;
  setPackages(true);
 };
 const closePackages=()=>{
  setPackages(false);
  requestAnimationFrame(()=>packagesTrigger.current?.focus({preventScroll:true}));
 };
 const openComposer=(button:HTMLButtonElement)=>{
  const open=()=>openMyStories(button,'compose');
  if(requireAuth(open))open();
 };
 const resource=useLoad(()=>user?loadProfileWithStoryStats(user.id):Promise.resolve(null),[user?.id]);
 const {puzzle,openPuzzle,closePuzzle}=usePuzzlePhotoPreview(user?.id);
 const canOfferServices=canShowServiceDetails(resource.data?.user??user);
 const wasActive=useRef(active);
 useEffect(()=>{
  if(active&&!wasActive.current)resource.reload();
  if(!active&&puzzle)closePuzzle();
  wasActive.current=active;
 },[active,resource.reload,puzzle,closePuzzle]);
 const settingsDialog=settings&&<ProfileSettings onClose={()=>setSettings(false)}/>;
 if(!user)return <section className="profile-page paper-page"><PageHeader title={t('我的','Profile')} eyebrow={t('属于你的世界','A LITTLE WORLD, ALL YOURS')} actions={<IconButton label={t('设置','Settings')} onClick={()=>setSettings(true)}><Settings size={21}/></IconButton>}/><div className="profile-welcome"><div className="profile-welcome-shape"><span>{t('你','you.')}</span></div><h2>{t('你的世界，','A little world,')}<br/><em>{t('由你来搭建。','made by you.')}</em></h2><p>{t('照片、故事、喜欢的事。把它们拼成独一无二的主页。','Your photographs. Your stories. The things you love. Arrange them into a place that feels like you.')}</p><Button onClick={openAuth}>{t('开始我的主页','Start my profile')}<ArrowRight size={17}/></Button><DemoProfileLinks/></div>{settingsDialog}</section>;
 return <section className="profile-page paper-page owner-profile-page">
  <div inert={!!(myStories||puzzle||footprintTrigger)}>
   <ErrorBox message={resource.error} retry={resource.reload}/>{resource.loading&&!resource.data?<Loading/>:resource.data&&<><OwnerProfile resource={resource.data} onSettings={()=>setSettings(true)} openField={setProfileField} openGuide={()=>setGuide(true)} openVerification={()=>setVerification(true)} openCities={()=>setCityPicker(true)} openEducation={()=>setEducation(true)} openLanguages={()=>setLanguagePicker(true)} openInterests={openInterests} openPackages={openPackages} openEditor={openEditor} onEditBio={()=>setBioEditor(true)} onProfileSaved={resource.reload} onOpenStory={openMyStories} onBrowseStories={(trigger,city)=>openMyStories(trigger,'journal',city)} onWriteStory={openComposer} onOpenPuzzle={openPuzzle}
    onOpenCity={onOpenCity} openFootprintCities={setFootprintTrigger}/><div className="profile-management"><span className="eyebrow">{t('你在世界的一角','YOUR CORNER OF THE WORLD')}</span>
   <button ref={journalButton} type="button" aria-haspopup="dialog" onClick={event=>openMyStories(event.currentTarget)}><span><BookOpen size={19}/>{t('我发布的手记','My published stories')}</span><ArrowRight size={17}/></button>
   {resource.data.savedStoriesAvailable&&<button type="button" aria-haspopup="dialog" onClick={event=>openMyStories(event.currentTarget,'saved')}>
    <span><Star size={19} aria-hidden="true"/>{t('我收藏的手记','My saved stories')}</span><ArrowRight size={17} aria-hidden="true"/>
   </button>}
   {canOfferServices&&<button type="button" aria-haspopup="dialog" onClick={event=>openPackages(event.currentTarget)}><span><LayoutGrid size={19}/>{t('我的服务套餐','My experiences')}</span><ArrowRight size={17}/></button>}<button onClick={()=>setSaved(true)}><span><Bookmark size={19}/>{t('收藏的城市','Saved cities')}</span><ArrowRight size={17}/></button><SignOutButton row/></div></>}
  </div>
  {active&&puzzle&&<PuzzlePhotoViewer photos={puzzle.photos} initialIndex={puzzle.index} label={puzzle.label} photoLabels={puzzle.photoLabels} captions={puzzle.captions} onClose={closePuzzle}/>}
  {myStories==='compose'?<StoryComposer onClose={closeMyStories} onDone={()=>{
   myStoriesTrigger.current=journalButton.current;
   closeMyStories();
  }}/>:myStories&&<ProfileStories userId={user.id} city={journalCity} savedJournal={myStories==='saved'}
   initialStory={typeof myStories==='object'?myStories:undefined} onClose={closeMyStories}/>}
  {bioEditor&&resource.data&&<BiographyEditor initialUser={resource.data.user} onClose={()=>setBioEditor(false)} onDone={resource.reload}/>} {profileField&&(canOfferServices||profileField==='name'||profileField==='signature'||profileField==='gender'||profileField==='age')&&<BasicProfileEditor key={profileField} field={profileField} user={resource.data?.user??user}
   onClose={()=>setProfileField(null)} onSaved={()=>{setProfileField(null);resource.reload();}}/>}
  {guide&&<GuideVerificationDialog user={resource.data?.user??user}
   onClose={()=>setGuide(false)} onSubmitted={resource.reload}/>}
  {cardEditor&&<ProfileCardsEditor photoWallEditTarget={cardEditor.target} footprints={resource.data?.footprints} onClose={closeEditor} onPublished={resource.reload}/>}
  {cityPicker&&<ServiceCitiesPage initialUser={resource.data?.user} onClose={()=>setCityPicker(false)} onDone={()=>{setCityPicker(false);resource.reload();}}/>}{education&&<EducationDialog initialUser={resource.data?.user} onClose={()=>setEducation(false)} onDone={()=>{setEducation(false);resource.reload();}}/>}{languagePicker&&<ProfileLanguagesPage initialUser={resource.data?.user} onClose={()=>setLanguagePicker(false)} onDone={()=>{setLanguagePicker(false);resource.reload();}}/>}{verification&&<AgencyVerificationDialog user={resource.data?.user??user} onClose={()=>setVerification(false)} onSubmitted={resource.reload}/>}
  {canOfferServices&&packages&&<PackagesDialog onClose={closePackages} onChanged={resource.reload}/>}
  {footprintTrigger&&<CityPicker initialCityIds={resource.data?.footprints?.manualCityIds??[]}
   title={t('管理足迹城市','Manage footprint cities')}
   description={t('补录去过的城市。保存后会在个人主页公开展示。','Add cities you’ve visited. They’ll appear on your public profile when you save.')}
   onClose={closeFootprintCities} onConfirm={async cityIds=>{
    await send('/me/footprint-cities',{cityIds},'PUT');
    resource.reload();
    closeFootprintCities();
   }}/>}
  {interests&&<ProfileHobbiesPage initialUser={resource.data?.user} layout={resource.data?.layout} onClose={closeInterests}
   onDone={()=>{closeInterests();resource.reload();}}/>}
  {saved&&<SavedDialog active={active} onClose={()=>setSaved(false)} onOpenCity={destination=>{
   if(destination.view==='map')setSaved(false);
   onOpenCity(destination);
  }}/>}
  {settingsDialog}
 </section>;
}

function ProfileStories({userId,city,initialStory,savedJournal,onClose}:{userId:string;city?:Place;initialStory?:Post;savedJournal:boolean;onClose:()=>void}){
 const {t,locale}=useApp();
 const focus=useDialogFocus(onClose);
 return <section ref={focus} className="full-overlay profile-stories" role="dialog" aria-modal="true"
  aria-label={city?t(`${city.name[locale]}的手记`,`Stories in ${city.name[locale]}`):savedJournal?t('我收藏的手记','My saved stories'):t('我发布的手记','My published stories')}>
  <Stories userId={savedJournal?undefined:userId} profileCity={city} savedJournal={savedJournal} initialStory={initialStory} onClose={onClose}/>
 </section>;
}

type ProfileEditingActions=ProfileOwnerActions&{
 openGuide:()=>void;
 openVerification:()=>void;
 openInterests:(trigger:HTMLButtonElement)=>void;
 openPackages:(trigger:HTMLButtonElement)=>void;
 openFootprintCities:(trigger:HTMLButtonElement)=>void;
 openEditor:(trigger:HTMLButtonElement,target?:PhotoWallEditTarget)=>void;
 onEditBio:()=>void;
 onWriteStory:(button:HTMLButtonElement)=>void;
};

function OwnerProfile({resource,onSettings,onProfileSaved,onOpenStory,onBrowseStories,onOpenPuzzle,onOpenCity,...actions}:ProfileEditingActions&{
 resource:ProfileResource;
 onSettings:()=>void;
 onProfileSaved:()=>void;
 onOpenStory:(trigger:HTMLElement,post:Post)=>void;
 onBrowseStories:(trigger:HTMLButtonElement,city?:Place)=>void;
 onOpenCity:(destination:CityDestination)=>void;
 onOpenPuzzle:ReturnType<typeof usePuzzlePhotoPreview>['openPuzzle'];
}){
 const {t}=useApp();
 const [avatarEditor,setAvatarEditor]=useState(false);
 const [editing,setEditing]=useState(false);
 const [puzzleBusy,setPuzzleBusy]=useState(false);
 const aboutEditor=useRef<ProfileAboutEditor>(null);
 const toggleEditing=async()=>{
  if(!editing){setEditing(true);return;}
  if(await aboutEditor.current?.finish())setEditing(false);
 };
 return <div className="owner-overview" data-mode={editing?'edit':'preview'}>
  <div className="owner-toolbar">
   <IconButton type="button" className="owner-toolbar-edit" label={editing?t('完成编辑主页','Finish editing profile'):t('编辑主页','Edit profile')}
    disabled={editing&&puzzleBusy} onClick={()=>void toggleEditing()}>
    {editing?<Check size={21} aria-hidden="true"/>:<Pencil size={21} aria-hidden="true"/>}
   </IconButton>
   <IconButton label={t('设置','Settings')} onClick={onSettings}><Settings size={22}/></IconButton>
  </div>
  <ProfileRenderer resource={resource} onOpenStory={onOpenStory} onBrowseStories={onBrowseStories} onOpenPuzzle={onOpenPuzzle} onOpenCity={onOpenCity}
   owner={{aboutEditor,onProfileSaved,onPuzzleBusy:setPuzzleBusy}}
   editor={editing?{...actions,openAvatar:()=>setAvatarEditor(true)}:undefined}/>
  {avatarEditor&&<ProfileAvatarEditor avatar={resource.user.avatar} onClose={()=>setAvatarEditor(false)} onSaved={onProfileSaved}/>}
 </div>;
}

export function PublicProfile({userId,onClose,onOpenCity,blocked=false}:{userId:string;onClose:()=>void;onOpenCity:(destination:CityDestination)=>void;blocked?:boolean}){
 const {t,locale,requireAuth,toast,user,conversationAdded,openProfile}=useApp();
 const data=useLoad(async()=>{
  const viewerId=getSession()?.user.id;
  const resource=await loadProfileWithStoryStats(userId);
  return {viewerId,resource};
 },[userId,user?.id]);
 const resource=data.data?.resource.user.id===userId?data.data.resource:undefined;
 const {puzzle,openPuzzle,closePuzzle}=usePuzzlePhotoPreview(userId);
 const [selectedStory,setSelectedStory]=useState<Post|null>(null);
 const story=selectedStory?.userId===userId?selectedStory:null;
 const [journal,setJournal]=useState<{userId:string;city?:Place}|null>(null);
 const journalOpen=journal?.userId===userId;
 const journalCity=journalOpen?journal?.city:undefined;
 const journalTrigger=useRef<HTMLButtonElement>(null);
 const openJournal=(trigger:HTMLButtonElement,city?:Place)=>{
  journalTrigger.current=trigger;
  setJournal({userId,city});
 };
 const closeJournal=()=>{
  setJournal(null);
  requestAnimationFrame(()=>journalTrigger.current?.focus({preventScroll:true}));
 };
 const journalFocus=useDialogFocus(closeJournal,journalOpen&&!blocked);
 const storyTrigger=useRef<HTMLElement>(null);
 const openStory=(trigger:HTMLElement,post:Post)=>{
  storyTrigger.current=trigger;
  setSelectedStory(post);
 };
 const closeStory=()=>{
  setSelectedStory(null);
  requestAnimationFrame(()=>storyTrigger.current?.focus({preventScroll:true}));
 };
 const [chatVisibility,setChatVisibility]=useState<{viewerId:string;peerId:string;visible:boolean}>();
 const joined=!!user&&(chatVisibility?.viewerId===user.id&&chatVisibility.peerId===userId
  ?chatVisibility.visible
  :data.data?.viewerId===user.id&&(resource?.hasVisibleDirectConversation??resource?.hasDirectConversation)===true);
 const [busy,setBusy]=useState(false);const [report,setReport]=useState(false);const [more,setMore]=useState(false);
 const actions=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),actionId=useId();
 const closeActions=()=>{setMore(false);trigger.current?.focus({preventScroll:true});};
 const profileCovered=!!story||!!puzzle||journalOpen||blocked;
 const focus=useDialogFocus(more?closeActions:onClose,!profileCovered);
 useEffect(()=>{
  if(!more)return;
  const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!actions.current?.contains(event.target))setMore(false);};
  document.addEventListener('pointerdown',outside,true);
  return ()=>document.removeEventListener('pointerdown',outside,true);
 },[more]);
 useRealtime(event=>{
  if(!user||user.id===userId)return;
  const {participantIds,peerId,senderId,state}=event.data;
  const samePair=Array.isArray(participantIds)&&participantIds.includes(user.id)&&participantIds.includes(userId);
  if(event.event==='conversation.list-state'&&peerId===userId){
   setChatVisibility({viewerId:user.id,peerId:userId,visible:state!=='removed'});
  }else if(event.event==='conversation.created'&&(samePair||peerId===userId)||event.event==='message.created'&&senderId===userId){
   setChatVisibility({viewerId:user.id,peerId:userId,visible:true});
  }else if(event.event==='auth.ready'){
   setChatVisibility(undefined);
   data.reload();
  }
 });
 const connect=async()=>{
  if(joined||busy||!requireAuth(()=>void connect()))return;
  const viewerId=getSession()?.user.id;
  if(!viewerId)return;
  setBusy(true);
  try{
   const conversation=await send<Conversation>('/conversations/direct',{userId,cityId:resource?.user.cityIds[0],restoreRemoved:true});
   setChatVisibility({viewerId,peerId:userId,visible:true});
   conversationAdded(conversation.id,userId);
   toast(t('已加入聊天列表','Added to your conversations'));
  }catch(e){toast(errorMessage(e),'error');}
  finally{setBusy(false);}
 };
 return <><section ref={focus} className="public-profile-shell" role="dialog" aria-modal="true" aria-label={t('个人主页','Profile')} inert={profileCovered} aria-hidden={profileCovered||undefined}>
  <header className="public-profile-header">
   <IconButton label={t('返回','Back')} onClick={onClose}><ArrowLeft size={21}/></IconButton>
   <h1>{t('个人主页','Profile')}</h1>
   {userId!==user?.id&&<div className="profile-more" ref={actions} onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))setMore(false);}}>
    <button ref={trigger} type="button" className="icon-button" aria-label={t('更多','More')} aria-expanded={more} aria-controls={more?actionId:undefined} onClick={()=>setMore(open=>!open)}><MoreHorizontal size={21} aria-hidden="true"/></button>
    {more&&<div id={actionId} className="profile-more-card">
     <button type="button" className="profile-report-action" onClick={()=>{closeActions();setReport(true);}}>
      <span className="profile-report-icon"><Flag size={17} aria-hidden="true"/></span>
      {t('举报用户','Report person')}<ChevronRight size={15} aria-hidden="true"/>
     </button>
    </div>}
   </div>}
  </header>
  <div className="public-profile-scroll">
   {data.loading&&!resource?<Loading/>:<>
    <ErrorBox message={data.error} retry={data.reload}/>
    {resource&&<>
     <ProfileRenderer key={resource.user.id} resource={resource} onOpenStory={openStory} onBrowseStories={openJournal} onOpenPuzzle={openPuzzle} onOpenCity={onOpenCity}/>
     {userId!==user?.id&&<div className="public-profile-actions">
      {joined?<span className="public-profile-chat-status" role="status"><Check size={18} aria-hidden="true"/>{t('已加入会话','Added to chats')}</span>
       :<Button busy={busy} onClick={()=>void connect()}><MessageCircle size={18}/>{t('加入对话','Add to chats')}</Button>}
     </div>}
    </>}
   </>}
   {report&&<ReportDialog targetType="user" targetId={userId} onClose={()=>setReport(false)}/>}
  </div>
 </section>
 {puzzle&&<PuzzlePhotoViewer photos={puzzle.photos} initialIndex={puzzle.index} label={puzzle.label} photoLabels={puzzle.photoLabels} captions={puzzle.captions} blocked={blocked} onClose={closePuzzle}/>}
 {journalOpen&&resource&&<section ref={journalFocus} className="public-profile-shell profile-stories" role="dialog"
  aria-modal="true" aria-label={journalCity?t(`${journalCity.name[locale]}的手记`,`Stories in ${journalCity.name[locale]}`):t(`${resource.user.name}的手记`,`${resource.user.name}’s stories`)}
  inert={blocked} aria-hidden={blocked||undefined}>
  <Stories userId={userId} profileCity={journalCity} onClose={closeJournal} profileJournal={{name:resource.user.name,onOpenProfile:id=>{
   setJournal(null);
   openProfile(id);
  }}}/>
 </section>}
 {story&&<div inert={blocked} aria-hidden={blocked||undefined}><ProfileStoryReader key={story.id} initialStory={story}
  onClose={closeStory} onProfileChanged={data.reload} onOpenProfile={id=>{
   if(id===userId)closeStory();
   else{setSelectedStory(null);openProfile(id);}
  }}/></div>}
 </>;
}

function ProfileRenderer({resource,onOpenStory,onBrowseStories,onOpenPuzzle,onOpenCity,owner,editor}:{
 resource:ProfileResource;
 onOpenStory:(trigger:HTMLElement,post:Post)=>void;
 onBrowseStories:(trigger:HTMLButtonElement,city?:Place)=>void;
 onOpenCity:(destination:CityDestination)=>void;
 onOpenPuzzle:ReturnType<typeof usePuzzlePhotoPreview>['openPuzzle'];
 owner?:{aboutEditor:React.Ref<ProfileAboutEditor>;onProfileSaved:()=>void;onPuzzleBusy:(busy:boolean)=>void};
 editor?:ProfileEditingActions&{openAvatar:()=>void};
}){
 const {t}=useApp();
 const {user,layout,posts,places,storyStats,photoPreviews,footprints}=resource;
 const instanceId=useId();
 const sectionId=owner?'owner':instanceId;
 const textLanguage=cityLocalProfileLanguage(user);
 const bio=cityLocalProfileBio(user.bio,textLanguage);
 const demo=user.accountType==='demo'||/^(city-local-|demo-|load-)/.test(user.id);
 const approved=!demo&&canShowServiceDetails(user);
 const agency=approved&&user.accountType==='agency';
 const guide=approved&&!agency;
 const signature=user.signature?.trim();
 const latestStory=posts.find(post=>post.title?.trim()||post.body?.trim());
 const galleryPhotos=profileGalleryPhotos(layout);
 // Demo accounts can fill an empty footprint with their published travel photos.
 const photos=galleryPhotos.length||!demo||editor?galleryPhotos:
  [...new Set(posts.flatMap(post=>post.images))].filter(Boolean).slice(0,12);
 const footprintPreviews={...photoPreviews};
 const storyPhotoCities=new Map<string,string>();
 if(!galleryPhotos.length&&photos.length){
  for(const post of posts)post.images.forEach((image,index)=>{
   const thumbnail=(index===0&&post.imagePreviews?.cover)||post.imagePreviews?.details[index];
   if(!storyPhotoCities.has(image))storyPhotoCities.set(image,post.cityId);
   if(thumbnail)footprintPreviews[image]=thumbnail;
  });
 }
 const avatar=user.avatar||(demo&&!editor?galleryPhotos[0]:undefined);
 const guideLabel=t('专业向导','Professional guide');
 const badge=demo?<span className="owner-provider">{t('演示账号','Demo account')}</span>
  :agency?<span className="owner-provider"><Trophy size={14} aria-hidden="true"/>{t('认证旅行社','Certified agency')}</span>
  :guide?(editor?<button type="button" className="profile-guide-badge" aria-haspopup="dialog" onClick={editor.openGuide}>
   <BadgeCheck size={14} aria-hidden="true"/>{guideLabel}
  </button>:<span className="profile-guide-badge"><BadgeCheck size={14} aria-hidden="true"/>{guideLabel}</span>)
  :<span className="profile-traveller-badge">{t('旅行者','Traveller')}</span>;
 return <div className={`profile-render profile-content theme-${layout?.theme||'nocturne'}`}
  style={{'--profile-accent':layout?.accent||'var(--ow-accent)'} as React.CSSProperties}>
  <header className="owner-identity">
   <div className={owner?'owner-avatar':'owner-avatar profile-portrait'} aria-hidden={owner&&!editor||undefined}>
    {avatar?<Cover src={avatar} thumbnail={photoPreviews?.[avatar]} alt={owner?'':user.name} loading="eager" fetchPriority="high"/>:
     <span className="owner-avatar-empty" aria-hidden="true">{user.name.slice(0,1)}</span>}
    {editor&&<button type="button" className="owner-avatar-trigger" onClick={editor.openAvatar}
     aria-label={user.avatar?t('更换头像','Change profile photo'):t('上传头像','Upload profile photo')}>
     <span className="owner-avatar-edit" aria-hidden="true">{user.avatar?<Pencil size={12}/>:<ImagePlus size={14}/>}</span>
    </button>}
   </div>
   <div className="profile-identity-copy">
    {owner?<div className="owner-name"><h1>{editor?<button type="button" className="owner-field-trigger profile-edit-placeholder" aria-haspopup="dialog"
     aria-label={t('编辑昵称','Edit nickname')} onClick={()=>editor.openField('name')}>{user.name}</button>:user.name}</h1></div>:<h2>{user.name}</h2>}
    {editor?<button type="button" className="profile-signature owner-field-trigger profile-edit-placeholder"
     aria-label={t('编辑个性签名','Edit profile signature')} aria-haspopup="dialog" onClick={()=>editor.openField('signature')}>
     {signature||t('个性签名','Profile signature')}
    </button>:signature&&<p className="profile-signature">{signature}</p>}
    {!editor&&<div className="identity-badges">{badge}</div>}
   </div>
  </header>
  {editor&&<div className="profile-edit-actions">
   {badge}
   {!demo&&!guide&&<button type="button" className="owner-field-trigger profile-edit-placeholder" aria-haspopup="dialog"
    onClick={editor.openGuide}><BadgeCheck size={14} aria-hidden="true"/>{t('认证向导','Guide verification')}</button>}
   {!demo&&<button type="button" className={`owner-field-trigger${agency?'':' profile-edit-placeholder'}`} aria-haspopup="dialog" onClick={editor.openVerification}>
    <ShieldCheck size={14} aria-hidden="true"/>{t('旅行社资质认证','Agency verification')}
   </button>}
  </div>}
  <ProfileInfoChips resource={resource} owner={editor} compact/>
  <ProfileJourneyStats stats={storyStats} footprintCount={footprints?.cities.length}/>
  <ProfileAbout ref={owner?.aboutEditor} bio={editor?user.bio:bio} bioBackground={user.bioBackground} layout={layout}
   photoPreviews={photoPreviews} lazyPhotos={!owner} headingId={sectionId+'-about-title'}
   heading={owner?t('关于我','About me'):t('个人简介','About')} language={textLanguage}
   onEditBio={editor?.onEditBio} onPreview={editor?undefined:onOpenPuzzle}
   onBusyChange={owner?.onPuzzleBusy} onPublished={owner?.onProfileSaved}/>
  {approved&&<ProfileServicePackages packages={resource.packages??[]} places={places} userId={user.id}
   headingId={sectionId+'-packages-title'} onEdit={editor?.openPackages}/>}
  <ProfilePhotoWall layout={layout} photos={photos} photoPreviews={footprintPreviews} storyPhotoCities={storyPhotoCities} headingId={sectionId+'-photos-title'} footprints={footprints}
   heading={owner?t('我的足迹','My footprints'):t('旅行足迹','Footprints')} onEdit={editor?.openEditor}
   onManageCities={footprints?.manualCityIds&&editor?.openFootprintCities} onOpenCityStories={onBrowseStories}
   onLocateCity={place=>onOpenCity({place,view:'map'})} onPreview={(index,trigger,images,label,captions)=>
    onOpenPuzzle(index,trigger,images,label,images.map((_,i)=>t(`足迹照片 ${i+1}`,`Footprint photo ${i+1}`)),captions)}/>
  {(editor||user.tags.length>0)&&<section className="owner-section" aria-labelledby={sectionId+'-interests-title'}>
   <ProfileHobbyCards userId={user.id} tags={user.tags} layout={layout} headingId={sectionId+'-interests-title'}
    heading={owner?t('我的爱好','My hobbies'):t('兴趣爱好','Interests')} onEdit={editor?.openInterests} onPreview={onOpenPuzzle}/>
  </section>}
  <LatestProfileStory post={latestStory} places={places} headingId={sectionId+'-latest-story-title'} onOpen={onOpenStory}
   onBrowse={onBrowseStories} onWrite={editor?.onWriteStory} permalink/>
 </div>;
}

interface ProfileOwnerActions{
 openField:(field:BasicProfileField)=>void;
 openCities:()=>void;openEducation:()=>void;openLanguages:()=>void;
}

function ProfileInfoChips({resource,owner,compact=false}:{resource:ProfileResource;owner?:ProfileOwnerActions;compact?:boolean}){
 const {t,locale}=useApp();const {user,places}=resource;const zh=locale==='zh';
 const chips:{key:string;icon:ReactNode;label:string;value:string;edit?:()=>void;requiresApproval?:boolean}[]=[
  {key:'cities',icon:<MapPin size={13}/>,label:t('所在城市','Base cities'),value:places.filter(place=>user.cityIds.includes(place.id)).map(place=>place.name[locale]).join(' / '),edit:owner?.openCities},
  {key:'gender',icon:<UserRound size={13}/>,label:t('性别','Gender'),value:genderText(user.gender,locale),edit:owner&&(()=>owner.openField('gender'))},
  {key:'age',icon:<CalendarDays size={13}/>,label:t('年龄','Age'),value:user.age!=null?t(`${user.age} 岁`,`Age ${user.age}`):'',
   edit:owner&&user.age!==undefined?()=>owner.openField('age'):undefined},
  {key:'education',icon:<GraduationCap size={13}/>,label:t('学校与学历','School & education'),value:educationText(user,locale),edit:owner?.openEducation},
  {key:'languages',icon:<Languages size={13}/>,label:t('语言','Languages'),value:profileLanguagesText(user.languages||[],locale),edit:owner?.openLanguages},
  {key:'price',icon:<Wallet size={13}/>,label:t('服务价格','Service pricing'),value:user.priceRange?formatPrice(user.priceRange,zh):'',edit:owner&&(()=>owner.openField('price')),requiresApproval:true},
  {key:'quote',icon:<BookOpen size={13}/>,label:t('服务范围','Service scope'),value:user.quote?.trim()??'',edit:owner&&(()=>owner.openField('quote')),requiresApproval:true}];
 const showService=canShowServiceDetails(user);
 const visible=chips.filter(chip=>(showService||!chip.requiresApproval)&&(chip.edit||chip.value));
 if(!visible.length)return null;
 return <div className={`profile-chips${compact?' profile-chips-rail':''}`}>{visible.map(chip=>chip.edit?
  <button type="button" className={`profile-chip${chip.value?'':' is-empty'}`} key={chip.key} data-profile-chip={chip.key}
   aria-haspopup="dialog" onClick={chip.edit} aria-label={`${t('编辑','Edit')} ${chip.label}`}>
   {chip.icon}<span>{chip.value||chip.label}</span>{!chip.value&&<Plus size={15}/>}
  </button>:<span className="profile-chip" key={chip.key} data-profile-chip={chip.key}>{chip.icon}<span>{chip.value}</span></span>)}</div>;
}

function AgencyVerificationDialog({user,onClose,onSubmitted}:{user:User;onClose:()=>void;onSubmitted:()=>void}){
 const {t,refreshUser,toast}=useApp();
 const available=window.isSecureContext;
 const current=useLoad(()=>available?api<{kind:string;status:string;reason?:string}|null>('/verification'):Promise.resolve(null),[available]);
 const [name,setName]=useState('');
 const [description,setDescription]=useState('');
 const [files,setFiles]=useState<File[]>([]);
 const [busy,setBusy]=useState(false);
 const [submitted,setSubmitted]=useState(false);
 const [error,setError]=useState('');
 const uploads=useRef(new Map<File,string>());
 const submitting=useRef(false);
 const application=current.data?.kind==='agency'?current.data:null;
 const approved=user.accountType==='agency'&&user.providerStatus==='approved';
 const pending=submitted||application?.status==='pending';
 const submit=async()=>{
  if(!available||current.loading||current.error||approved||pending||!name.trim()||!description.trim()||!files.length||submitting.current)return;
  submitting.current=true;
  setBusy(true);
  setError('');
  try{
   const fileIds:string[]=[];
   for(const file of files){
    let id=uploads.current.get(file);
    if(!id){id=(await upload(file,'verification')).id;uploads.current.set(file,id);}
    fileIds.push(id);
   }
   await send('/verification',{kind:'agency',name:name.trim(),description:description.trim(),fileIds});
   setSubmitted(true);
   current.reload();
   onSubmitted();
   void refreshUser().catch(()=>{});
   toast(t('旅行社资质已提交人工审核','Agency credentials submitted for manual review'));
  }catch(cause){setError(errorMessage(cause));}
  finally{submitting.current=false;setBusy(false);}
 };
 return <Modal profileEditor title={t('旅行社资质认证','Agency verification')} onClose={()=>{if(!busy)onClose();}}>
  {!available?<p className="muted">{t('请通过 HTTPS 访问后再提交证件。','Open this site over HTTPS to submit documents.')}</p>:<>
   {approved&&<p className="notice">{t('旅行社资质已通过','Agency credentials approved')}</p>}
   {!approved&&pending&&<p className="notice">{t('资质材料正在人工审核','Your documents are under manual review')}</p>}
   {!approved&&!pending&&application?.status==='rejected'&&<p className="notice">{t('上一份申请未通过。','Your last application was declined.')} {application.reason}</p>}
   {!approved&&!pending&&<form className="form-stack" onSubmit={event=>{event.preventDefault();void submit();}}>
    <label>{t('旅行社注册名称','Registered agency name')}<input required maxLength={100} value={name} disabled={busy} onChange={event=>setName(event.target.value)}/></label>
    <label>{t('资质与经营范围说明','Qualification and business scope')}<textarea required rows={3} maxLength={10000} value={description} disabled={busy} onChange={event=>setDescription(event.target.value)}/></label>
    <label>{t('上传旅行社资质','Upload agency credentials')}
     <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple required disabled={busy} onChange={event=>setFiles(Array.from(event.target.files??[]))}/>
    </label>
    <p className="micro-note">{t('审核材料仅供你与有权限的审核人员查看。','Supporting documents are visible only to you and authorized reviewers.')}</p>
    <Button type="submit" busy={busy} disabled={current.loading||!!current.error||!name.trim()||!description.trim()||!files.length}>{t('提交人工审核','Submit for manual review')}</Button>
   </form>}
   <ErrorBox message={error||current.error} retry={current.error?current.reload:undefined}/>
  </>}
 </Modal>;
}

type PackageSaveStatus=Extract<ServicePackage['status'],'draft'|'published'>;

function PackagesDialog({onClose,onChanged}:{onClose:()=>void;onChanged:()=>void}){
 const {t,locale,user,toast}=useApp();
 const list=useLoad(()=>api<{items:ServicePackage[]}>(`/packages?userId=${user!.id}`),[user!.id]);
 const [editing,setEditing]=useState<Partial<ServicePackage>|null>(null);
 const [removing,setRemoving]=useState<ServicePackage|null>(null);
 const [deleteError,setDeleteError]=useState('');
 const [deleting,setDeleting]=useState(false);
 const actionTrigger=useRef<HTMLButtonElement>(null);
 const managerHeading=useRef<HTMLHeadingElement>(null);
 const title=t('我的服务套餐','My experiences');
 const items=list.data?.items.filter(item=>item.status!=='archived')??[];
 const openEditor=(trigger:HTMLButtonElement,value:Partial<ServicePackage>)=>{
  actionTrigger.current=trigger;
  setEditing(value);
 };
 const restoreActionFocus=()=>requestAnimationFrame(()=>actionTrigger.current?.focus({preventScroll:true}));
 const closeEditor=()=>{
  setEditing(null);
  restoreActionFocus();
 };
 const cancelDelete=()=>{
  if(deleting)return;
  setRemoving(null);
  restoreActionFocus();
 };
 const deletePackage=async()=>{
  if(!removing||deleting)return;
  setDeleting(true);
  setDeleteError('');
  try{
   await send(`/packages/${encodeURIComponent(removing.id)}`,undefined,'DELETE');
   list.setData(current=>current&&{items:current.items.filter(saved=>saved.id!==removing.id)});
   list.reload();
   onChanged();
   setRemoving(null);
   requestAnimationFrame(()=>managerHeading.current?.focus({preventScroll:true}));
   toast(t('服务套餐已删除','Experience deleted'));
  }catch(cause){setDeleteError(errorMessage(cause));}
  finally{setDeleting(false);}
 };
 return <>
  <Modal title={title} heading={<h2 ref={managerHeading} tabIndex={-1}>{title}</h2>}
   className="service-packages-dialog" onClose={onClose} inert={!!(editing||removing)}
   footer={<Button type="button" onClick={event=>openEditor(event.currentTarget,{
    title:'',description:'',cityIds:user!.cityIds,price:'',currency:'USD',unit:'day',image:'',
   })}><Plus size={18} aria-hidden="true"/>{t('发布服务','Create an experience')}</Button>}>
   <ErrorBox message={list.error} retry={list.reload}/>
   {list.loading&&!list.data&&<div className="package-management-loading"><Loading label={t('正在加载服务套餐','Loading experiences')} showLabel/></div>}
   {list.data&&!list.error&&!items.length&&<div className="package-management-empty">
    <span className="package-empty-icon" aria-hidden="true"><Compass size={24}/></span>
    <div>
     <h3>{t('还没有服务套餐','No experiences yet')}</h3>
     <p>{t('添加服务内容、价格和城市。具体安排可在聊天里确认。','Add what you offer, your price and cities. Confirm the details in chat.')}</p>
    </div>
   </div>}
   {!!items.length&&<ul className="package-list">{items.map(item=>{
    const published=item.status==='published';
    const cityCount=item.cityIds.length;
    return <li className="package-management-card" key={item.id}>
     <div className="package-management-summary">
      {item.image&&<Cover src={item.image} alt=""/>}
      <div className="package-management-copy">
       <div className="package-management-title">
        <h3>{item.title}</h3>
        <span className={`package-management-status${published?' is-published':''}`}>{published?t('已发布','Published'):t('草稿','Draft')}</span>
       </div>
       <p>{item.description}</p>
       <div className="package-management-meta">
        <strong>{servicePackagePrice(item,locale)}</strong>
        {cityCount>0&&<span><MapPin size={13} aria-hidden="true"/>{t(`${cityCount} 座城市`,cityCount===1?'1 city':`${cityCount} cities`)}</span>}
       </div>
      </div>
     </div>
     <div className="package-management-actions">
      <IconButton type="button" label={t('编辑','Edit')} onClick={event=>openEditor(event.currentTarget,item)}>
       <Pencil size={18} aria-hidden="true"/>
      </IconButton>
      <IconButton type="button" className="package-delete-button" label={t('删除','Delete')} aria-haspopup="dialog" onClick={event=>{
       actionTrigger.current=event.currentTarget;
       setDeleteError('');
       setRemoving(item);
      }}>
       <Trash2 size={18} aria-hidden="true"/>
      </IconButton>
     </div>
    </li>;
   })}</ul>}
  </Modal>
  {removing&&<Modal className="package-delete-dialog" title={t('删除服务套餐','Delete experience')} onClose={cancelDelete} headerAction={false}
   footer={<div className="package-delete-actions">
    <Button type="button" kind="secondary" disabled={deleting} onClick={cancelDelete}>{t('取消','Cancel')}</Button>
    <Button type="button" kind="danger" busy={deleting} onClick={()=>void deletePackage()}>{t('确认删除','Confirm deletion')}</Button>
   </div>}>
   <p>{removing.status==='published'
    ?t(`删除「${removing.title}」后，套餐会从你的列表和公开主页移除。`,`“${removing.title}” will be removed from your list and public profile.`)
    :t(`删除「${removing.title}」后，套餐会从你的列表移除。`,`“${removing.title}” will be removed from your list.`)}</p>
   <ErrorBox message={deleteError}/>
  </Modal>}
  {editing&&<PackageEditor value={editing} onClose={closeEditor} onDone={status=>{
   closeEditor();
   list.reload();
   onChanged();
   toast(status==='published'?t('服务已公开发布','Experience published'):t('草稿已保存','Draft saved'));
  }}/>}
 </>;
}
function PackageEditor({value,onClose,onDone}:{value:Partial<ServicePackage>;onClose:()=>void;onDone:(status:PackageSaveStatus)=>void}){
 const {t,locale}=useApp();
 const [form,setForm]=useState(value);
 const [pending,setPending]=useState<'cover'|PackageSaveStatus|null>(null);
 const [cityPicker,setCityPicker]=useState(false);
 const [error,setError]=useState('');
 const formElement=useRef<HTMLFormElement>(null);
 const fileInput=useRef<HTMLInputElement>(null);
 const places=useLoad(()=>loadPlaceCatalogue('city'),[]);
 const cities=form.cityIds??[];
 const cityNames=cities.map(id=>places.data?.find(city=>city.id===id)?.name[locale]).filter(Boolean).join(' / ');
 const citySummary=cityNames||(cities.length?t(`已选择 ${cities.length} 座城市`,`${cities.length} cities selected`):
  t('选择此套餐的服务城市','Choose cities for this experience'));
 const busy=pending!==null;
 const coverLabel=form.image?t('更换封面','Replace cover'):t('上传封面','Upload a cover');
 const field=<Key extends keyof ServicePackage,>(key:Key,next:ServicePackage[Key])=>setForm(current=>({...current,[key]:next}));
 const uploadCover=async(file:File)=>{
  if(busy)return;
  setPending('cover');
  setError('');
  try{field('image',(await upload(file)).url);}
  catch(cause){setError(errorMessage(cause));}
  finally{setPending(null);}
 };
 const save=async(status:PackageSaveStatus)=>{
  if(busy||!formElement.current?.reportValidity())return;
  if(!cities.length){setError(t('请至少选择一座服务城市','Choose at least one service city'));return;}
  setPending(status);
  setError('');
  try{
   await send(value.id?`/packages/${value.id}`:'/packages',{...form,status},value.id?'PATCH':'POST');
   onDone(status);
  }catch(cause){setError(errorMessage(cause));}
  finally{setPending(null);}
 };
 return <>
  <Modal profileEditor title={t('服务详情','Experience details')} onClose={onClose} className="package-editor"
   footer={<>
    <ErrorBox message={error||places.error} retry={places.error?places.reload:undefined}/>
    <div className="package-editor-actions">
     <Button kind="secondary" busy={pending==='draft'} disabled={busy} type="button" onClick={()=>void save('draft')}>{t('保存草稿','Save draft')}</Button>
     <Button busy={pending==='published'} disabled={busy} type="button" onClick={()=>void save('published')}>{t('公开发布','Publish publicly')}</Button>
    </div>
   </>}>
   <form ref={formElement} className="form-stack" onSubmit={event=>event.preventDefault()}>
    <label>{t('名称','Title')}<input value={form.title||''} onChange={event=>field('title',event.target.value)} required/></label>
    <label>{t('服务内容','What we will do')}<textarea aria-label={t('服务内容','What we will do')} rows={5}
     value={form.description||''} onChange={event=>field('description',event.target.value)} required/></label>
    <div className="form-columns">
     <label>{t('报价','Price')}<input value={form.price||''} onChange={event=>field('price',event.target.value)} required/></label>
     <label>{t('币种','Currency')}<select value={form.currency||'USD'} onChange={event=>field('currency',event.target.value)}>
      <option>USD</option><option>CNY</option><option>EUR</option><option>GBP</option><option>JPY</option>
     </select></label>
     <PriceUnitSelect value={form.unit||'day'} disabled={busy} onChange={next=>field('unit',next)}/>
    </div>
    <div className="profile-detail-items">
     <button type="button" disabled={busy} onClick={()=>setCityPicker(true)} aria-label={t('选择服务城市','Choose service cities')}>
      <span><MapPin size={18}/><span>{t('服务城市','Service cities')}<small>{citySummary}</small></span></span><ArrowRight size={17}/>
     </button>
    </div>
    <input ref={fileInput} type="file" accept="image/*" hidden disabled={busy} onChange={event=>{
     const file=event.currentTarget.files?.[0];
     event.currentTarget.value='';
     if(file)void uploadCover(file);
    }}/>
    <button type="button" className={form.image?'package-cover-edit':'file-button package-cover-upload'} disabled={busy}
     onClick={()=>fileInput.current?.click()}>
     {form.image&&<Cover src={form.image} alt=""/>}
     <span className="package-cover-action">
      {form.image?<Pencil size={15} aria-hidden="true"/>:<ImagePlus size={17} aria-hidden="true"/>}
      {pending==='cover'?t('正在上传…','Uploading…'):coverLabel}
     </span>
    </button>
   </form>
  </Modal>
  {cityPicker&&<CityPicker centered initialCityIds={cities} minSelection={1}
   description={t('选择此套餐提供服务的城市，至少一座','Choose at least one city for this experience')}
   confirmText={count=>t(`确定所选城市（${count}）`,`Use selected cities (${count})`)}
   onClose={()=>setCityPicker(false)} onConfirm={cityIds=>{field('cityIds',cityIds);setCityPicker(false);}}/>}
 </>;
}
function SavedDialog({active,onClose,onOpenCity}:{active:boolean;onClose:()=>void;onOpenCity:(destination:CityDestination)=>void}){
 const {t,locale}=useApp();
 const list=useLoad(()=>api<{items:Place[]}>('/favorites'),[]);
 const countries=useLoad(()=>loadPlaceCatalogue('country'),[]);
 const lastCity=useRef<HTMLButtonElement>(null);
 const {reload}=list;
 useEffect(()=>{
  window.addEventListener('yotrip:favorites',reload);
  return ()=>window.removeEventListener('yotrip:favorites',reload);
 },[reload]);
 useEffect(()=>{
  if(!active||!lastCity.current)return;
  const frame=requestAnimationFrame(()=>{
   if(lastCity.current?.isConnected)lastCity.current.focus({preventScroll:true});
  });
  return ()=>cancelAnimationFrame(frame);
 },[active]);
 const items=list.data?.items;
 return <Modal title={t('收藏的城市','Saved cities')} hidden={!active} onClose={onClose}>
  <ErrorBox message={list.error} retry={list.reload}/>
  {list.loading&&!items?<Loading label={t('正在加载收藏','Loading saved cities')} showLabel/>:!!items?.length&&<ul className="saved-city-list">
   {items.map(place=>{
    const name=place.name[locale];
    return <li key={place.id}>
     <button type="button" className="place-result" aria-label={t(`查看${name}详情`,`View details for ${name}`)}
      onClick={event=>{lastCity.current=event.currentTarget;onOpenCity({place,view:'details'});}}>
      <Cover src={place.image} alt=""/>
      <span><strong>{name}</strong><small>{countryName(place,countries.data,locale)}</small></span>
     </button>
     <IconButton type="button" className="saved-city-map" label={t(`在地图上查看${name}`,`View ${name} on map`)}
      onClick={()=>onOpenCity({place,view:'map'})}><MapPin size={20} aria-hidden="true"/></IconButton>
    </li>;
   })}
  </ul>}
  {!list.loading&&!list.error&&items?.length===0&&<Empty
   title={t('还没有收藏的城市','No saved cities yet')}
   description={t('在地球上打开想去的城市，点击收藏图标即可保存。','Open a city on the globe and tap the bookmark icon to save it here.')}/>
  }
 </Modal>;
}

function DemoProfileLinks(){
 const {t,locale,openProfile}=useApp();
 const samples=useLoad(async()=>{
  // Stable IDs from the city-local seed for Paris and Tokyo.
  const ids=['city-local-5898aa39e52faaa6a240dca8a91f336e-1','city-local-cd934bdcf89a16b472f18f6bdd65af79-1'];
  const values=await Promise.allSettled(ids.map(id=>api<ProfileResource>(`/users/${id}`)));
  return values.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
 },[]);
 if(!samples.loading&&!samples.data?.length)return null;
 return <section className="demo-profile-section"><div className="section-heading"><h3>{t('当地人示例主页','Demo local profiles')}</h3></div>{samples.loading?<Loading/>:<div className="demo-profile-grid">{samples.data?.map(sample=><button key={sample.user.id} onClick={()=>openProfile(sample.user.id)}><Avatar src={sample.user.avatar} name={sample.user.name}/><span><small>{sample.places[0]?.name[locale]}</small><strong>{sample.user.name}</strong></span><ArrowRight size={14}/></button>)}</div>}</section>;
}
