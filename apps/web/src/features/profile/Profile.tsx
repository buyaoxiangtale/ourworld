import {SignOutButton} from '../../SignOutButton';
import {SlidePresence} from '../../SlidePresence';
import {ProfilePhotoWall,type PhotoWallEditTarget} from './ProfilePhotoWall';
import {BioBackgroundImage,ProfileAbout,type ProfileAboutEditor} from './ProfileAbout';
import {useDialogFocus} from '../../useDialogFocus';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Award, BadgeCheck, BookOpen, Bookmark, Check, ChevronRight, ExternalLink, Flag, GraduationCap, ImagePlus, Languages, LayoutGrid, MapPin, MessageCircle, MoreHorizontal, Pencil, Plus, Settings, ShieldCheck, Sparkles, Star, Trophy, Upload, Wallet, X } from 'lucide-react';
import { CURRENCIES, PRICE_UNITS, type BlockType, type Conversation, type Currency, type Page, type Place, type Post, type PriceUnit, type ProfileBlock, type ProfileLayout, type ProfileStoryStats, type ServicePackage, type User } from '@yotrip/contracts';
import { api, getSession, send, setSession, upload } from '../../api';
import { countryName, unitLabels } from '../../i18n';
import { useApp } from '../../context';
import { errorMessage, useLoad, useRealtime } from '../../hooks';
import { Avatar, Button, Cover, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader } from '../../ui';
import { ReportDialog, Stories, StoryComposer } from '../../Stories';
import { selectProfileResources } from './profile-resources';
import {ProfileCardsEditor} from './ProfileCardsEditor';
import {EducationDialog,ServiceCitiesPage,educationText} from './ProfileItems';
import {CityPicker,loadPlaceCatalogue} from '../../CityPicker';
import {BiographyEditor} from './ProfileAboutEditor';
import {LifePuzzleBoard} from './LifePuzzleBoard';
import {readLifePuzzle} from './life-puzzle';
import {isLifePuzzleBlock,isPhotoCaption,isPhotoGallery,profileGalleryPhotos,missingProfileDetails,readPhotoWall} from './profile-content';
import {ProfilePhotoViewer} from './ProfilePhotoViewer';
import {ProfileAvatarEditor} from './ProfileAvatarEditor';
import {InterestsDialog} from './ProfileHobbies';
import {ProfileHobbyCards} from './ProfileHobbyCards';
import {LatestProfileStory,ProfileJourneyStats} from './ProfileJournal';
import {GuideVerificationDialog} from './GuideVerificationDialog';
import {useCityLocalProfileText} from './useCityLocalProfileText';
import {ServiceLanguagesPage,serviceLanguagesText} from './ProfileLanguages';

interface Review {id:string;rating:number;body:string;author?:User;createdAt:string}
export interface ProfileResource {user:User&{rating?:number};layout:ProfileLayout|null;packages:ServicePackage[];posts:Post[];storyStats?:ProfileStoryStats;reviews:Review[];places:Place[];hasDirectConversation?:boolean}
const blockLabels:Record<BlockType,[string,string]>={intro:['关于我','A little about me'],prompts:['旅行问答','Travel prompts'],gallery:['我的照片','My photos'],experiences:['旅行经历','My journeys'],skills:['喜欢与擅长','Things I love'],cities:['我的城市','My places'],packages:['一起体验','Experiences together'],posts:['旅行手记','Journal'],reviews:['同行者说','Words from fellow travellers'],social:['找到我','Elsewhere']};
const formatPrice=(range:NonNullable<User['priceRange']>,zh:boolean)=>`${range.currency} ${range.min}–${range.max} / ${unitLabels[range.unit][zh?0:1]}`;

/* R4 owner affordances: when present, the renderer adds the editing layer
   (completion banner, empty chips with +, photo add tile, prompts placeholder, tile add). */
export interface ProfileOwnerActions{openDetails:()=>void;openEditor:()=>void;openCities?:()=>void;openEducation?:()=>void;openLanguages?:()=>void;openInterests?:()=>void}
const OWNER_HINTED_BLOCKS:BlockType[]=['gallery','prompts','skills'];

function ProfileCredits(){
 const {t,locale}=useApp();
 return <details className="profile-credits">
  <summary>{t('素材与署名','Media credits')}</summary>
  <a href={`/globe/credits.html?lang=${locale}`} target="_blank" rel="noopener noreferrer">{t('地球影像来源','Earth imagery credits')}</a>
  <a href={`/api/v1/photo-credits?lang=${locale}`} target="_blank" rel="noopener noreferrer">{t('摄影素材与来源','Photography credits')}</a>
 </details>;
}

async function loadOwnerProfile(userId:string){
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

export function Profile({active}:{active:boolean}){
 const [myStories,setMyStories]=useState<'journal'|'compose'|Post|null>(null);
 const myStoriesTrigger=useRef<HTMLButtonElement>(null);
 const journalButton=useRef<HTMLButtonElement>(null);
 const openMyStories=(button:HTMLButtonElement,view:'journal'|'compose'|Post='journal')=>{
  myStoriesTrigger.current=button;
  setMyStories(view);
 };
 const closeMyStories=()=>{
  setMyStories(null);
  resource.reload();
  requestAnimationFrame(()=>myStoriesTrigger.current?.focus({preventScroll:true}));
 };
 const {t,user,openAuth,requireAuth,locale,setLocale}=useApp();const [bioEditor,setBioEditor]=useState(false);const [cardEditor,setCardEditor]=useState(false);const [photoWallEditTarget,setPhotoWallEditTarget]=useState<PhotoWallEditTarget>();const openEditor=(target?:PhotoWallEditTarget)=>{setPhotoWallEditTarget(target);setCardEditor(true);};const [settings,setSettings]=useState(false);const [cityPicker,setCityPicker]=useState(false);const [education,setEducation]=useState(false);const [languagePicker,setLanguagePicker]=useState(false);const [details,setDetails]=useState(false);const [verification,setVerification]=useState(false);const [packages,setPackages]=useState(false);const [interests,setInterests]=useState(false);const [saved,setSaved]=useState(false);
 const openComposer=(button:HTMLButtonElement)=>{
  const open=()=>openMyStories(button,'compose');
  if(requireAuth(open))open();
 };
 const resource=useLoad(()=>user?loadOwnerProfile(user.id):Promise.resolve(null),[user?.id]);
 const wasActive=useRef(active);
 useEffect(()=>{
  if(active&&!wasActive.current)resource.reload();
  wasActive.current=active;
 },[active,resource.reload]);
 const languageLabel=useId();
 const interfaceLanguage=<div className="settings-language">
  <span id={languageLabel}>{t('界面语言','Interface language')}</span>
  <div className="settings-language-options" role="group" aria-labelledby={languageLabel}>
   <button type="button" lang="zh-CN" aria-pressed={locale==='zh'} onClick={()=>setLocale('zh')}>
    简体中文{locale==='zh'&&<Check size={15} aria-hidden="true"/>}
   </button>
   <button type="button" lang="en" aria-pressed={locale==='en'} onClick={()=>setLocale('en')}>
    English{locale==='en'&&<Check size={15} aria-hidden="true"/>}
   </button>
  </div>
 </div>;
 if(!user)return <section className="profile-page paper-page"><PageHeader title={t('我的','Profile')} eyebrow={t('属于你的世界','A LITTLE WORLD, ALL YOURS')} actions={<IconButton label={t('设置','Settings')} onClick={()=>setSettings(true)}><Settings size={21}/></IconButton>}/><div className="profile-welcome"><div className="profile-welcome-shape"><span>{t('你','you.')}</span></div><h2>{t('你的世界，','A little world,')}<br/><em>{t('由你来搭建。','made by you.')}</em></h2><p>{t('照片、故事、喜欢的事。把它们拼成独一无二的主页。','Your photographs. Your stories. The things you love. Arrange them into a place that feels like you.')}</p><Button onClick={openAuth}>{t('开始我的主页','Start my profile')}<ArrowRight size={17}/></Button><DemoProfileLinks/></div><ProfileCredits/>{settings&&<Modal title={t('设置','Settings')} onClose={()=>setSettings(false)}><div className="settings-list">{interfaceLanguage}</div></Modal>}</section>;
 return <section className="profile-page paper-page owner-profile-page">
  <div inert={!!myStories}>
   <ErrorBox message={resource.error} retry={resource.reload}/>{resource.loading&&!resource.data?<Loading/>:resource.data&&<><OwnerProfile resource={resource.data} onSettings={()=>setSettings(true)} openDetails={()=>setDetails(true)} openCities={()=>setCityPicker(true)} openEducation={()=>setEducation(true)} openLanguages={()=>setLanguagePicker(true)} openInterests={()=>setInterests(true)} openEditor={openEditor} onEditBio={()=>setBioEditor(true)} onProfileSaved={resource.reload} onOpenStory={openMyStories} onWriteStory={openComposer}/><div className="profile-management"><span className="eyebrow">{t('你在世界的一角','YOUR CORNER OF THE WORLD')}</span>
   <button ref={journalButton} type="button" aria-haspopup="dialog" onClick={event=>openMyStories(event.currentTarget)}><span><BookOpen size={19}/>{t('我发布的手记','My published stories')}</span><ArrowRight size={17}/></button>
   <button onClick={()=>setPackages(true)}><span><LayoutGrid size={19}/>{t('我的服务套餐','My experiences')}</span><ArrowRight size={17}/></button><button onClick={()=>setVerification(true)}><span><ShieldCheck size={19}/>{t('身份与服务审核','Identity & service review')}</span><span className={`status-pill ${user.providerStatus}`}>{user.providerStatus==='approved'?t('已通过','Approved'):user.providerStatus==='pending'?t('审核中','Pending'):t('去完善','Get started')}</span></button><button onClick={()=>setSaved(true)}><span><Bookmark size={19}/>{t('收藏的城市','Saved places')}</span><ArrowRight size={17}/></button><SignOutButton row/></div></>}
   <ProfileCredits/>
  </div>
  {myStories==='compose'?<StoryComposer onClose={closeMyStories} onDone={()=>{
   myStoriesTrigger.current=journalButton.current;
   closeMyStories();
  }}/>:myStories&&<PublishedStories userId={user.id} initialStory={myStories==='journal'?undefined:myStories} onClose={closeMyStories}/>}
  <SlidePresence>{bioEditor&&resource.data&&<BiographyEditor initialUser={resource.data.user} onClose={()=>setBioEditor(false)} onDone={resource.reload}/>}</SlidePresence> {details&&<DetailsDialog onLanguages={()=>setLanguagePicker(true)} initialUser={resource.data?.user} onVerificationChanged={resource.reload} onCities={()=>setCityPicker(true)} onEducation={()=>setEducation(true)} onClose={()=>setDetails(false)} onDone={()=>{setDetails(false);resource.reload();}}/>}{cardEditor&&<ProfileCardsEditor photoWallEditTarget={photoWallEditTarget} onClose={()=>setCardEditor(false)} onPublished={resource.reload}/>}<SlidePresence>{cityPicker&&<ServiceCitiesPage initialUser={resource.data?.user} onClose={()=>setCityPicker(false)} onDone={()=>{setCityPicker(false);resource.reload();}}/>}</SlidePresence>{education&&<EducationDialog initialUser={resource.data?.user} onClose={()=>setEducation(false)} onDone={()=>{setEducation(false);resource.reload();}}/>}<SlidePresence>{languagePicker&&<ServiceLanguagesPage initialUser={resource.data?.user} onClose={()=>setLanguagePicker(false)} onDone={()=>{setLanguagePicker(false);resource.reload();}}/>}</SlidePresence>{verification&&<VerificationDialog onClose={()=>setVerification(false)}/>} {packages&&<PackagesDialog onClose={()=>setPackages(false)} onChanged={resource.reload}/>} {interests&&<InterestsDialog initialUser={resource.data?.user} layout={resource.data?.layout} onClose={()=>setInterests(false)} onDone={()=>{setInterests(false);resource.reload();}}/>}{saved&&<SavedDialog onClose={()=>setSaved(false)}/>} {settings&&<Modal title={t('设置','Settings')} onClose={()=>setSettings(false)}><div className="settings-list">{interfaceLanguage}<p className="muted">{user.email}</p>{user.role==='admin'&&<a className="button secondary" href="/admin">{t('打开管理后台','Open administration')}<ExternalLink size={16}/></a>}<SignOutButton/></div></Modal>}</section>;
}

function PublishedStories({userId,initialStory,onClose}:{userId:string;initialStory?:Post;onClose:()=>void}){
 const {t}=useApp();
 const focus=useDialogFocus(onClose);
 return <section ref={focus} className="full-overlay profile-stories" role="dialog" aria-modal="true" aria-label={t('我发布的手记','My published stories')}>
  <Stories userId={userId} initialStory={initialStory} onClose={onClose}/>
 </section>;
}

/** The owner's profile has a fixed section order. */
function OwnerProfile({resource,onSettings,openDetails,openCities,openEducation,openLanguages,openInterests,openEditor,onEditBio,onProfileSaved,onOpenStory,onWriteStory}:{resource:ProfileResource;onSettings:()=>void;openDetails:()=>void;openCities:()=>void;openEducation:()=>void;openLanguages:()=>void;openInterests:()=>void;openEditor:(target?:PhotoWallEditTarget)=>void;onEditBio:()=>void;onProfileSaved:()=>void;onOpenStory:(button:HTMLButtonElement,post:Post)=>void;onWriteStory:(button:HTMLButtonElement)=>void}){
 const {t,user:sessionUser}=useApp();const {user,layout}=resource;const [photoViewer,setPhotoViewer]=useState<number|null>(null);
 const [avatarEditor,setAvatarEditor]=useState(false);
 const [editing,setEditing]=useState(false);
 const [puzzleBusy,setPuzzleBusy]=useState(false);
 const aboutEditor=useRef<ProfileAboutEditor>(null);
 const avatar=sessionUser?.id===user.id?sessionUser.avatar:user.avatar;
 const owner=editing?{openDetails,openCities,openEducation,openLanguages,openInterests,openEditor:()=>openEditor()}:undefined;
 const photos=profileGalleryPhotos(layout);
 const latestStory=resource.posts[0];
 const signature=user.signature?.trim()||user.bio.trim();
 const missing=missingProfileDetails(user).map(field=>field==='name'?t('名字','name'):t('报价区间','price range'));
 const toggleEditing=async()=>{
  if(!editing){setEditing(true);return;}
  if(await aboutEditor.current?.finish())setEditing(false);
 };
 const portrait=avatar?<Cover src={avatar} alt=""/>:<span className="owner-avatar-empty">{user.name.slice(0,1)}</span>;
 return <div className="owner-overview" data-mode={editing?'edit':'preview'}>
  <div className="owner-toolbar">
   <IconButton type="button" className="owner-toolbar-edit" label={editing?t('完成编辑主页','Finish editing profile'):t('编辑主页','Edit profile')}
    disabled={editing&&puzzleBusy} onClick={()=>void toggleEditing()}>
    {editing?<Check size={21} aria-hidden="true"/>:<Pencil size={21} aria-hidden="true"/>}
   </IconButton>
   <IconButton label={t('设置','Settings')} onClick={onSettings}><Settings size={22}/></IconButton>
  </div>
  <header className="owner-identity">
   {editing?<button type="button" className="owner-avatar" onClick={()=>setAvatarEditor(true)} aria-label={avatar?t('更换头像','Change profile photo'):t('上传头像','Upload profile photo')}>
    {portrait}
    <span className="owner-avatar-edit" aria-hidden="true">{avatar?<Pencil size={12}/>:<ImagePlus size={14}/>}</span>
   </button>:<div className="owner-avatar" aria-hidden="true">{portrait}</div>}
   <div className="owner-identity-copy">
    <div className="owner-name"><h1>{user.name}</h1></div>
    {user.guideVerified&&<span className="profile-guide-badge"><BadgeCheck size={14} aria-hidden="true"/>{t('认证向导','Verified guide')}</span>}
    {signature&&<p className="profile-signature">{signature}</p>}
    {(editing||photos.length>0)&&<div className="owner-identity-actions">
     {editing&&<button type="button" className="owner-details-edit" aria-haspopup="dialog" onClick={openDetails}>
      <Pencil size={16} aria-hidden="true"/>{t('编辑我的基本信息','Edit my basic info')}
     </button>}
     <button type="button" className="owner-preview" disabled={!photos.length} aria-label={t('预览照片','Preview photos')} onClick={()=>setPhotoViewer(0)}>{t('查看照片','View photos')}<ArrowRight size={16}/></button>
    </div>}
   </div>
  </header>
  {user.accountType==='agency'&&<span className="owner-provider"><Trophy size={14}/>{user.providerStatus==='approved'?t('认证旅行社','Certified agency'):t('旅行社认证待完善','Agency certification incomplete')}</span>}
  {editing&&missing.length>0&&<button type="button" className="owner-completion" onClick={openDetails}><AlertCircle size={19}/><span>{t(`请补充：${missing.join('、')}`,`Please add: ${missing.join(', ')}`)}</span><ArrowRight size={16}/></button>}
  <ProfileInfoChips resource={resource} owner={owner} compact/>
  <ProfileJourneyStats stats={resource.storyStats} rating={user.rating}/>
  <ProfileAbout ref={aboutEditor} bio={user.bio} bioBackground={user.bioBackground} layout={layout}
   onEditBio={editing?onEditBio:undefined} onBusyChange={setPuzzleBusy} onPublished={onProfileSaved}/>
  <ProfilePhotoWall layout={layout} photos={photos} onOpenPhoto={setPhotoViewer}
   onEdit={editing?openEditor:undefined}/>
  {(editing||user.tags.length>0)&&<section className="owner-section" aria-labelledby="owner-interests-title">
   <ProfileHobbyCards userId={user.id} tags={user.tags} layout={layout} onEdit={editing?openInterests:undefined} headingId="owner-interests-title"/>
  </section>}
  {(editing||latestStory?.title)&&<LatestProfileStory post={latestStory} places={resource.places} onOpen={onOpenStory} onWrite={onWriteStory}/>}
  {avatarEditor&&<ProfileAvatarEditor avatar={avatar} onClose={()=>setAvatarEditor(false)} onSaved={onProfileSaved}/>}
  <SlidePresence>{photoViewer!==null&&photos.length>0&&<ProfilePhotoViewer photos={photos} initialIndex={photoViewer} captions={readPhotoWall(layout).captions} onClose={()=>setPhotoViewer(null)}/>}</SlidePresence>
 </div>;
}

export function PublicProfile({userId,onClose}:{userId:string;onClose:()=>void}){
 const {t,requireAuth,toast,user,conversationAdded}=useApp();
 const data=useLoad(async()=>{
  const viewerId=getSession()?.user.id;
  const resource=await api<ProfileResource>(`/users/${encodeURIComponent(userId)}`);
  return {viewerId,resource};
 },[userId,user?.id]);
 const resource=data.data?.resource.user.id===userId?data.data.resource:undefined;
 const [joinedHere,setJoinedHere]=useState<{viewerId:string;peerId:string}>();
 const joined=!!user&&(
  (data.data?.viewerId===user.id&&resource?.hasDirectConversation===true)||
  (joinedHere?.viewerId===user.id&&joinedHere.peerId===userId)
 );
 const [busy,setBusy]=useState(false);const [report,setReport]=useState(false);const [more,setMore]=useState(false);
 const actions=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),actionId=useId();
 const closeActions=()=>{setMore(false);trigger.current?.focus({preventScroll:true});};
 const focus=useDialogFocus(more?closeActions:onClose);
 useEffect(()=>{
  if(!more)return;
  const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!actions.current?.contains(event.target))setMore(false);};
  document.addEventListener('pointerdown',outside,true);
  return ()=>document.removeEventListener('pointerdown',outside,true);
 },[more]);
 useRealtime(event=>{
  if(!user||event.event!=='conversation.created')return;
  const {participantIds}=event.data;
  if(Array.isArray(participantIds)&&participantIds.includes(user.id)&&participantIds.includes(userId)){
   setJoinedHere({viewerId:user.id,peerId:userId});
  }
 });
 const connect=async()=>{
  if(joined||busy||!requireAuth(()=>void connect()))return;
  const viewerId=getSession()?.user.id;
  if(!viewerId)return;
  setBusy(true);
  try{
   const conversation=await send<Conversation>('/conversations/direct',{userId,cityId:resource?.user.cityIds[0]});
   setJoinedHere({viewerId,peerId:userId});
   conversationAdded(conversation.id,userId);
   toast(t('已加入聊天列表','Added to your conversations'));
  }catch(e){toast(errorMessage(e),'error');}
  finally{setBusy(false);}
 };
 return <section ref={focus} className="public-profile-shell" role="dialog" aria-modal="true" aria-label={t('个人主页','Profile')}>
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
   {data.loading?<Loading/>:<>
    <ErrorBox message={data.error} retry={data.reload}/>
    {resource&&<>
     <ProfileRenderer key={resource.user.id} resource={resource} layout={resource.layout}/>
     {userId!==user?.id&&<div className="public-profile-actions">
      {joined?<span className="public-profile-chat-status" role="status"><Check size={18} aria-hidden="true"/>{t('已加入会话','Added to chats')}</span>
       :<Button busy={busy} onClick={()=>void connect()}><MessageCircle size={18}/>{t('加入对话','Add to chats')}</Button>}
     </div>}
    </>}
   </>}
   {report&&<ReportDialog targetType="user" targetId={userId} onClose={()=>setReport(false)}/>}
  </div>
 </section>;
}

function profileBlockVisible(resource:ProfileResource,block:ProfileBlock){
 const user=resource.user;
 switch(block.type){
  case 'intro':return Boolean(user.bio||user.bioBackground);
  case 'experiences':return !!block.content;
  case 'prompts':return !!block.prompts?.length;
  case 'gallery':return !!block.refs?.length||resource.posts.some(post=>post.images.length>0);
  case 'skills':return !!user.tags.length;
  case 'cities':return !!user.cityIds.length;
  case 'social':return !!user.socialLinks?.length;
  case 'packages':case 'posts':case 'reviews':return selectProfileResources<{id:string}>(resource[block.type],block.refs).length>0;
  default:return false;
 }
}

export function ProfileRenderer({resource,layout,preview=false,owner}:{resource:ProfileResource;layout:ProfileLayout|null;preview?:boolean;owner?:ProfileOwnerActions}){
 const {t,locale,openProfile}=useApp();const user=resource.user;const zh=locale==='zh';const agency=user.accountType==='agency';const photos=profileGalleryPhotos(layout);const [photoViewer,setPhotoViewer]=useState<number|null>(null);
 const {bio,blocks,textLanguage,translation,isDemo}=useCityLocalProfileText(user,layout?.blocks);
 const demoAccount=/^(demo-|load-)/.test(user.id);
 const translationBlock=blocks.find(block=>block.type==='intro' && bio)??blocks.find(block=>block.type==='prompts' && block.prompts?.length);
 function blockHeading(block:ProfileBlock){
  if(isPhotoCaption(block)&&!block.title?.trim())return null;
  const title=<h3>{block.title||blockLabels[block.type]?.[zh?0:1]||block.type}</h3>;
  return block===translationBlock&&translation?<div className="profile-translatable-heading">{title}{translation}</div>:title;
 }
 const puzzleBlock=layout?.blocks.find(isLifePuzzleBlock);
 const puzzle=puzzleBlock?readLifePuzzle(layout):[];
 const resolvedTheme=layout?.theme||'nocturne';return <div className={`profile-render theme-${resolvedTheme} ${preview?'is-preview':''}`} style={{'--profile-accent':layout?.accent||'var(--ow-accent)'} as React.CSSProperties}><div className="profile-identity compact-profile-identity">
  <button type="button" className={`profile-portrait profile-photo-open${user.avatar?' has-avatar':''}`} disabled={!photos.length} onClick={()=>setPhotoViewer(0)} aria-label={t('查看我的照片','View my photos')}>
   <Cover src={user.avatar||photos[0]} alt={user.name}/>
  </button>
  <div className="profile-identity-copy">
   <h2>{user.name}</h2>
   {(isDemo||demoAccount||user.guideVerified||agency&&user.providerStatus==='approved')&&<div className="identity-badges">
    {isDemo&&!demoAccount&&<span>{t('演示账号','Demo account')}</span>}
    {demoAccount&&<span>{t('AI 演示人物','AI demo profile')}</span>}
    {user.guideVerified&&<span className="profile-guide-badge"><BadgeCheck size={13}/>{t('认证向导','Verified guide')}</span>}
    {agency&&user.providerStatus==='approved'&&<span><Trophy size={13}/>{t('认证旅行社','Certified agency')}</span>}
   </div>}
   {(user.signature?.trim()||bio)&&<p className="profile-signature" lang={user.signature?.trim()?undefined:textLanguage}>{user.signature?.trim()||bio}</p>}
   {!translationBlock&&translation}
  </div>
 </div>{owner&&<ProfileCompletionBanner resource={resource} owner={owner}/>}<ProfileInfoChips resource={resource} owner={owner} compact showRating/>{!blocks.some(block=>block.type==='intro')&&(bio||user.bioBackground)&&<section className={`profile-block span-2 profile-bio-fallback${user.bioBackground?' has-bio-background':''}`}>
  {user.bioBackground&&<BioBackgroundImage background={user.bioBackground}/>}
  <h3>{t('关于我','A little about me')}</h3>
  {bio&&<p className="preserve-lines" lang={textLanguage}>{bio}</p>}
 </section>}{!layout?<Empty title={t('这个小世界，正在搭建','A little world in the making')} description={t('主页发布后，故事会在这里展开。','The story unfolds here when the profile is published.')}/>:<div className="profile-block-grid">{blocks.filter(block=>preview||profileBlockVisible(resource,block)||!!owner&&OWNER_HINTED_BLOCKS.includes(block.type)).map(block=>isLifePuzzleBlock(block)?(block===puzzleBlock&&puzzle.length>0?<section key={block.id} className="profile-block span-2"><h3>{t('我的生活拼图','My life puzzle')}</h3><LifePuzzleBoard pieces={puzzle}/>{puzzle.some(piece=>piece.title||piece.caption)&&<details className="life-puzzle-story"><summary>{t('照片说明','Photo notes')}</summary>{puzzle.filter(piece=>piece.title||piece.caption).map(piece=><article key={piece.id}>{piece.title&&<h4>{piece.title}</h4>}{piece.caption&&<p className="preserve-lines">{piece.caption}</p>}</article>)}</details>}</section>:null):<section key={block.id} className={`profile-block block-${block.type} span-${block.span} size-${block.size}${block.type==='intro'&&user.bioBackground?' has-bio-background':''}`}>{block.type==='intro'&&user.bioBackground&&<BioBackgroundImage background={user.bioBackground}/>}{blockHeading(block)}{block.type==='intro'&&<p className="preserve-lines" lang={bio?textLanguage:undefined}>{bio||t('慢慢认识，总有故事。','There is always a story to discover.')}</p>}{block.type==='prompts'&&(block.prompts?.length?<div className="profile-prompts" lang={isDemo?textLanguage:undefined}>{block.prompts.map((prompt,i)=><article className="profile-prompt" key={i}><span className="profile-prompt-q">{prompt.question}</span><p className="profile-prompt-a">{prompt.answer}</p></article>)}</div>:owner?<button type="button" className="profile-prompt-add" onClick={owner.openEditor}><Plus size={16}/>{t('写一条旅行问答，让旅人更了解你','Write a travel prompt so travellers know you better')}</button>:<span className="muted">{t('问答，正在路上','Prompts are on their way')}</span>)}{isPhotoCaption(block)&&<figure className="profile-photo-story"><Cover src={block.refs?.[0]} alt={block.title||t('照片配文','Photo story')}/>{block.content?.trim()&&<figcaption>{block.content}</figcaption>}</figure>}{isPhotoGallery(block)&&<>{photos.length||owner?<div className="profile-photos">{photos.map((url,i)=><button type="button" key={`${url}-${i}`} className="profile-photo-open" onClick={()=>setPhotoViewer(i)} aria-label={t(`查看第 ${i+1} 张照片`,`View photo ${i+1}`)}><Cover className="profile-photo" src={url} alt={`${user.name} ${i+1}`}/></button>)}{owner&&<button type="button" className="profile-photo-add" onClick={owner.openEditor}><ImagePlus size={18}/><span>{t('添加照片','Add photo')}</span></button>}</div>:<span className="muted">{t('在编辑器中添加你的照片','Add photographs in the editor')}</span>}{owner&&<div className="profile-photos-foot"><span className="profile-pro-tip"><Sparkles size={14}/>{t('照片多样一些：街头、作品、日常','A little variety: street, craft, everyday')}</span><button type="button" className="profile-photo-edit" onClick={owner.openEditor}><Pencil size={14}/>{t('编辑','Edit')}</button></div>}</>}{block.type==='skills'&&<ProfileHobbyCards userId={user.id} tags={user.tags} layout={layout} onEdit={owner?.openInterests}/>}{block.type==='cities'&&<div className="profile-city-list">{selectProfileResources(resource.places.filter(p=>user.cityIds.includes(p.id)),block.refs).map(place=><span key={place.id}><MapPin size={13}/>{place.name[locale]}</span>)}{!selectProfileResources(resource.places.filter(p=>user.cityIds.includes(p.id)),block.refs).length&&<span className="muted">{t('下一站，待发现','The next place is waiting')}</span>}</div>}{block.type==='experiences'&&<div className="experience-copy"><span className="experience-line"/><p className="preserve-lines">{block.content||t('把旅途中的经历记在这里。','Collect your travel memories here.')}</p></div>}{block.type==='packages'&&<div className="profile-packages">{selectProfileResources(resource.packages.filter(p=>p.status==='published'),block.refs).map(item=><div className="mini-package" key={item.id}><Cover src={item.image} alt={item.title}/><div><h4>{item.title}</h4><p>{item.description}</p><strong>{item.currency} {item.price}<small> / {item.unit}</small></strong></div></div>)}{!selectProfileResources(resource.packages.filter(p=>p.status==='published'),block.refs).length&&<span className="muted">{t('这里将放下我们可以一起体验的事','A place for things we can experience together')}</span>}</div>}{block.type==='posts'&&<div className="profile-posts">{selectProfileResources(resource.posts,block.refs,block.size==='compact'?2:5).map(post=><article key={post.id}><Cover src={post.images[0]} alt={post.title}/><span>{post.title}</span></article>)}{!selectProfileResources(resource.posts,block.refs).length&&<span className="muted">{t('故事，正在路上','A story is on its way')}</span>}</div>}{block.type==='reviews'&&<div className="profile-reviews">{selectProfileResources(resource.reviews,block.refs,block.size==='compact'?2:6).map(review=><article key={review.id}><span className="review-stars">{Array.from({length:Math.max(0,Math.min(5,review.rating))},(_,i)=><Star key={i} size={14} fill="currentColor" aria-hidden="true"/>)}</span><p>{review.body}</p><button onClick={()=>review.author&&openProfile(review.author.id)}>{review.author?.name||t('同行者','Fellow traveller')}</button></article>)}{!selectProfileResources(resource.reviews,block.refs).length&&<span className="muted">{t('同行之后，再把感受留在这里','Words shared after a journey together')}</span>}</div>}{block.type==='social'&&<div className="social-links">{user.socialLinks?.map(link=><a key={`${link.label}-${link.url}`} href={/^https?:\/\//i.test(link.url)?link.url:'#'} target="_blank" rel="noreferrer">{link.label}<ExternalLink size={14}/></a>)}{!user.socialLinks?.length&&<span className="muted">{t('在个人资料中添加链接','Add links in your details')}</span>}</div>}</section>)}</div>}<SlidePresence>{photoViewer!==null&&photos.length>0&&<ProfilePhotoViewer photos={photos} initialIndex={photoViewer} onClose={()=>setPhotoViewer(null)}/>}</SlidePresence></div>;
}

function ProfileCompletionBanner({resource,owner}:{resource:ProfileResource;owner:ProfileOwnerActions}){
 const {t}=useApp();const [dismissed,setDismissed]=useState(false);
 const missing=missingProfileDetails(resource.user);
 if(dismissed||!missing.length)return null;
 return <section className="profile-banner"><div className="profile-banner-copy"><strong>{t('补充个人资料','Complete personal details')}</strong><div className="profile-banner-pills">{missing.map(field=><button type="button" className="profile-banner-pill" key={field} onClick={owner.openDetails}><i className="red-dot"/>{field==='name'?t('补充名字','Add your name'):t('补充报价区间','Add a price range')}</button>)}</div></div><IconButton label={t('关闭横幅','Dismiss banner')} onClick={()=>setDismissed(true)}><X size={16}/></IconButton></section>;
}

function ProfileInfoChips({resource,owner,compact=false,showRating=false}:{resource:ProfileResource;owner?:ProfileOwnerActions;compact?:boolean;showRating?:boolean}){
 const {t,locale}=useApp();const user=resource.user;const zh=locale==='zh';
 const chips:{key:string;icon:ReactNode;label:string;value:string;alert?:boolean}[]=[
  {key:'cities',icon:<MapPin size={13}/>,label:t('服务城市','Cities'),value:resource.places.filter(place=>user.cityIds.includes(place.id)).map(place=>place.name[locale]).join(' / ')},
  {key:'education',icon:<GraduationCap size={13}/>,label:t('学校与学历','School & education'),value:educationText(user,locale)},
  {key:'years',icon:<Award size={13}/>,label:t('从业年限','Experience'),value:user.experienceYears!=null?(zh?`${user.experienceYears} 年`:`${user.experienceYears} yrs`):''},
  {key:'languages',icon:<Languages size={13}/>,label:t('语言','Languages'),value:serviceLanguagesText(user.languages||[],locale)},
  {key:'price',icon:<Wallet size={13}/>,label:t('报价区间','Rates'),value:user.priceRange?formatPrice(user.priceRange,zh):'',alert:true}];
 const visible=chips.filter(chip=>chip.value||owner);
 if(showRating&&user.rating!==undefined)visible.push({key:'rating',icon:<Star size={13}/>,label:t('旅人评分','Traveller rating'),value:String(user.rating)});
 if(!visible.length)return null;
 return <div className={`profile-chips${compact?' profile-chips-rail':''}`}>{visible.map(chip=>owner?<button type="button" className={`profile-chip ${chip.value?'':'is-empty'}`} key={chip.key} data-profile-chip={chip.key} onClick={chip.key==='cities'?owner.openCities||owner.openDetails:chip.key==='education'?owner.openEducation||owner.openDetails:chip.key==='languages'?owner.openLanguages||owner.openDetails:owner.openDetails} aria-label={`${t('编辑','Edit')} ${chip.label}`}>{chip.icon}<span>{chip.value||chip.label}</span>{!chip.value&&<Plus size={15}/>}{chip.alert&&!chip.value&&<i className="red-dot"/>}</button>:<span className="profile-chip" key={chip.key} data-profile-chip={chip.key}>{chip.icon}<span>{chip.value}</span></span>)}</div>;
}

function DetailsDialog({onClose,onDone,onCities,onEducation,onLanguages,onVerificationChanged,initialUser}:{onVerificationChanged:()=>void;onLanguages:()=>void;onClose:()=>void;onDone:()=>void;onCities:()=>void;onEducation:()=>void;initialUser?:User}){
 const {t,locale,user:sessionUser,refreshUser}=useApp();const user=initialUser||sessionUser;const [name,setName]=useState(user?.name||'');const [quote,setQuote]=useState(user?.quote||'');const [links,setLinks]=useState(user?.socialLinks||[]);const [accountType,setAccountType]=useState<'individual'|'agency'>(user?.accountType||'individual');const [priceMin,setPriceMin]=useState(user?.priceRange&&Number.isFinite(user.priceRange.min)?String(user.priceRange.min):'');const [priceMax,setPriceMax]=useState(user?.priceRange&&Number.isFinite(user.priceRange.max)?String(user.priceRange.max):'');const [currency,setCurrency]=useState<Currency|''>(user?.priceRange?.currency||'');const [priceUnit,setPriceUnit]=useState<PriceUnit|''>(user?.priceRange?.unit||'');const [years,setYears]=useState(user?.experienceYears!=null?String(user.experienceYears):'');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const [guide,setGuide]=useState(false);const [signature,setSignature]=useState(user?.signature||'');
 const rangeIncomplete=priceMin.trim()!==''||priceMax.trim()!=='';
 const rangeInvalid=rangeIncomplete&&!(priceMin.trim()!==''&&priceMax.trim()!==''&&currency&&priceUnit&&Number.isFinite(Number(priceMin))&&Number.isFinite(Number(priceMax))&&Number(priceMin)>=0&&Number(priceMin)<=Number(priceMax)&&Number(priceMax)<=1000000);
 const hasRange=rangeIncomplete&&!rangeInvalid;
 return <><Modal title={t('让别人认识你','The person behind the profile')} onClose={onClose} inert={guide}><form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{const updated=await send<User>('/me',{name,quote,...(user?.signature!==undefined?{signature}:{}),socialLinks:links.filter(l=>l.label&&l.url),accountType,priceRange:hasRange?{min:Number(priceMin),max:Number(priceMax),currency,unit:priceUnit}:null,experienceYears:years.trim()===''?null:Number(years)},'PATCH');setSession({...getSession()!,user:updated});await refreshUser();onDone();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('名字','Name')}<input value={name} onChange={e=>setName(e.target.value)} required/></label>{user?.signature!==undefined&&<label>{t('个人签名','Profile signature')}<input value={signature} maxLength={100} onChange={e=>setSignature(e.target.value)}/></label>}
 {user&&<div className="profile-detail-items"><button type="button" aria-haspopup="dialog" onClick={()=>setGuide(true)}><span><BadgeCheck size={18}/>{t('认证向导','Guide verification')}</span><ArrowRight size={17}/></button></div>}
 <label>{t('账号类型','Account type')}<select value={accountType} onChange={e=>setAccountType(e.target.value as 'individual'|'agency')}><option value="individual">{t('个人','Individual')}</option><option value="agency">{t('旅行社','Travel agency')}</option></select>{accountType==='agency'&&<p className="micro-note">{t('旅行社账号需完成专属资质认证后，才会重新进入推荐。','Agency accounts re-enter discovery after dedicated certification.')}</p>}</label>{rangeInvalid&&<ErrorBox message={t('请填写完整的报价区间、币种和计价单位；金额需在 0～1,000,000 内，下限不高于上限。','Complete both rates, currency and unit. Rates must be between 0 and 1,000,000 with the lower not above the upper.')}/>}
 <fieldset className="profile-rate-fields"><legend>{t('报价区间','Price range')}</legend><div className="profile-rate-bounds"><label>{t('报价下限','Rate from')}<input type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={priceMin} onChange={e=>setPriceMin(e.target.value)} placeholder={t('填写最低报价','Enter your lowest rate')}/></label><label>{t('报价上限','Rate to')}<input type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={priceMax} onChange={e=>setPriceMax(e.target.value)} placeholder={t('填写最高报价','Enter your highest rate')}/></label></div><div className="form-columns"><label>{t('币种','Currency')}<select aria-label={t('币种','Currency')} value={currency} onChange={e=>setCurrency(e.target.value as Currency|'')}><option value="">{t('选择币种','Choose currency')}</option>{CURRENCIES.map(code=><option key={code}>{code}</option>)}</select></label><label>{t('计价单位','Per')}<select aria-label={t('计价单位','Per')} value={priceUnit} onChange={e=>setPriceUnit(e.target.value as PriceUnit|'')}><option value="">{t('选择计价单位','Choose a unit')}</option>{PRICE_UNITS.map(unit=><option key={unit} value={unit}>{unitLabels[unit][locale==='zh'?0:1]}</option>)}</select></label></div></fieldset><label>{t('服务报价说明（补充）','Your price note (extra)')}<input value={quote} onChange={e=>setQuote(e.target.value)} placeholder={t('例如：含交通与讲解','e.g. transport and guiding included')}/></label><label>{t('从业年限','Years of experience')}<input type="number" min="0" max="90" inputMode="numeric" value={years} onChange={e=>setYears(e.target.value)} placeholder="8"/></label><div className="profile-detail-items"><button type="button" onClick={onLanguages}><span><Languages size={18}/><span>{t('服务语言','Service languages')}<small>{serviceLanguagesText(user?.languages||[],locale)||t('选择你的服务语言','Choose your service languages')}</small></span></span><ArrowRight size={17}/></button><button type="button" onClick={onEducation}><span><GraduationCap size={18}/><span>{t('学校与学历','School & education')}<small>{educationText(user!,locale)||t('添加学校和学历','Add your school and education')}</small></span></span><ArrowRight size={17}/></button><button type="button" onClick={onCities}><span><MapPin size={18}/><span>{t('服务城市','Service cities')}<small>{t(`已选择 ${user?.cityIds.length||0} 座城市`,`${user?.cityIds.length||0} cities selected`)}</small></span></span><ArrowRight size={17}/></button></div><div className="section-heading"><h3>{t('公开社媒链接','Public social links')}</h3><IconButton label={t('添加链接','Add link')} type="button" onClick={()=>setLinks(a=>[...a,{label:'',url:''}])}><Plus size={17}/></IconButton></div>{links.map((link,i)=><div className="link-editor" key={i}><input placeholder={t('名称','Label')} value={link.label} onChange={e=>setLinks(a=>a.map((l,j)=>i===j?{...l,label:e.target.value}:l))}/><input type="url" placeholder="https://…" value={link.url} onChange={e=>setLinks(a=>a.map((l,j)=>i===j?{...l,url:e.target.value}:l))}/><IconButton type="button" label={t('删除','Remove')} onClick={()=>setLinks(a=>a.filter((_,j)=>j!==i))}><X size={16}/></IconButton></div>)}<ErrorBox message={error}/><Button type="submit" busy={busy} disabled={rangeInvalid}>{t('保存资料','Save details')}</Button></form></Modal>{guide&&user&&<GuideVerificationDialog user={user} eligible={(user.accountType??'individual')==='individual'&&accountType==='individual'} onClose={()=>setGuide(false)} onSubmitted={onVerificationChanged}/>}</>;
}

function VerificationDialog({onClose}:{onClose:()=>void}){
 const {t,user,refreshUser,toast}=useApp();const current=useLoad(()=>api<{id:string;status:string;reason?:string;description?:string}|null>('/verification'),[]);const [kind,setKind]=useState<'professional'|'experience'|'agency'>(user?.accountType==='agency'?'agency':'experience');const [name,setName]=useState(user?.name||'');const [description,setDescription]=useState('');const [files,setFiles]=useState<{id:string;name:string}[]>([]);const [busy,setBusy]=useState(false);const [uploading,setUploading]=useState(false);const [error,setError]=useState('');
 return <Modal title={t('让信任慢慢建立','A little more trust')} onClose={onClose}><div className="verification-intro"><ShieldCheck size={35}/><p>{t('专业证件、真实的旅行经验，或旅行社资质。让我们更好地认识你的服务。','Professional credentials, genuine travel experience, or agency qualifications help us understand what you offer.')}</p></div>{current.data&&<div className="notice">{t('当前状态','Current status')}: {current.data.status==='approved'?t('已通过','Approved'):current.data.status==='rejected'?t('未通过','Rejected'):current.data.status==='pending'?t('审核中','Pending'):t('未知','Unknown')}{current.data.reason&&<p>{current.data.reason}</p>}</div>}<form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await send('/verification',{kind,name,description,fileIds:files.map(f=>f.id)});await refreshUser();current.reload();toast(t('资料已提交审核','Your materials have been submitted'));}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('申请方式','Application type')}<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="experience">{t('旅行经历审核','Travel experience')}</option><option value="professional">{t('专业服务证件','Professional credentials')}</option><option value="agency">{t('旅行社资质认证','Agency certification')}</option></select>{kind!=='experience'&&<p className="micro-note">{t('该方式需至少一份证明材料。','This application type needs at least one document.')}</p>}</label><label>{kind==='agency'?t('旅行社注册名称','Registered agency name'):t('真实姓名','Full name')}<input value={name} onChange={e=>setName(e.target.value)} required/></label><label>{kind==='agency'?t('资质与经营范围说明','Qualification and business scope'):t('经历或资质说明','Experience or qualification details')}<textarea rows={5} value={description} onChange={e=>setDescription(e.target.value)} required/></label><label className="file-button"><Upload size={17}/>{uploading?t('上传中…','Uploading…'):t('上传证明材料','Upload supporting documents')}<input type="file" accept="image/*,.pdf" multiple disabled={uploading} onChange={async e=>{setUploading(true);try{const added:{id:string;name:string}[]=[];for(const f of Array.from(e.target.files||[]))added.push({id:(await upload(f,'verification')).id,name:f.name});setFiles(a=>[...a,...added]);}catch(e){setError(errorMessage(e));}finally{setUploading(false);}}}/></label>{files.map(f=><div className="attachment-name" key={f.id}><Check size={14}/>{f.name}<button type="button" onClick={()=>setFiles(a=>a.filter(x=>x.id!==f.id))}>×</button></div>)}<p className="micro-note">{t('审核材料仅供你与有权限的审核人员查看。','Supporting documents are visible only to you and authorized reviewers.')}</p><ErrorBox message={error||current.error}/><Button type="submit" busy={busy} disabled={uploading}>{t('提交审核','Submit for review')}</Button></form></Modal>;
}

function PackagesDialog({onClose,onChanged}:{onClose:()=>void;onChanged:()=>void}){
 const {t,user,toast}=useApp();const list=useLoad(()=>api<{items:ServicePackage[]}>(`/packages?userId=${user!.id}`),[user!.id]);const [editing,setEditing]=useState<Partial<ServicePackage>|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState('');
 return <Modal title={t('可以一起体验的事','Things to experience together')} onClose={onClose} wide><p className="muted">{t('展示你的服务内容和报价，通过聊天沟通具体安排。','Share an experience and price, then arrange the details in conversation.')}</p><Button onClick={()=>setEditing({title:'',description:'',cityIds:user!.cityIds,price:'',currency:'USD',unit:'day',status:'draft',image:''})}><Plus size={17}/>{t('发布服务','Create an experience')}</Button><ErrorBox message={error||list.error} retry={list.reload}/>{list.loading?<Loading/>:<div className="package-list">{list.data?.items.filter(p=>p.status!=='archived').map(item=><article className="package-management-card" key={item.id}><Cover src={item.image} alt={item.title}/><div><span className="eyebrow">{item.status==='published'?t('已发布','PUBLISHED'):t('草稿','DRAFT')}</span><h3>{item.title}</h3><p>{item.description}</p><strong>{item.currency} {item.price} / {item.unit}</strong><div className="inline-actions"><Button kind="secondary" onClick={()=>setEditing(item)}>{t('编辑','Edit')}</Button><Button kind="ghost" busy={busy===item.id} onClick={async()=>{setBusy(item.id);try{await send(`/packages/${item.id}`,undefined,'DELETE');list.reload();onChanged();}catch(e){setError(errorMessage(e));}finally{setBusy('');}}}>{t('下架','Archive')}</Button></div></div></article>)}</div>}{!list.loading&&!list.error&&list.data?.items.length===0&&<Empty title={t('把你熟悉的城市，分享给别人','Share a place you know by heart')}/>} {editing&&<PackageEditor value={editing} onClose={()=>setEditing(null)} onDone={()=>{setEditing(null);list.reload();onChanged();toast(t('服务已保存','Experience saved'));}}/>}</Modal>;
}
function PackageEditor({value,onClose,onDone}:{value:Partial<ServicePackage>;onClose:()=>void;onDone:()=>void}){
 const {t,locale}=useApp();const [form,setForm]=useState(value);const [busy,setBusy]=useState(false);const [cityPicker,setCityPicker]=useState(false);const [error,setError]=useState('');const places=useLoad(()=>loadPlaceCatalogue('city'),[]);const field=(key:keyof ServicePackage,value:unknown)=>setForm(f=>({...f,[key]:value}));
 return <><Modal title={t('服务详情','Experience details')} onClose={onClose}><form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!form.cityIds?.length){setError(t('请至少选择一座服务城市','Choose at least one service city'));return;}setError('');setBusy(true);try{await send(value.id?`/packages/${value.id}`:'/packages',form,value.id?'PATCH':'POST');onDone();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('名称','Title')}<input value={form.title||''} onChange={e=>field('title',e.target.value)} required/></label><label>{t('服务内容','What we will do')}<textarea aria-label={t('服务内容','What we will do')} rows={5} value={form.description||''} onChange={e=>field('description',e.target.value)} required/></label><div className="form-columns"><label>{t('报价','Price')}<input value={form.price||''} onChange={e=>field('price',e.target.value)} required/></label><label>{t('币种','Currency')}<select value={form.currency||'USD'} onChange={e=>field('currency',e.target.value)}><option>USD</option><option>CNY</option><option>EUR</option><option>GBP</option><option>JPY</option></select></label><label>{t('计价单位','Per')}<select value={form.unit||'day'} onChange={e=>field('unit',e.target.value)}><option value="day">{t('天','Day')}</option><option value="hour">{t('小时','Hour')}</option><option value="experience">{t('次','Experience')}</option></select></label></div><div className="profile-detail-items"><button type="button" disabled={busy} onClick={()=>setCityPicker(true)} aria-label={t('选择服务城市','Choose service cities')}><span><MapPin size={18}/><span>{t('服务城市','Service cities')}<small>{form.cityIds?.length?(places.data?form.cityIds.map(id=>places.data?.find(city=>city.id===id)?.name[locale]).filter(Boolean).join(' / ')||t(`已选择 ${form.cityIds.length} 座城市`,`${form.cityIds.length} cities selected`):t(`已选择 ${form.cityIds.length} 座城市`,`${form.cityIds.length} cities selected`)):t('选择此套餐的服务城市','Choose cities for this experience')}</small></span></span><ArrowRight size={17}/></button></div>{form.image&&<Cover src={form.image} alt={form.title||''}/>}<label className="file-button"><ImagePlus size={17}/>{t('上传封面','Upload a cover')}<input type="file" accept="image/*" onChange={async e=>{const file=e.target.files?.[0];if(file)try{field('image',(await upload(file)).url);}catch(e){setError(errorMessage(e));}}}/></label><label>{t('保存方式','Visibility')}<select value={form.status||'draft'} onChange={e=>field('status',e.target.value)}><option value="draft">{t('保存草稿','Save as draft')}</option><option value="published">{t('公开发布（需审核通过）','Publish (approved providers)')}</option></select></label><ErrorBox message={error||places.error} retry={places.error?places.reload:undefined}/><Button busy={busy} type="submit">{t('保存服务','Save experience')}</Button></form></Modal><SlidePresence>{cityPicker&&<CityPicker initialCityIds={form.cityIds||[]} minSelection={1} description={t('选择此套餐提供服务的城市，至少一座','Choose at least one city for this experience')} confirmText={count=>t(`确定所选城市（${count}）`,`Use selected cities (${count})`)} onClose={()=>setCityPicker(false)} onConfirm={cityIds=>{field('cityIds',cityIds);setCityPicker(false);}}/>}</SlidePresence></>;
}
function SavedDialog({onClose}:{onClose:()=>void}){const {t,locale,toast}=useApp();const list=useLoad(()=>api<{items:Place[]}>('/favorites'),[]);const countries=useLoad(()=>loadPlaceCatalogue('country'),[]);return <Modal title={t('收藏的城市','Saved cities')} onClose={onClose}><ErrorBox message={list.error} retry={list.reload}/>{list.loading?<Loading/>:list.data?.items.length?list.data.items.map(place=><div key={place.id} className="place-result"><Cover src={place.image} alt={place.name[locale]}/><span><strong>{place.name[locale]}</strong><small>{countryName(place,countries.data,locale)}</small></span><IconButton label={t('取消收藏','Unsave')} onClick={async()=>{try{await send(`/favorites/${place.id}`,undefined,'DELETE');list.reload();window.dispatchEvent(new Event('yotrip:favorites'));}catch(e){toast(errorMessage(e),'error');}}}><Bookmark fill="currentColor" size={18}/></IconButton></div>):!list.error&&list.data&&<Empty title={t('收藏一个想去的地方','Save a place you would love to go')}/>}</Modal>;}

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
