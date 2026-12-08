import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {createPortal,flushSync} from 'react-dom';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Forward, Flag, Heart, ImagePlus, Layers2, MapPin, MessageCircle, PenLine, Plus, Search, Send, Star, Trash2, X } from 'lucide-react';
import type { Page, Place, Post, PostComment, PostCommentsPage, User } from '@yotrip/contracts';
import { ApiError, api, send, upload } from './api';
import { CityPicker } from './CityPicker';
import { useApp } from './context';
import { errorMessage, useCreationRequests, useLoad } from './hooks';
import { Avatar, Button, Cover, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader } from './ui';
import { formatDate } from './i18n';
import { SlidePresence } from './SlidePresence';
import { StoryText, CommentText } from './features/stories/StoryText';
import { groupStoryComments } from './features/stories/comment-threads';
import { PuzzlePhotoViewer, usePuzzlePhotoPreview } from './features/profile/PuzzlePhotoViewer';
import './stories.css';
type StoriesProps={city?:Place;profileCity?:Place;onClose?:()=>void;userId?:string;initialStory?:Post;active?:boolean;savedJournal?:boolean;
 profileJournal?:{name:string;onOpenProfile:(id:string)=>void}};

function useStoryLikes(updatePost:(post:Post,update:(post:Post)=>Post)=>void){
 const {requireAuth,toast}=useApp();
 const pending=useRef(new Set<string>());
 const [liking,setLiking]=useState<string[]>([]);
 const like=async(post:Post)=>{
  if(!requireAuth(()=>void like(post))||pending.current.has(post.id))return;
  pending.current.add(post.id);
  setLiking([...pending.current]);
  const liked=!post.liked;
  try{
   const result=await send<{liked?:boolean;likes?:number}>(postPath(post.id)+'/like',undefined,liked?'PUT':'DELETE');
   updatePost(post,item=>({...item,liked:result.liked??liked,
    likes:result.likes??Math.max(0,item.likes+Number(liked)-Number(!!item.liked))}));
  }catch(e){toast(errorMessage(e),'error');}
  finally{pending.current.delete(post.id);setLiking([...pending.current]);}
 };
 return {like,liking};
}

export function ProfileStoryReader({initialStory,onClose,onOpenProfile,onProfileChanged}:{
 initialStory:Post;onClose:()=>void;onOpenProfile:(id:string)=>void;onProfileChanged:()=>void;
}){
 const [post,setPost]=useState(initialStory);
 const {like,liking}=useStoryLikes((_,update)=>setPost(update));
 return <StoryDetail inProfile postId={post.id} initialPost={post} onLike={like} liking={liking.includes(post.id)}
  onClose={onClose} onPostLoaded={setPost} onOpenProfile={onOpenProfile}
  onReload={onProfileChanged} onPostRemoved={()=>{onProfileChanged();onClose();}}/>;
}

export function ActivityStoryReader({postId,commentId,onClose}:{postId:string;commentId?:string;onClose:()=>void}){
 const [post,setPost]=useState<Post>();
 const {like,liking}=useStoryLikes((_,update)=>setPost(current=>current&&update(current)));
 return <StoryDetail postId={postId} initialPost={post} onLike={like} liking={liking.includes(postId)} commentId={commentId}
  onClose={onClose} onPostLoaded={setPost} onReload={()=>{}} onPostRemoved={onClose}/>;
}

export function Stories({city,profileCity,onClose,userId,initialStory,active=true,savedJournal=false,profileJournal}:StoriesProps){
 const {t,locale,user,requireAuth}=useApp();
 const community=!onClose&&!city&&!userId&&!savedJournal;
 const ownJournal=!!userId&&userId===user?.id;
 const [compose,setCompose]=useState(false),[revision,setRevision]=useState(0);
 const [input,setInput]=useState(''),[query,setQuery]=useState('');
 const composing=useRef(false);
 const searchInput=useRef<HTMLInputElement>(null);
 const submitSearch=()=>{
  setQuery(input.trim());
  searchInput.current?.blur();
 };
 const openComposer=()=>{if(requireAuth(()=>setCompose(true)))setCompose(true);};
 const composeLabel=t('写手记','Write a story');
 const storyCity=profileCity??city;
 const title=profileCity?t(`${profileCity.name[locale]}的手记`,`Stories in ${profileCity.name[locale]}`):profileJournal?t(`${profileJournal.name}的手记`,`${profileJournal.name}’s stories`):
  savedJournal?t('我收藏的手记','My saved stories'):community?t('社区','Community'):city?t('城市手记','City stories'):ownJournal?t('我发布的手记','My published stories'):t('旅行手记','Travel journal');
 return <section className={`stories-page paper-page${community?' community-feed':''}`}>
  <PageHeader title={title} back={onClose}
   subtitle={city&&<span className="story-location"><MapPin size={14} aria-hidden="true"/>{city.name[locale]}</span>}
   actions={!savedJournal&&!profileJournal&&!profileCity&&<Button className={community?'story-compose-button':undefined} aria-label={community?composeLabel:undefined} onClick={openComposer}>
    <PenLine size={community?19:17} aria-hidden="true"/>{!community&&composeLabel}
   </Button>}/>
  {community&&<form role="search" className="community-search" onSubmit={e=>{e.preventDefault();if(!composing.current)submitSearch();}}>
   <input ref={searchInput} type="search" enterKeyHint="search" aria-label={t('搜索社区手记','Search community stories')}
    placeholder={t('搜索手记标题、作者或地区','Search by title, author or place')} maxLength={160} value={input}
    onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}
    onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229))e.preventDefault();}}
    onChange={e=>{setInput(e.target.value);if(!e.target.value.trim())setQuery('');}}/>
   <button type="submit" aria-label={t('搜索','Search')}><Search size={19} aria-hidden="true"/></button>
  </form>}
  <StoryFeed key={JSON.stringify([query,storyCity?.id,userId,initialStory?.id,savedJournal])} active={active} query={community?query:''} community={community} ownJournal={ownJournal} savedJournal={savedJournal} city={storyCity} userId={userId} revision={revision} initialStory={initialStory} onClose={onClose} profileJournal={profileJournal}/>
  {active&&compose&&<StoryComposer city={city} onClose={()=>setCompose(false)} onDone={()=>{setCompose(false);setRevision(n=>n+1);}}/>}
 </section>;
}

function StoryFeed({city,userId,community,ownJournal,savedJournal,query,revision,initialStory,onClose,active,profileJournal}:StoriesProps&{community:boolean;ownJournal:boolean;query:string;revision:number}){
 const [detail,setDetail]=useState<{id:string;post?:Post}|null>(()=>{
  if(initialStory)return {id:initialStory.id,post:initialStory};
  const id=community&&new URLSearchParams(location.search).get('story');
  return id?{id}:null;
 });
 const detailTrigger=useRef<HTMLButtonElement>(null);
 const closeDetail=()=>{
  setDetail(null);
  if(profileJournal)requestAnimationFrame(()=>detailTrigger.current?.focus({preventScroll:true}));
  if(initialStory){onClose?.();return;}
  const url=new URL(location.href);
  if(community&&url.searchParams.has('story')){
   url.searchParams.delete('story');
   history.replaceState(history.state,'',url);
  }
 };
 const {t,user,openProfile}=useApp();const [moreBusy,setMoreBusy]=useState(false);const [error,setError]=useState('');
 const feedPath=savedJournal?'/me/saved-posts':'/posts';
 const filters=new URLSearchParams();
 if(city)filters.set('cityId',city.id);
 if(userId)filters.set('userId',userId);
 if(query)filters.set('q',query);
 const suffix=filters.toString();
 const posts=useLoad(()=>api<Page<Post>>(`${feedPath}?${suffix}`),[feedPath,suffix,user?.id,revision]);
 const updatePosts=posts.setData;
 const cityId=city?.id;
 const syncPost=useCallback((saved:Post)=>{
  setDetail(current=>current?.id===saved.id?{id:saved.id,post:saved}:current);
  updatePosts(page=>page&&{...page,items:cityId&&saved.cityId!==cityId
   ?page.items.filter(item=>item.id!==saved.id)
   :page.items.map(item=>item.id===saved.id?saved:item)});
 },[cityId,updatePosts]);
 const {like,liking}=useStoryLikes((post,update)=>{
  updatePosts(page=>page&&{...page,items:page.items.map(item=>item.id===post.id?update(item):item)});
  setDetail(current=>current?.id===post.id?{id:post.id,post:update(current.post??post)}:current);
 });
 const nextCursor=posts.data?.nextCursor;
 const pageRequest=useRef<AbortController|null>(null);
 const pageEnd=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  setMoreBusy(false);
  setError('');
  return ()=>{pageRequest.current?.abort();pageRequest.current=null;};
 },[suffix,user?.id,revision,posts.loading]);
 const more=useCallback(async()=>{
  if(!nextCursor||pageRequest.current||posts.loading)return;
  const request=new AbortController();
  pageRequest.current=request;
  setMoreBusy(true);
  setError('');
  try{
   const params=new URLSearchParams(suffix);
   params.set('cursor',nextCursor);
   const signal=typeof AbortSignal.any==='function'?AbortSignal.any([request.signal,AbortSignal.timeout(20000)]):undefined;
   const page=await api<Page<Post>>(`${feedPath}?${params}`,{signal});
   if(!request.signal.aborted)updatePosts(prev=>prev?.nextCursor===nextCursor?{...page,items:[...prev.items,...page.items]}:prev);
  }catch(e){
   if(!request.signal.aborted)setError(errorMessage(e));
  }finally{
   if(pageRequest.current===request){pageRequest.current=null;setMoreBusy(false);}
  }
 },[feedPath,nextCursor,posts.loading,suffix,updatePosts]);
 const grid=useRef<HTMLDivElement>(null);
 const wasActive=useRef(active);
 useEffect(()=>{
  if(active&&!wasActive.current&&community&&!query&&!detail&&grid.current?.closest('.tab-panel')?.scrollTop===0)posts.reload();
  wasActive.current=active;
 },[active,community,query,detail,posts.reload]);
 useEffect(()=>{
  const end=pageEnd.current;
  if(!active||!community||!end||!nextCursor||posts.loading||posts.error||error||detail)return;
  const observer=new IntersectionObserver(([entry])=>{
   if(entry.isIntersecting)void more();
  },{root:end.closest('.tab-panel'),rootMargin:'0px 0px 240px'});
  observer.observe(end);
  return ()=>observer.disconnect();
 },[active,community,nextCursor,posts.loading,posts.error,error,detail,more]);
 useLayoutEffect(()=>{
  const container=grid.current;
  if(!active||!container||typeof ResizeObserver==='undefined')return;
  const setSpan=(card:Element,height:number)=>{
   // Each grid row is 4px. Reserve 12px below the card.
   (card as HTMLElement).style.gridRowEnd=`span ${Math.ceil((height+12)/4)}`;
  };
  const cards=Array.from(container.children);
  const heights=cards.map(card=>card.getBoundingClientRect().height);
  cards.forEach((card,index)=>setSpan(card,heights[index]));
  container.classList.add('story-masonry');
  const observer=new ResizeObserver(entries=>{
   for(const entry of entries)setSpan(entry.target,entry.borderBoxSize?.[0]?.blockSize??entry.target.getBoundingClientRect().height);
  });
  cards.forEach(card=>observer.observe(card,{box:'border-box'}));
  return ()=>observer.disconnect();
 },[active,posts.data?.items]);
 const visiblePosts=savedJournal?posts.data?.items.filter(post=>post.saved):posts.data?.items;
 return <>
  <div className="story-feed" inert={!!profileJournal&&!!detail}>
   <ErrorBox message={posts.error} retry={posts.reload}/>
   {posts.loading&&!posts.data?<Loading/>:visiblePosts?.length?<section aria-label={savedJournal?t('收藏的手记','Saved stories'):query?t('搜索结果','Search results'):t('最新手记','Latest stories')}>
    <div className="story-grid" ref={grid}>{visiblePosts.map((post,index)=>{
     const author=post.author?.name||t('旅行者','Traveller');
     const priority=active&&!detail&&index<2;
     return <article className={`story-tile${post.images[0]?'':' story-tile-text'}`} key={post.id}>
      <button className="story-open" aria-label={post.title} aria-description={post.images.length>1?t(`共 ${post.images.length} 张照片`,`${post.images.length} photos`):undefined} onClick={event=>{
       detailTrigger.current=event.currentTarget;
       setDetail({id:post.id,post});
      }}>
       {post.images[0]&&<span className="story-card-cover"><Cover src={post.images[0]} thumbnail={post.imagePreviews?.cover} alt=""
        loading={priority?'eager':'lazy'} fetchPriority={priority?'high':undefined}/>
        {post.images.length>1&&<span className="story-album-count" aria-hidden="true"><Layers2 size={13}/>{post.images.length}</span>}
       </span>}
       <span className="story-title">{post.title}</span>
      </button>
      <header className="story-card-byline">
       {profileJournal?<span className="story-author">
        <Avatar src={post.author?.avatar} name={author} size="small"/>
        <span>{author}</span>
       </span>:<button className="story-author" onClick={()=>openProfile(post.userId)}>
        <Avatar src={post.author?.avatar} name={author} size="small"/>
        <span>{author}</span>
       </button>}
       <div className="story-meta">
       <button className={post.liked?'liked':''} onClick={()=>void like(post)} disabled={liking.includes(post.id)}
        aria-pressed={!!post.liked} aria-label={t('喜欢','Like')}>
        <Heart size={17} aria-hidden="true" fill={post.liked?'currentColor':'none'}/>{post.likes}
       </button>
       </div>
      </header>
     </article>;
    })}</div>
   </section>:!posts.loading&&!posts.error&&posts.data&&(!savedJournal||!nextCursor)&&<Empty title={savedJournal?
    t('还没有收藏的手记','No saved stories yet'):query?t('没有找到相关手记','No matching stories'):
    profileJournal?t('还没有公开手记','No public stories yet'):ownJournal?t('你还没有发布手记','You haven’t published any stories yet'):t('还没有旅行手记','No travel stories yet')}
    description={savedJournal?t('在手记详情点击五角星，就能在这里找到它。','Tap the star on a story to find it here.'):undefined}/>}
   {nextCursor&&(error?<ErrorBox message={error} retry={()=>void more()}/>:community?
    <div ref={pageEnd} className="story-feed-end"><Loading active={moreBusy} className="story-feed-loading" small/></div>:
    <div className="story-feed-more"><Button kind="secondary" busy={moreBusy} onClick={()=>void more()}>
    {t('加载更多','Load more')}<ArrowRight size={16} aria-hidden="true"/>
   </Button></div>)}
  </div>
  {active&&detail&&<StoryDetail key={`${detail.id}:${user?.id||''}`} inProfile={!!profileJournal}
   postId={detail.id} initialPost={posts.data?.items.find(item=>item.id===detail.id)??detail.post}
   onOpenProfile={profileJournal?id=>{if(id===userId)closeDetail();else profileJournal.onOpenProfile(id);}:undefined}
   onLike={like} liking={liking.includes(detail.id)} onClose={closeDetail}
   onPostLoaded={syncPost} onReload={posts.reload} onPostRemoved={()=>{closeDetail();posts.reload();}}/>}
 </>;
}

const postPath=(id:string)=>`/posts/${encodeURIComponent(id)}`;
const isMissing=(error:unknown)=>error instanceof ApiError&&error.status===404;
const photoLimit=9;
const storyWritingFields='.story-writing input:not([readonly]),.story-writing textarea';

function useStoryKeyboard(active=true,{composerLayer,readerLayer}:{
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

export function StoryComposer({city,post,onClose,onDone,inProfile=false}:{city?:Place;post?:Post;onClose:()=>void;onDone:(saved:Post)=>void;inProfile?:boolean}){
 const {t,locale,appViewport}=useApp();
 const composerLayer=useRef<HTMLDivElement>(null),publishDock=useRef<HTMLDivElement>(null);
 const {keyboardOpen,onFinishTyping}=useStoryKeyboard(true,{composerLayer});
 useLayoutEffect(()=>{
  const layer=composerLayer.current,footer=publishDock.current?.parentElement;
  if(!layer||!footer)return;
  const measure=()=>layer.style.setProperty('--story-publish-height',`${footer.getBoundingClientRect().height}px`);
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(footer,{box:'border-box'});
  return ()=>observer.disconnect();
 },[]);
 const [writingField,setWritingField]=useState<'title'|'body'>('title');
 const writing=useRef<HTMLDivElement>(null);
 const webkitTouch=navigator.maxTouchPoints>0&&CSS.supports('-webkit-touch-callout','none');
 const fieldId=useId(),cityFieldId=`${fieldId}-city`;
 const [choosingCity,setChoosingCity]=useState(false);
 const [pickedCity,setPickedCity]=useState<Place>();
 const fixedCity=post?undefined:city;
 const savedCity=useLoad(async()=>post?.cityId?api<Place>(`/places/${encodeURIComponent(post.cityId)}`):undefined,[post?.cityId]);
 const currentCity=pickedCity??fixedCity??savedCity.data;
 const cityId=currentCity?.id??'';
 const cityValue=currentCity?.name[locale]??(post&&savedCity.loading?t('正在加载城市…','Loading city…'):t('选择城市','Choose city'));
 const [title,setTitle]=useState(post?.title??''),[body,setBody]=useState(post?.body??'');
 const [images,setImages]=useState<string[]>(post?.images??[]);
 const [busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState('');
 const [confirmDiscard,setConfirmDiscard]=useState(false);
 const originalImages=post?.images??[];
 const imagesChanged=images.length!==originalImages.length||images.some((src,index)=>src!==originalImages[index]);
 const dirty=title!==(post?.title??'')||body!==(post?.body??'')||imagesChanged||
  (!!pickedCity&&pickedCity.id!==(post?.cityId??city?.id));
 const requestClose=()=>{
  if(busy)return;
  if(dirty||uploading)setConfirmDiscard(true);
  else onClose();
 };
 const fileInput=useRef<HTMLInputElement>(null);
 const uploadBatch=useRef<AbortController|null>(null);
 useEffect(()=>()=>uploadBatch.current?.abort(),[]);
 const photoStrip=useRef<HTMLDivElement>(null);
 const cover=images[0],previousCover=useRef(cover);
 useLayoutEffect(()=>{
  if(uploading||previousCover.current===cover)return;
  previousCover.current=cover;
  photoStrip.current?.scrollTo({left:0});
 },[cover,uploading]);
 const requests=useCreationRequests(),submitting=useRef(false);
 const submit=async()=>{
  if(!cityId||!title.trim()||!body.trim()||submitting.current||uploading)return;
  submitting.current=true;setBusy(true);setError('');
  const data={cityId,title:title.trim(),body:body.trim(),images};
  try{
   const changed=post?{
    ...(cityId!==post.cityId?{cityId}:{}),
    ...(title.trim()!==post.title?{title}:{}),
    ...(body.trim()!==post.body?{body}:{}),
    ...(imagesChanged?{images}:{}),
   }:null;
   if(post&&changed&&Object.keys(changed).length===0){onClose();return;}
   const saved=await send<Post>(post?postPath(post.id):'/posts',changed??{...data,requestId:requests.idFor(data)},post?'PATCH':'POST');
   if(!post)requests.complete(data);
   onDone(saved);
  }catch(e){setError(errorMessage(e));}
  finally{submitting.current=false;setBusy(false);}
 };
 const addPhotos=async(e:React.ChangeEvent<HTMLInputElement>)=>{
  const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';
  if(!files.length||uploadBatch.current)return;
  if(files.length+images.length>photoLimit){setError(t('最多添加 9 张照片。','You can add up to 9 photos.'));return;}
  const batch=new AbortController();
  uploadBatch.current=batch;
  setUploading(true);setError('');
  try{
   const failures:string[]=[];
   for(const file of files){
    if(batch.signal.aborted)return;
    try{const {url}=await upload(file,'public',batch.signal);if(!batch.signal.aborted)setImages(current=>[...current,url]);}
    catch(cause){failures.push(`${file.name} · ${errorMessage(cause)}`);}
   }
   if(!batch.signal.aborted)setError(failures.join('\n'));
  }
  finally{uploadBatch.current=null;if(!batch.signal.aborted)setUploading(false);}
 };
 const cityControl=<div className="story-city-field">
  <span className="story-city-icon"><MapPin size={17} aria-hidden="true"/></span>
  <div><span id={cityFieldId}>{post?t('手记城市','Story city'):t('关于哪个城市','Story location')}</span>
   {fixedCity?<strong className="story-city-value">{cityValue}</strong>:<button type="button" className="story-city-value"
    aria-haspopup="dialog" aria-labelledby={`${cityFieldId} ${cityFieldId}-value`} disabled={busy} onClick={()=>setChoosingCity(true)}>
    <span id={`${cityFieldId}-value`}>{cityValue}</span><ChevronRight size={15} aria-hidden="true"/>
   </button>}
  </div>
 </div>;
 const finishTyping=()=>{
  const field=document.activeElement;
  if(field instanceof HTMLElement&&writing.current?.contains(field))field.blur();
  onFinishTyping.current?.();
 };
 const photos=<section className="story-editor-photos" aria-label={t('手记照片','Story photos')}>
   {images.length>0&&<div className="story-editor-photo-heading"><span>{t('手记照片','Story photos')}</span><span>{images.length} / {photoLimit}</span></div>}
   <div className="story-photo-strip" ref={photoStrip} aria-busy={uploading}>
    {images.map((src,index)=><div key={`${src}:${index}`} className="story-photo-thumb">
     <Cover src={src} alt={t(`照片 ${index+1}`,`Photo ${index+1}`)}/>
     <button className="story-remove-photo" type="button" disabled={busy||uploading} aria-label={t(`移除照片 ${index+1}`,`Remove photo ${index+1}`)} onClick={()=>setImages(current=>current.filter((_,i)=>i!==index))}><X size={15}/></button>
     {index===0?<span className="story-cover-label">{t('封面','Cover')}</span>:<button type="button" className="story-set-cover" disabled={busy||uploading} aria-label={t(`将照片 ${index+1} 设为封面`,`Use photo ${index+1} as cover`)} onClick={()=>setImages(current=>[current[index],...current.filter((_,i)=>i!==index)])}>{t('设为封面','Set cover')}</button>}
    </div>)}
    {images.length<photoLimit&&<button type="button" className="story-add-photo" disabled={busy||uploading} onClick={()=>{finishTyping();fileInput.current?.click();}}>
     <span className="story-add-icon" aria-hidden="true"><ImagePlus size={19}/></span>
     <span className="story-add-photo-label">{uploading?t('上传中…','Uploading…'):t('添加照片','Add photos')}{images.length===0&&<small>{t('最多 9 张，首张为封面','Up to 9. First photo is the cover.')}</small>}</span>
     {images.length===0&&!uploading&&<Plus className="story-add-photo-plus" size={17} aria-hidden="true"/>}
    </button>}
   </div>
   <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={busy||uploading||images.length>=photoLimit} onChange={addPhotos}/>
 </section>;
 const footer=<div className="story-publish-dock" ref={publishDock} inert={keyboardOpen}>
  <div className="story-publish-actions">{cityControl}<Button type="button" busy={busy} disabled={uploading||!cityId||!title.trim()||!body.trim()} onClick={()=>void submit()}>
   {post?t('保存修改','Save changes'):t('发布手记','Publish')}<ArrowRight size={16} aria-hidden="true"/>
  </Button></div>
 </div>;
 const editorTitle=post?t('编辑手记','Edit story'):t('写手记','Write a story');
 const focusWritingField=(event:React.MouseEvent<HTMLDivElement>)=>{
  const next=event.target;
  // Native taps must open the keyboard, including when a dismissed keyboard
  // leaves the field focused. Only assist handoffs within an open keyboard.
  if(!webkitTouch||!keyboardOpen||event.button!==0||next===document.activeElement)return;
  if(!(next instanceof HTMLInputElement||next instanceof HTMLTextAreaElement)||!next.matches(storyWritingFields))return;
  next.focus({preventScroll:true});
 };
 const editor=<div ref={composerLayer} className={`story-window story-composer-layer${inProfile?' profile-story-window':''}`} data-writing={keyboardOpen||undefined}>
 <div className="story-composer-viewport"><Modal title={editorTitle}
  heading={<h2 className="story-writing-heading"><span><PenLine size={16} aria-hidden="true"/></span>{editorTitle}</h2>}
  headerAction={keyboardOpen?<button type="button" className="story-finish-typing" aria-label={t('收起键盘','Dismiss keyboard')}
   onMouseDown={e=>e.preventDefault()} onClick={finishTyping}><Check size={15} aria-hidden="true"/>{t('完成','Done')}</button>:undefined} onClose={requestClose} inert={confirmDiscard||choosingCity} className="story-composer-modal" footer={footer}>
  <div className={`story-editor${post?' is-editing':''}`}>
   {!post&&photos}
   <div className="story-writing" ref={writing} onMouseDown={focusWritingField}>
    {post&&<label className="story-edit-field-label" htmlFor={`${fieldId}-title`}>{t('标题','Title')}</label>}
    <div className="story-writing-title">
     <input id={`${fieldId}-title`} className="story-title-input" aria-label={t('标题','Title')} onFocus={()=>setWritingField('title')} placeholder={t('给手记起个标题','Give your story a title')}
      value={title} onChange={e=>setTitle(e.target.value)} maxLength={160} disabled={busy} required/>
     {/* A native mirror keeps WebKit's title baseline during focus. */}
     <input className="story-writing-preview" readOnly inert aria-hidden="true"/>
    </div>
    {post&&<label className="story-edit-field-label story-edit-body-label" htmlFor={`${fieldId}-body`}>{t('正文','Story')}</label>}
    <div className="story-writing-body">
     <textarea id={`${fieldId}-body`} aria-label={t('正文','Story')} onFocus={()=>setWritingField('body')}
      placeholder={t('写下旅途中想记住的事…','What do you want to remember about this trip?')}
      value={body} onChange={e=>setBody(e.target.value)} rows={6} maxLength={15000} disabled={busy} required/>
     <div className="story-writing-preview" aria-hidden="true"/>
    </div>
    <div className="story-writing-count" aria-hidden={!keyboardOpen}><span>{writingField==='title'?t('标题','Title'):t('正文','Story')}</span>
     {writingField==='title'?title.length:body.length} / {writingField==='title'?'160':'15,000'}</div>
   </div>
   {post&&photos}
   <ErrorBox message={error||(!currentCity?savedCity.error:'')} retry={error?undefined:savedCity.reload}/>
  </div>
 </Modal>
 {confirmDiscard&&<Modal title={t('放弃未保存的更改？','Discard unsaved changes?')} onClose={()=>setConfirmDiscard(false)}>
  <div className="story-discard-actions">
   <Button onClick={()=>setConfirmDiscard(false)}>{t('继续编辑','Keep editing')}</Button>
   <Button kind="danger" onClick={onClose}>{post?t('放弃更改','Discard changes'):t('放弃草稿','Discard draft')}</Button>
  </div>
 </Modal>}
 <SlidePresence>{choosingCity&&<CityPicker mode="single" initialCityId={cityId||post?.cityId||''}
  onClose={()=>setChoosingCity(false)} onConfirm={place=>{setPickedCity(place);setChoosingCity(false);}}/>}</SlidePresence></div></div>;
 return inProfile?editor:createPortal(editor,appViewport.current??document.body);
}

function StoryGallery({images,previews,onOpenPhoto}:{images:string[];previews?: (string|null)[];
 onOpenPhoto:(index:number,trigger:HTMLButtonElement)=>void;
}){
 const {t}=useApp();
 const track=useRef<HTMLDivElement>(null);
 const [active,setActive]=useState(0);
 const [loaded,setLoaded]=useState<ReadonlySet<string>>(()=>new Set());
 const multiple=images.length>1;
 const goTo=(index:number)=>{
  const el=track.current;
  if(el)el.scrollTo({left:Math.max(0,Math.min(images.length-1,index))*el.clientWidth});
 };
 return <div className="story-gallery">
  <div className="story-photo">
   <div className="story-photo-track" ref={track} tabIndex={multiple?0:undefined}
    role="group" aria-label={t('手记照片','Story photos')}
    onScroll={e=>{
     const {scrollLeft,clientWidth}=e.currentTarget;
     if(clientWidth)setActive(Math.max(0,Math.min(images.length-1,Math.round(scrollLeft/clientWidth))));
    }}
    onKeyDown={e=>{
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();goTo(active+(e.key==='ArrowRight'?1:-1));}
    }}>
    {images.map((src,index)=><div key={`${src}:${index}`} className="story-photo-slide">
     {(index===active||loaded.has(src)||loaded.has(images[active])&&Math.abs(index-active)===1)&&<button
      type="button" className="story-photo-original" aria-haspopup="dialog" tabIndex={index===active?0:-1}
      aria-label={t(`查看第 ${index+1} 张手记原图`,`View original story photo ${index+1}`)}
      onClick={event=>onOpenPhoto(index,event.currentTarget)}>
      <Cover src={src} thumbnail={previews?.[index]??undefined} alt={t(`手记照片 ${index+1}`,`Story photo ${index+1}`)}
       loading="eager" fetchPriority={index===active?'high':'low'}
       onLoad={()=>setLoaded(current=>current.has(src)?current:new Set([...current,src]))}/>
     </button>}
    </div>)}
   </div>
   {multiple&&<>
    <span className="story-photo-count" aria-live="polite">{active+1} / {images.length}</span>
    <IconButton className="story-photo-prev" label={t('上一张','Previous photo')} disabled={active===0} onClick={()=>goTo(active-1)}><ChevronLeft size={20}/></IconButton>
    <IconButton className="story-photo-next" label={t('下一张','Next photo')} disabled={active===images.length-1} onClick={()=>goTo(active+1)}><ChevronRight size={20}/></IconButton>
   </>}
  </div>
  {multiple&&<div className="story-photo-dots" aria-hidden="true">{images.map((_,index)=><i key={index} className={index===active?'active':undefined}/>)}</div>}
 </div>;
}

function StoryCommentInput({value,onChange,onSend,keyboardOpen,replying}:{
 value:string;onChange:(value:string)=>void;onSend:()=>void;keyboardOpen:boolean;replying:boolean;
}){
 const {t}=useApp();
 const input=useRef<HTMLInputElement>(null);
 const webkitTouch=!!window.visualViewport&&navigator.maxTouchPoints>0&&CSS.supports('-webkit-touch-callout','none');
 const [phase,setPhase]=useState<'idle'|'opening'|'editing'>('idle');
 const keyboardWasOpen=useRef(false);
 const placeholder=replying?t('写下你的回复…','Write a reply…'):t('说说你的想法…','Add a comment…');
 const label=replying?t('写回复','Write a reply'):t('写评论','Write a comment');
 useLayoutEffect(()=>{
  if(!webkitTouch)return;
  if(!keyboardOpen&&keyboardWasOpen.current&&input.current===document.activeElement){
   // The keyboard dismiss control can leave the native editor focused.
   input.current?.blur();
   setPhase('idle');
  }
  keyboardWasOpen.current=keyboardOpen;
 },[keyboardOpen,webkitTouch]);
 useEffect(()=>{
  if(phase!=='opening')return;
  const viewport=window.visualViewport!;
  // Let the keyboard finish moving before exposing the caret at the footer.
  // A hardware keyboard leaves the viewport at its original size.
  let timer:number;
  const settle=()=>{
   window.clearTimeout(timer);
   timer=window.setTimeout(()=>setPhase('editing'),keyboardOpen?120:800);
  };
  settle();
  viewport.addEventListener('resize',settle);
  viewport.addEventListener('scroll',settle);
  return ()=>{
   window.clearTimeout(timer);
   viewport.removeEventListener('resize',settle);
   viewport.removeEventListener('scroll',settle);
  };
 },[phase,keyboardOpen]);
 const openEditor=()=>{
  const field=input.current;
  if(!field)return;
  const {selectionStart,selectionEnd,selectionDirection}=field;
  flushSync(()=>setPhase('opening'));
  field.focus({preventScroll:true});
  if(selectionStart!==null&&selectionEnd!==null)field.setSelectionRange(selectionStart,selectionEnd,selectionDirection??undefined);
 };
 const showTrigger=webkitTouch&&phase!=='editing';
 return <div className="story-comment-field" data-phase={webkitTouch?phase:undefined}>
  {showTrigger&&<button className="story-comment-trigger" type="button" aria-label={label} onClick={openEditor}
   tabIndex={phase==='idle'?0:-1} aria-hidden={phase==='opening'||undefined}
   data-placeholder={!value||undefined}>{value||placeholder}</button>}
  <input ref={input} aria-label={label} hidden={webkitTouch&&phase==='idle'} value={value}
   onChange={e=>onChange(e.target.value)}
   onBlur={()=>{if(webkitTouch)setPhase('idle');}} enterKeyHint="send" onKeyDown={e=>{
    if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
    if(e.key==='Enter'){e.preventDefault();onSend();}
   }} placeholder={placeholder} maxLength={4000} required/>
 </div>;
}

function StoryDetail({postId,initialPost,onLike,liking,onClose,onPostLoaded,onReload,onPostRemoved,inProfile=false,onOpenProfile,commentId}:{
 postId:string;initialPost?:Post;onLike:(post:Post)=>void;liking:boolean;onClose:()=>void;
 onPostLoaded:(post:Post)=>void;onReload:()=>void;onPostRemoved:()=>void;inProfile?:boolean;onOpenProfile?:(id:string)=>void;commentId?:string;
}){
 const {t,locale,user,requireAuth,openProfile,appViewport,toast}=useApp();
 const path=postPath(postId);
 const details=useLoad(()=>initialPost&&initialPost.editedAt===undefined?Promise.resolve(initialPost):api<Post>(path),[postId,user?.id]);
 useLayoutEffect(()=>{if(details.data)onPostLoaded(details.data);},[details.data,onPostLoaded]);
 const commentsPath=path+'/comments';
 const comments=useLoad(()=>api<PostCommentsPage>(commentsPath+'?replies=1'),[postId,user?.id]);
 const saveCountId=useId(),commentCountId=useId(),commentsHeadingId=useId();
 const [olderComments,setOlderComments]=useState<Page<PostComment>|null>(null);
 const [olderError,setOlderError]=useState(''),[olderBusy,setOlderBusy]=useState(false);
 const olderLoading=useRef(false),savingComment=useRef(false),requests=useCreationRequests();
 const pendingCommentLikes=useRef(new Set<string>());
 const [likingComments,setLikingComments]=useState<string[]>([]);
 const post=details.data??initialPost;
 const [body,setBody]=useState('');
 const [replyDraft,setReplyDraft]=useState<{target:PostComment;body:string}|null>(null);
 const composerField=useRef<HTMLDivElement>(null);
 const commentBody=replyDraft?.body??body;
 const [savingPost,setSavingPost]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[report,setReport]=useState(false);
 const [editing,setEditing]=useState(false),[deleting,setDeleting]=useState<'post'|PostComment|null>(null);
 const [sharing,setSharing]=useState(false);
 const [unavailable,setUnavailable]=useState(false);
 const {puzzle:photoPreview,openPuzzle:openPhoto,closePuzzle:closePhoto}=usePuzzlePhotoPreview(postId);
 const readerLayer=useRef<HTMLDivElement>(null);
 const {keyboardOpen}=useStoryKeyboard(!editing&&!unavailable&&!details.error,{readerLayer:inProfile?readerLayer:undefined});
 const commentsHeading=useRef<HTMLHeadingElement>(null);
 const revealSavedComment=useRef<string>(undefined);
 const revealedNotification=useRef(false);
 useLayoutEffect(()=>{
  if(!commentId||!comments.data||!post||revealedNotification.current)return;
  const section=commentsHeading.current?.parentElement;
  const target=section?.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(commentId)}"]`)??commentsHeading.current;
  if(!target)return;
  revealedNotification.current=true;
  target.scrollIntoView({block:'nearest'});
 },[commentId,comments.data,post]);
 const showComments=()=>{
  const heading=commentsHeading.current;
  const panel=heading?.closest('.modal-body');
  if(!heading||!panel)return;
  heading.focus({preventScroll:true});
  panel.scrollTo({
   top:panel.scrollTop+heading.getBoundingClientRect().top-panel.getBoundingClientRect().top-12,
   behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',
  });
 };
 useLayoutEffect(()=>{
  const id=revealSavedComment.current;
  if(!id||!comments.data)return;
  revealSavedComment.current=undefined;
  commentsHeading.current?.parentElement?.querySelector(`[data-comment-id="${CSS.escape(id)}"]`)?.scrollIntoView({block:'nearest'});
 },[comments.data]);
 const layerClass=`story-window story-reader-layer${inProfile?' profile-story-window':''}`;
 const renderReader=(reader:React.ReactNode)=>inProfile?reader:createPortal(reader,appViewport.current??document.body);
 if(!post||unavailable||details.error)return renderReader(<div ref={readerLayer} className={layerClass}>
  <Modal title={t('旅行手记','Travel story')} back className="story-detail-modal" onClose={()=>{if(unavailable||details.error)onReload();onClose();}}>
   {unavailable?<p>{t('这篇手记已不可见。','This story is no longer available.')}</p>
    :details.error?<ErrorBox message={details.error} retry={details.reload}/>:<Loading/>}
  </Modal>
 </div>);
 const reaction=initialPost??post;
 const canEdit=post.editedAt!==undefined&&post.userId===user?.id;
 const authorName=(author?:User)=>author?.name||t('旅行者','Traveller');
 const olderCursor=olderComments?olderComments.nextCursor:comments.data?.nextCursor;
 const currentIds=new Set(comments.data?.items.map(item=>item.id));
 const visibleComments=comments.error?[]:[
  ...(olderComments?.items.filter(item=>!currentIds.has(item.id))??[]),
  ...(comments.data?.items??[]),
 ];
 const commentTotal=comments.data?.total;
 const commentCount=commentTotal??visibleComments.length;
 const commentLabel=commentCount>99?'99+':`${commentCount}${commentTotal===undefined&&olderCursor?'+':''}`;
 const loadOlder=async()=>{
  if(!olderCursor||olderLoading.current||savingComment.current)return;
  olderLoading.current=true;setOlderBusy(true);setOlderError('');
  try{
   const page=await api<Page<PostComment>>(`${commentsPath}?before=${encodeURIComponent(olderCursor)}`);
   setOlderComments(current=>({...page,items:[...page.items,...(current?.items??[])]}));
  }catch(e){
   setOlderError(errorMessage(e));
   if(isMissing(e))details.reload();
  }finally{olderLoading.current=false;setOlderBusy(false);}
 };
 const removeComment=(id:string)=>{
  const apply=<T extends Page<PostComment>,>(page:T)=>({...page,items:page.items.filter(item=>item.id!==id)});
  setOlderComments(page=>page&&apply(page));
  const removed=visibleComments.some(item=>item.id===id);
  comments.setData(page=>page&&{
   ...apply(page),
   total:removed&&page.total!==undefined?Math.max(0,page.total-1):page.total
  });
 };
 const refreshComments=()=>{setOlderComments(null);setOlderError('');comments.reload();};
 const likeComment=async({id,liked}:PostComment)=>{
  if(pendingCommentLikes.current.has(id)||!requireAuth())return;
  pendingCommentLikes.current.add(id);
  setLikingComments([...pendingCommentLikes.current]);
  try{
   const reaction=await send<{likes:number;liked:boolean}>(`${commentsPath}/${encodeURIComponent(id)}/like`,undefined,liked?'DELETE':'PUT');
   const update=<T extends Page<PostComment>,>(page:T)=>({...page,items:page.items.map(item=>item.id===id
    ?{...item,likes:reaction.likes,liked:reaction.liked}:item)});
   setOlderComments(page=>page&&update(page));
   comments.setData(page=>page&&update(page));
  }catch(e){
   toast(errorMessage(e),'error');
   if(isMissing(e)){refreshComments();details.reload();}
  }finally{pendingCommentLikes.current.delete(id);setLikingComments([...pendingCommentLikes.current]);}
 };
 const startReply=(target:PostComment)=>{
  if(busy||olderLoading.current||!requireAuth())return;
  flushSync(()=>setReplyDraft(current=>current?.target.id===target.id?current:{target,body:''}));
  const trigger=composerField.current?.querySelector<HTMLButtonElement>('.story-comment-trigger:not([aria-hidden])');
  if(trigger)trigger.click();
  else composerField.current?.querySelector('input')?.focus({preventScroll:true});
 };
 const saveComment=async()=>{
  if(!commentBody.trim()||busy||savingComment.current||olderLoading.current||!requireAuth())return;
  savingComment.current=true;setBusy(true);setError('');
  try{
   const parentId=replyDraft?.target.id;
   const endpoint=parentId?`${commentsPath}/${encodeURIComponent(parentId)}/replies`:commentsPath;
   const data={body:commentBody.trim()};
   const request={...data,parentId};
   const saved=await send<PostComment>(endpoint,{...data,requestId:requests.idFor(request)});
   requests.complete(request);
   revealSavedComment.current=saved.id;
   comments.setData(current=>{
    if(!current)return current;
    const exists=current.items.some(item=>item.id===saved.id)||olderComments?.items.some(item=>item.id===saved.id);
    return {...current,items:[...current.items.filter(item=>item.id!==saved.id),saved],
     total:current.total===undefined||exists?current.total:current.total+1};
   });
   if(parentId)setReplyDraft(current=>current?.target.id===parentId&&current.body===commentBody?null:current);
   else setBody(current=>current===commentBody?'':current);
  }catch(e){
   setError(errorMessage(e));
   if(isMissing(e)){details.reload();refreshComments();}
  }finally{savingComment.current=false;setBusy(false);}
 };
 const remove=async()=>{
  if(busy||olderLoading.current||!deleting)return;
  setBusy(true);setError('');
  try{
   await send(deleting==='post'?path:`${commentsPath}/${encodeURIComponent(deleting.id)}`,undefined,'DELETE');
   if(deleting==='post'){onPostRemoved();return;}
   removeComment(deleting.id);
   setReplyDraft(current=>current?.target.id===deleting.id?null:current);
   setDeleting(null);
  }catch(e){
   if(isMissing(e)&&deleting==='post'){setUnavailable(true);setDeleting(null);onReload();}
   else if(isMissing(e)){setDeleting(null);setError(errorMessage(e));refreshComments();details.reload();}
   else setError(errorMessage(e));
  }finally{setBusy(false);}
 };
 const cancelDelete=()=>{
  if(busy)return;
  setDeleting(null);
  setError('');
 };
 const deleteDialog=deleting&&<Modal title={deleting==='post'?t('删除手记？','Delete this story?'):t('删除评论？','Delete this comment?')} onClose={cancelDelete}>
  <div className="form-stack">
   <p>{deleting==='post'?t('删除后，其他人将无法看到这篇手记和它的评论。','This story and its comments will disappear from the community.'):t('删除后，其他人将无法看到这条评论。','This comment will disappear from the community.')}</p>
   <ErrorBox message={error}/>
   <div className="story-actions story-delete-actions"><Button kind="secondary" disabled={busy} onClick={cancelDelete}>{t('取消','Cancel')}</Button><Button kind="danger" busy={busy} onClick={()=>void remove()}>{t('确认删除','Confirm deletion')}</Button></div>
  </div>
 </Modal>;
 const commentComposer=<div className="story-comment-composer">
  <ErrorBox message={deleting?'':error}/>
  {replyDraft&&<div className="story-reply-context">
   <span>{t(`回复 ${authorName(replyDraft.target.author)}`,`Replying to ${authorName(replyDraft.target.author)}`)}</span>
   <IconButton type="button" label={t('取消回复','Cancel reply')} disabled={busy} onClick={()=>setReplyDraft(null)}><X size={16}/></IconButton>
  </div>}
  <div className="story-interactions">
   {comments.data&&!comments.error&&<div className="comment-form" ref={composerField}>
   <StoryCommentInput value={commentBody} onChange={value=>{
    if(replyDraft)setReplyDraft({...replyDraft,body:value});
    else setBody(value);
   }} onSend={()=>void saveComment()} keyboardOpen={keyboardOpen} replying={!!replyDraft}/>
   {commentBody.trim()&&<IconButton type="button" onClick={()=>void saveComment()} disabled={busy||olderBusy} label={t('发送','Send')}><Send size={18}/></IconButton>}
  </div>}
   <button className="story-detail-like" aria-label={t('喜欢','Like')} aria-pressed={!!reaction.liked} disabled={liking||(inProfile&&!!user&&details.loading)} onClick={()=>onLike(reaction)}>
    <Heart size={20} fill={reaction.liked?'currentColor':'none'}/>{reaction.likes}
   </button>
   {post.saved!==undefined&&<button type="button" className="story-detail-save"
    aria-label={post.saved?t('取消收藏','Remove from saved stories'):t('收藏手记','Save story')}
    aria-pressed={post.saved} aria-describedby={post.saves!==undefined?saveCountId:undefined} disabled={savingPost||details.loading} onClick={async()=>{
     if(savingPost||details.loading||!requireAuth())return;
     setSavingPost(true);
     try{
      const {saved,saves}=await send<{saved:boolean;saves?:number}>(path+'/save',undefined,post.saved?'DELETE':'PUT');
      details.setData(current=>({...current??post,saved,saves:saves??(current??post).saves}));
     }catch(e){toast(errorMessage(e),'error');}
     finally{setSavingPost(false);}
    }}>
    <Star size={19} aria-hidden="true" fill={post.saved?'currentColor':'none'}/>
    {post.saves!==undefined&&<span id={saveCountId}>{post.saves}</span>}
   </button>}
   <button type="button" className="story-detail-comments" aria-label={t('评论','Comments')}
    aria-describedby={comments.data&&!comments.error?commentCountId:undefined} onClick={showComments}>
    <MessageCircle size={20} aria-hidden="true"/>
    {comments.data&&!comments.error&&<span id={commentCountId}>{commentLabel}</span>}
   </button>
  </div>
 </div>;
 const url=new URL('/',location.origin);
 url.searchParams.set('story',post.id);
 const share=async()=>{
  if(navigator.share){
   try{await navigator.share({title:post.title,url:url.href});return;}
   catch(error){if(error instanceof Error&&error.name==='AbortError')return;}
  }
  setSharing(true);
 };
 const openAuthorProfile=onOpenProfile??openProfile;
 const authorHeading=<><button className="story-author" onClick={()=>openAuthorProfile(post.userId)}><Avatar src={post.author?.avatar} name={authorName(post.author)}/><span>{authorName(post.author)}</span></button>
  <IconButton label={t('转发手记','Share story')} onClick={()=>void share()}><Forward size={21}/></IconButton></>;
 return <>{renderReader(<div ref={readerLayer} className={layerClass} hidden={editing} data-keyboard-open={keyboardOpen||undefined}><Modal title={post.title} back inert={editing||sharing||!!deleting||!!photoPreview} heading={authorHeading} onClose={onClose}
  className="story-detail-modal" footer={commentComposer}>
   <div className="story-reading">
   {post.images.length>0&&<StoryGallery images={post.images} previews={post.imagePreviews?.details} onOpenPhoto={(index,trigger)=>openPhoto(index,trigger,{
    label:t('手记原图','Original story photos'),title:post.title,description:post.body,
    photos:post.images.map((src,i)=>({src,alt:t(`手记原图 ${i+1}`,`Original story photo ${i+1}`)})),
   })}/>}
   <div className="story-detail-copy">
    <StoryText key={JSON.stringify([post.id, post.title, post.body, locale])} post={post}/>
   <div className="story-detail-byline">
    <time dateTime={post.createdAt}>{formatDate(post.createdAt,locale)}{post.editedAt?' · '+t('已编辑','Edited'):''}</time>
    {canEdit?<div className="story-actions"><Button kind="ghost" disabled={busy||details.loading} onClick={()=>setEditing(true)}>{t('编辑手记','Edit story')}</Button><Button kind="ghost" disabled={busy||details.loading} onClick={()=>{setError('');setDeleting('post');}}>{t('删除手记','Delete story')}</Button></div>
     :<IconButton label={t('举报','Report')} onClick={()=>setReport(true)}><Flag size={16}/></IconButton>}
   </div>
   </div>
   <section className="story-discussion" aria-labelledby={commentsHeadingId}>
   <h3 id={commentsHeadingId} ref={commentsHeading} tabIndex={-1}><MessageCircle size={17} aria-hidden="true"/>{t('评论','Comments')}</h3>
   {comments.loading&&<Loading/>}
   {comments.data&&!comments.error&&!visibleComments.length&&<p className="story-comments-empty">{t('还没有评论','No comments yet')}</p>}
   <ErrorBox message={comments.error} retry={refreshComments}/>
   {olderCursor&&!comments.error&&<Button kind="ghost" busy={olderBusy} disabled={busy} onClick={()=>void loadOlder()}>{t('加载较早的评论','Load earlier comments')}</Button>}
   <ErrorBox message={olderError}/>
   {groupStoryComments(visibleComments).map(({item,parent,indented})=>{
    const authorId=item.author?.id;
    const name=authorName(item.author);
    const avatar=<Avatar src={item.author?.avatar} name={name} size="small"/>;
    return <div className={`comment${indented?' story-thread-reply':''}`} key={item.id} data-comment-id={item.id} data-activity-target={item.id===commentId||undefined}>
     {authorId?<button type="button" className="story-comment-avatar"
      aria-label={t(`查看 ${name} 的主页`,`View ${name}’s profile`)} onClick={()=>openAuthorProfile(authorId)}>{avatar}</button>:
      <span className="story-comment-avatar">{avatar}</span>}
     <div className="story-comment-content">
      <strong>{name}</strong>
      {item.parentId&&<span className="story-reply-to">{parent?t(`回复 ${authorName(parent.author)}`,`Reply to ${authorName(parent.author)}`):t('回复评论','Reply to a comment')}</span>}
      <CommentText postId={post.id} id={item.id} body={item.body}/>
      <div className="story-comment-byline">
       <small>{formatDate(item.createdAt,locale)}{item.editedAt?' · '+t('已编辑','Edited'):''}</small>
       {comments.data?.repliesEnabled&&<button className="story-reply-action" type="button" disabled={busy||olderBusy}
        onClick={()=>startReply(item)}>{t('回复','Reply')}</button>}
      </div>
     </div>
     {item.likes!==undefined&&<button type="button" className="story-comment-like" aria-pressed={!!item.liked}
      aria-label={t(`点赞评论，${item.likes} 个赞`,`Like comment, ${item.likes} likes`)}
      disabled={likingComments.includes(item.id)} onClick={()=>void likeComment(item)}>
      <Heart size={17} aria-hidden="true" fill={item.liked?'currentColor':'none'}/><span>{item.likes}</span>
     </button>}
     {item.editedAt!==undefined&&user&&authorId===user.id&&
      <IconButton className="story-comment-delete" label={t('删除评论','Delete comment')} disabled={busy||olderBusy}
       onClick={()=>{setError('');setDeleting(item);}}><Trash2 size={17} aria-hidden="true"/></IconButton>}
    </div>;
   })}
   </section>
   </div>
   {report&&<ReportDialog targetType="post" targetId={post.id} onClose={()=>setReport(false)}/>}
 </Modal>{deleteDialog}{sharing&&<StoryLinkDialog url={url.href} onClose={()=>setSharing(false)}/>}
 {photoPreview&&<PuzzlePhotoViewer album={photoPreview.album} initialIndex={photoPreview.index} onClose={closePhoto}/>}
 </div>)}
 {editing&&<StoryComposer inProfile={inProfile} post={post} onClose={()=>setEditing(false)} onDone={saved=>{
  details.setData(saved);setEditing(false);
  if(inProfile)onReload();
 }}/>}</>;
}

function StoryLinkDialog({url,onClose}:{url:string;onClose:()=>void}){
 const {t,toast}=useApp();
 const input=useRef<HTMLInputElement>(null);
 const [manual,setManual]=useState(false);
 const copy=async()=>{
  let copied=false;
  if(navigator.clipboard){
   try{await navigator.clipboard.writeText(url);copied=true;}catch{/* Try selection-based copying below. */}
  }
  if(!copied&&input.current){
   input.current.focus({preventScroll:true});
   input.current.select();
   try{copied=document.execCommand('copy');}catch{/* The selected link can still be copied manually. */}
  }
  if(copied){onClose();toast(t('手记链接已复制','Story link copied'),'success',1500);}
  else setManual(true);
 };
 return <Modal title={t('转发手记','Share story')} onClose={onClose} className="story-share-dialog">
  <div className="form-stack"><input aria-label={t('手记链接','Story link')} ref={input} value={url} readOnly onFocus={e=>e.currentTarget.select()}/>
   {manual&&<small role="status">{t('请选择并复制上方的链接','Select and copy the link above.')}</small>}
   <Button onClick={()=>void copy()}>{t('复制链接','Copy link')}</Button>
  </div>
 </Modal>;
}

export function ReportDialog({targetType,targetId,onClose}:{targetType:string;targetId:string;onClose:()=>void}){
 const {t,requireAuth,toast}=useApp();const requests=useCreationRequests();const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');return <Modal keyboardForm title={t('告诉我们发生了什么','Tell us what happened')} onClose={onClose}><form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!requireAuth())return;setBusy(true);try{const payload={targetType,targetId,reason:reason.trim()};await send('/reports',{...payload,requestId:requests.idFor(payload)});requests.complete(payload);toast(t('已提交，平台会查看这条举报','Report submitted for review'));onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('原因和必要说明','Reason and details')}<textarea value={reason} onChange={e=>setReason(e.target.value)} required rows={5}/></label><ErrorBox message={error}/><Button type="submit" busy={busy}>{t('提交举报','Submit report')}</Button></form></Modal>;
}
