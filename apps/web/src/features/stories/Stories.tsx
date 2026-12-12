import {placeText} from '@yotrip/contracts';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowRight,ChevronDown,Heart,Layers2,MapPin,PenLine,Search} from 'lucide-react';
import type {Page,Place,Post} from '@yotrip/contracts';
import {api,send} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad} from '../../hooks';
import {Avatar,Button,Cover,Empty,ErrorBox,Loading,PageHeader} from '../../ui';
import {CommunityPlacePicker} from './CommunityPlacePicker';
import {CountryStories,loadCountryStories,type CountryPosition,type StoryPage} from './CountryStories';
import {StoryComposer} from './StoryComposer';
import {StoryDetail} from './StoryDetail';
import {VideoThumbnail} from './StoryMedia';
import {postPath} from './story-path';
import './stories.css';

type StoriesProps={entry?:{place:Place|null;visit:number;fromCityStories:boolean}|null;profileCity?:Place;onClose?:()=>void;userId?:string;initialStory?:Post;active?:boolean;savedJournal?:boolean;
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

export function Stories(props:StoriesProps){
 const {requireAuth}=useApp();
 const [composer,setComposer]=useState<{city?:Place}|null>(null);
 const [revision,setRevision]=useState(0);
 const openComposer=(city?:Place)=>{
  const open=()=>setComposer({city});
  if(requireAuth(open))open();
 };
 // Changing the map destination refreshes the feed without discarding an open draft.
 return <>
  <StoryList key={props.entry?.visit??0} {...props} revision={revision} onCompose={openComposer}/>
  {composer&&<StoryComposer active={props.active??true} city={composer.city} onClose={()=>setComposer(null)}
   onDone={()=>{setComposer(null);setRevision(n=>n+1);}}/>}
 </>;
}

function StoryList({entry,profileCity,onClose,userId,initialStory,active=true,savedJournal=false,profileJournal,revision,onCompose}:
 StoriesProps&{revision:number;onCompose:(city?:Place)=>void}){
 const {t,locale,user}=useApp();
 const community=!onClose&&!userId&&!savedJournal;
 const ownJournal=!!userId&&userId===user?.id;
 const [input,setInput]=useState(''),[query,setQuery]=useState('');
 const [placeFilter,setPlaceFilter]=useState<Place|null>(entry?.place??null);
 const [countryReturn,setCountryReturn]=useState<{place:Place;input:string;query:string;position:CountryPosition}>();
 const [restore,setRestore]=useState<CountryPosition>();
 const [placePickerOpen,setPlacePickerOpen]=useState(false);
 const pickingPlace=community&&active&&placePickerOpen;
 const placeTrigger=useRef<HTMLButtonElement>(null);
 const composing=useRef(false);
 const searchInput=useRef<HTMLInputElement>(null);
 const submitSearch=()=>{
  setRestore(undefined);
  setQuery(input.trim());
  searchInput.current?.blur();
 };
 useLayoutEffect(()=>{
  if(entry)placeTrigger.current?.closest('.tab-panel')?.scrollTo({top:0});
 },[entry]);
 const openComposer=()=>onCompose(entry?.fromCityStories&&entry.place?.id===placeFilter?.id?entry.place??undefined:undefined);
 const composeLabel=t('写手记','Write a story');
 const storyCity=community&&placeFilter?.kind==='city'?placeFilter:profileCity;
 const countryId=community&&placeFilter?.kind==='country'?placeFilter.id:undefined;
 const placeLabel=placeText(placeFilter?.name,locale)??t('全部地点','All places');
 const closePlacePicker=()=>{
  setPlacePickerOpen(false);
  requestAnimationFrame(()=>placeTrigger.current?.focus({preventScroll:true}));
 };
 const openCity=(city:Place,position:CountryPosition)=>{
  if(placeFilter?.kind!=='country')return;
  setCountryReturn({place:placeFilter,query,input,position});
  setRestore(undefined);
  setPlaceFilter(city);
  placeTrigger.current?.closest('.tab-panel')?.scrollTo({top:0});
 };
 const backToCountry=()=>{
  if(!countryReturn)return;
  setPlaceFilter(countryReturn.place);
  setInput(countryReturn.input);
  setQuery(countryReturn.query);
  setRestore(countryReturn.position);
  setCountryReturn(undefined);
 };
 const choosePlace=(place:Place|null)=>{
  if(countryReturn&&place?.id===countryReturn.place.id){
   backToCountry();
   closePlacePicker();
   return;
  }
  if(place?.id!==placeFilter?.id){
   setCountryReturn(undefined);
   setRestore(undefined);
   placeTrigger.current?.closest('.tab-panel')?.scrollTo({top:0});
  }
  setPlaceFilter(place);
  closePlacePicker();
 };
 const title=profileCity?t('{0}的手记','Stories in {0}',placeText(profileCity.name,locale)):profileJournal?t('{0}的手记','{0}’s stories',profileJournal.name):
  savedJournal?t('我收藏的手记','My saved stories'):community?t('社区','Community'):ownJournal?t('我发布的手记','My published stories'):t('旅行手记','Travel journal');
 return <section className={`stories-page paper-page${community?' community-feed':''}${countryReturn?' city-community':''}`} inert={pickingPlace}>
  <PageHeader title={title} back={countryReturn?backToCountry:onClose}
   actions={!savedJournal&&!profileJournal&&!profileCity&&<>
   {community&&<button ref={placeTrigger} className="community-place-trigger" type="button"
    aria-label={t('筛选地点：{0}','Filter by place: {0}',placeLabel)} aria-haspopup="dialog"
    aria-expanded={pickingPlace} onClick={()=>setPlacePickerOpen(true)}>
    <MapPin size={17} aria-hidden="true"/><span>{placeLabel}</span><ChevronDown size={14} aria-hidden="true"/>
   </button>}
   <Button className={community?'story-compose-button':undefined} aria-label={community?composeLabel:undefined} onClick={openComposer}>
    <PenLine size={community?19:17} aria-hidden="true"/>{!community&&composeLabel}
   </Button></>}/>
  {community&&<form role="search" className="community-search" onSubmit={e=>{e.preventDefault();if(!composing.current)submitSearch();}}>
   <input ref={searchInput} type="search" enterKeyHint="search" aria-label={t('搜索社区手记','Search community stories')}
    placeholder={t('搜索手记标题、作者或地区','Search by title, author or place')} maxLength={160} value={input}
    onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}
    onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229))e.preventDefault();}}
    onChange={e=>{setInput(e.target.value);if(!e.target.value.trim()){setRestore(undefined);setQuery('');}}}/>
   <button type="submit" aria-label={t('搜索','Search')}><Search size={19} aria-hidden="true"/></button>
  </form>}
  <StoryFeed key={JSON.stringify([query,storyCity?.id,countryId,userId,initialStory?.id,savedJournal])}
   active={active} query={community?query:''} community={community} ownJournal={ownJournal} savedJournal={savedJournal}
   city={storyCity} countryId={countryId} onCity={openCity} restore={restore} userId={userId} revision={revision} initialStory={initialStory} onClose={onClose} profileJournal={profileJournal}/>
  {pickingPlace&&<CommunityPlacePicker selected={placeFilter} onClose={closePlacePicker} onChoose={choosePlace}/>}
 </section>;
}

function StoryFeed({city,countryId,onCity,restore,userId,community,ownJournal,savedJournal,query,revision,initialStory,onClose,active,profileJournal}:StoriesProps&{city?:Place;countryId?:string;
 onCity:(city:Place,position:CountryPosition)=>void;restore?:CountryPosition;community:boolean;ownJournal:boolean;query:string;revision:number}){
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
 if(countryId)filters.set('countryId',countryId);
 if(userId)filters.set('userId',userId);
 if(query)filters.set('q',query);
 const suffix=filters.toString();
 const countryRequest=useRef<AbortController|null>(null);
 useEffect(()=>()=>countryRequest.current?.abort(),[]);
 const posts=useLoad<StoryPage>(()=>{
  if(!countryId)return api<Page<Post>>(`${feedPath}?${suffix}`);
  countryRequest.current?.abort();
  const request=new AbortController();
  countryRequest.current=request;
  return loadCountryStories(countryId,suffix,request.signal);
 },[feedPath,suffix,user?.id,revision]);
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
 const feed=useRef<HTMLDivElement>(null);
 const wasActive=useRef(active);
 useEffect(()=>{
  if(active&&!wasActive.current&&community&&!query&&!detail&&feed.current?.closest('.tab-panel')?.scrollTop===0)posts.reload();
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
 const renderTile=(post:Post,index:number)=>{
  const author=post.author?.name||t('旅行者','Traveller');
  const priority=active&&!detail&&index<2;
  return <article className={`story-tile${post.images[0]||post.video?'':' story-tile-text'}`} key={post.id}>
   <button className="story-open" aria-label={post.title} aria-description={post.video?t('含视频','Includes a video'):post.images.length>1?t('共 {0} 张照片','{0} photos',post.images.length):undefined} onClick={event=>{
    detailTrigger.current=event.currentTarget;
    setDetail({id:post.id,post});
   }}>
    {post.mediaHeld?<span className="story-card-cover story-card-video">{t('媒体暂未公开','Media is private')}</span>:post.video?
     <VideoThumbnail key={post.video.url} src={post.video.url} className="story-card-cover"/>:post.images[0]&&<span className="story-card-cover"><Cover src={post.images[0]} thumbnail={post.imagePreviews?.cover} alt=""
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
 };
 const visiblePosts=savedJournal?posts.data?.items.filter(post=>post.saved):posts.data?.items;
 return <>
  <div className="story-feed" ref={feed} inert={!!profileJournal&&!!detail}>
   <ErrorBox message={posts.error} retry={posts.reload}/>
   {posts.loading&&!posts.data?<Loading/>:visiblePosts?.length?<section aria-label={savedJournal?t('收藏的手记','Saved stories'):query?t('搜索结果','Search results'):t('最新手记','Latest stories')}>
    {posts.data?.cities?
     <CountryStories cities={posts.data.cities} posts={visiblePosts} renderTile={renderTile} onCity={onCity} restore={restore}/>:
     <div className="story-grid" ref={grid}>{visiblePosts.map(renderTile)}</div>}
   </section>:!posts.loading&&!posts.error&&posts.data&&(!savedJournal||!nextCursor)&&<Empty title={savedJournal?
    t('还没有收藏的手记','No saved stories yet'):query?t('没有找到相关手记','No matching stories'):
    community&&(city||countryId)?t('这个地点还没有手记','No stories for this place yet'):
    profileJournal?t('还没有公开手记','No public stories yet'):ownJournal?t('你还没有发布手记','You haven’t published any stories yet'):t('还没有旅行手记','No travel stories yet')}
    description={savedJournal?t('在手记详情点击五角星，就能在这里找到它。','Tap the star on a story to find it here.'):undefined}/>}
   {nextCursor&&(error?<ErrorBox message={error} retry={()=>void more()}/>:community?
    <div ref={pageEnd} className="story-feed-end"><Loading active={moreBusy} className="story-feed-loading" small/></div>:
    <div className="story-feed-more"><Button kind="secondary" busy={moreBusy} onClick={()=>void more()}>
    {t('加载更多','Load more')}<ArrowRight size={16} aria-hidden="true"/>
   </Button></div>)}
  </div>
  {detail&&<StoryDetail key={`${detail.id}:${user?.id||''}`} active={active} inProfile={!!profileJournal}
   postId={detail.id} initialPost={posts.data?.items.find(item=>item.id===detail.id)??detail.post}
   onOpenProfile={profileJournal?id=>{if(id===userId)closeDetail();else profileJournal.onOpenProfile(id);}:undefined}
   onLike={like} liking={liking.includes(detail.id)} onClose={closeDetail}
   onPostLoaded={syncPost} onReload={posts.reload} onPostRemoved={()=>{closeDetail();posts.reload();}}/>}
 </>;
}
