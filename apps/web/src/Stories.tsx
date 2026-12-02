import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Flag, Heart, ImagePlus, Layers2, MapPin, MessageCircle, PenLine, Send, X } from 'lucide-react';
import type { Page, Place, Post, PostComment, User } from '@yotrip/contracts';
import { ApiError, api, send, upload } from './api';
import { CityPicker } from './CityPicker';
import { useApp } from './context';
import { errorMessage, useCreationRequests, useLoad } from './hooks';
import { Avatar, Button, Cover, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader } from './ui';
import { formatDate } from './i18n';
import { SlidePresence } from './SlidePresence';
import './stories.css';
export function Stories({city,onClose,userId}:{city?:Place;onClose?:()=>void;userId?:string}){
 const {t,user,requireAuth,openProfile,toast}=useApp();const [compose,setCompose]=useState(false);const [detail,setDetail]=useState<Post|null>(null);const [moreBusy,setMoreBusy]=useState(false);const [error,setError]=useState('');
 const suffix=city?`cityId=${encodeURIComponent(city.id)}`:userId?`userId=${encodeURIComponent(userId)}`:'';
 const posts=useLoad(()=>api<Page<Post>>(`/posts?${suffix}`),[suffix,user?.id]);
 const updatePosts=posts.setData;
 const cityId=city?.id;
 const syncPost=useCallback((saved:Post)=>{
  setDetail(current=>current?.id===saved.id?saved:current);
  updatePosts(page=>page&&{...page,items:cityId&&saved.cityId!==cityId
   ?page.items.filter(item=>item.id!==saved.id)
   :page.items.map(item=>item.id===saved.id?saved:item)});
 },[cityId,updatePosts]);
 const pendingLikes=useRef(new Set<string>());
 const [liking,setLiking]=useState<string[]>([]);
 const like=async(post:Post)=>{
  if(!requireAuth(()=>void like(post))||pendingLikes.current.has(post.id))return;
  pendingLikes.current.add(post.id);
  setLiking([...pendingLikes.current]);
  const liked=!post.liked;
  try{
   const result=await send<{liked?:boolean;likes?:number}>(`/posts/${post.id}/like`,undefined,liked?'PUT':'DELETE');
   posts.setData(prev=>prev&&{...prev,items:prev.items.map(item=>item.id===post.id?{...item,
    liked:result.liked??liked,
    likes:result.likes??Math.max(0,item.likes+Number(liked)-Number(!!item.liked)),
   }:item)});
  }catch(e){toast(errorMessage(e),'error');}
  finally{pendingLikes.current.delete(post.id);setLiking([...pendingLikes.current]);}
 };
 const more=async()=>{if(!posts.data?.nextCursor||moreBusy)return;setMoreBusy(true);setError('');try{const r=await api<Page<Post>>(`/posts?${suffix}&cursor=${encodeURIComponent(posts.data.nextCursor)}`);posts.setData(prev=>prev?{...r,items:[...prev.items,...r.items]}:r);}catch(e){setError(errorMessage(e));}finally{setMoreBusy(false);}};
 const openComposer=()=>{if(requireAuth(()=>setCompose(true)))setCompose(true);};
 const writeButton=<Button onClick={openComposer}><PenLine size={17} aria-hidden="true"/>{t('写手记','Write a story')}</Button>;
 const community=!onClose&&!city&&!userId;
 const title=community?t('社区','Community'):city?t(`${city.name.zh}城市手记`,`${city.name.en} stories`):t('旅行手记','Travel journal');
 const grid=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const container=grid.current;
  if(!container||typeof ResizeObserver==='undefined')return;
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
 },[posts.data?.items]);
 return <section className={`stories-page paper-page${community?' community-feed':''}`}>
  <PageHeader title={title} back={onClose} actions={writeButton}/>
  <div className="story-feed">
   <ErrorBox message={posts.error} retry={posts.reload}/>
   {posts.loading&&!posts.data?<Loading/>:posts.data?.items.length?<section aria-label={t('最新手记','Latest stories')}>
    <div className="story-grid" ref={grid}>{posts.data.items.map(post=>{
     const author=post.author?.name||t('旅行者','Traveller');
     return <article className={`story-tile${post.images[0]?'':' story-tile-text'}`} key={post.id}>
      <button className="story-open" aria-label={post.title} aria-description={post.images.length>1?t(`共 ${post.images.length} 张照片`,`${post.images.length} photos`):undefined} onClick={()=>setDetail(post)}>
       {post.images[0]&&<span className="story-card-cover"><Cover src={post.images[0]} alt=""/>
        {post.images.length>1&&<span className="story-album-count" aria-hidden="true"><Layers2 size={13}/>{post.images.length}</span>}
       </span>}
       <span className="story-title">{post.title}</span>
      </button>
      <header className="story-card-byline">
       <button className="story-author" onClick={()=>openProfile(post.userId)}>
        <Avatar src={post.author?.avatar} name={author} size="small"/>
        <span>{author}</span>
       </button>
       <div className="story-meta">
       <button className={post.liked?'liked':''} onClick={()=>void like(post)} disabled={liking.includes(post.id)}
        aria-pressed={!!post.liked} aria-label={t('喜欢','Like')}>
        <Heart size={17} aria-hidden="true" fill={post.liked?'currentColor':'none'}/>{post.likes}
       </button>
       </div>
      </header>
     </article>;
    })}</div>
   </section>:!posts.loading&&!posts.error&&posts.data&&<Empty title={t('还没有旅行手记','No travel stories yet')}/>}
   {posts.data?.nextCursor&&(error?<ErrorBox message={error} retry={()=>void more()}/>:<div className="story-feed-more"><Button kind="secondary" busy={moreBusy} onClick={()=>void more()}>
    {t('加载更多','Load more')}<ArrowRight size={16} aria-hidden="true"/>
   </Button></div>)}
  </div>
  {compose&&<StoryComposer city={city} onClose={()=>setCompose(false)} onDone={()=>{setCompose(false);posts.reload();}}/>}
  {detail&&<StoryDetail key={`${detail.id}:${user?.id||''}`} initialPost={posts.data?.items.find(item=>item.id===detail.id)??detail}
   onLike={like} liking={liking.includes(detail.id)} onClose={()=>setDetail(null)}
   onPostLoaded={syncPost} onReload={posts.reload} onPostRemoved={()=>{setDetail(null);posts.reload();}}/>}
 </section>;
}

const postPath=(id:string)=>`/posts/${encodeURIComponent(id)}`;
const isMissing=(error:unknown)=>error instanceof ApiError&&error.status===404;
const photoLimit=9;

export function StoryComposer({city,post,onClose,onDone}:{city?:Place;post?:Post;onClose:()=>void;onDone:(saved:Post)=>void}){
 const {t,locale}=useApp();
 const cityFieldId=useId();
 const [choosingCity,setChoosingCity]=useState(false);
 const [pickedCity,setPickedCity]=useState<Place>();
 const fixedCity=post?undefined:city;
 const savedCity=useLoad(async()=>post?.cityId?api<Place>(`/places/${encodeURIComponent(post.cityId)}`):undefined,[post?.cityId]);
 const currentCity=pickedCity??fixedCity??savedCity.data;
 const cityId=currentCity?.id??'';
 const cityValue=currentCity?.name[locale]??(post&&savedCity.loading?t('正在加载城市…','Loading city…'):t('选择城市','Choose a city'));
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
 const formId=useId();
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
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();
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
 const saveButton=<Button type="submit" form={formId} busy={busy} disabled={uploading||!cityId||!title.trim()||!body.trim()}>{post?t('保存修改','Save changes'):t('发布手记','Publish story')}<Send size={16}/></Button>;
 return <><Modal title={post?t('编辑手记','Edit story'):t('写手记','Write a story')} onClose={requestClose} inert={confirmDiscard||choosingCity} className="story-composer-modal" footer={saveButton}>
  <form id={formId} className="form-stack story-editor" onSubmit={submit}>
   <section className="story-editor-photos" aria-label={t('手记照片','Story photos')}>
    <div className="story-editor-photo-heading"><span>{t('照片（选填）','Photos (optional)')}</span><span aria-live="polite">{images.length} / {photoLimit}</span></div>
    <div className="story-photo-strip" ref={photoStrip} aria-busy={uploading}>
     {images.map((src,index)=><div key={`${src}:${index}`} className="story-photo-thumb">
      <Cover src={src} alt={t(`照片 ${index+1}`,`Photo ${index+1}`)}/>
      <button className="story-remove-photo" type="button" disabled={busy||uploading} aria-label={t(`移除照片 ${index+1}`,`Remove photo ${index+1}`)} onClick={()=>setImages(current=>current.filter((_,i)=>i!==index))}><X size={14}/></button>
      {index===0?<span className="story-cover-label">{t('封面','Cover')}</span>:<button type="button" className="story-set-cover" disabled={busy||uploading} aria-label={t(`将照片 ${index+1} 设为封面`,`Use photo ${index+1} as cover`)} onClick={()=>setImages(current=>[current[index],...current.filter((_,i)=>i!==index)])}>{t('设为封面','Set cover')}</button>}
     </div>)}
     {images.length<photoLimit&&<button type="button" className="story-add-photo" disabled={busy||uploading} onClick={()=>fileInput.current?.click()}>
      <ImagePlus aria-hidden="true" size={23}/><span>{uploading?t('上传中…','Uploading…'):t('添加照片','Add photos')}</span>
     </button>}
    </div>
    <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={busy||uploading||images.length>=photoLimit} onChange={addPhotos}/>
   </section>
   <label>{t('标题','Title')}<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={160} disabled={busy} required/></label>
   <label>{t('正文','Story')}<textarea value={body} onChange={e=>setBody(e.target.value)} rows={5} maxLength={15000} disabled={busy} required/></label>
   <div className="story-city-field">
    <span id={cityFieldId}>{t('关于哪个城市','Where is this story?')}</span>
    {fixedCity?<div className="story-city-value">{cityValue}</div>:<button type="button" className="story-city-value"
     aria-haspopup="dialog" aria-labelledby={`${cityFieldId} ${cityFieldId}-value`} disabled={busy} onClick={()=>setChoosingCity(true)}>
     <MapPin size={16} aria-hidden="true"/><span id={`${cityFieldId}-value`}>{cityValue}</span><ChevronRight size={18} aria-hidden="true"/>
    </button>}
   </div>
   <ErrorBox message={error||(!currentCity?savedCity.error:'')} retry={error?undefined:savedCity.reload}/>
  </form>
 </Modal>
 {confirmDiscard&&<Modal title={t('放弃未保存的更改？','Discard unsaved changes?')} onClose={()=>setConfirmDiscard(false)}>
  <div className="story-discard-actions">
   <Button onClick={()=>setConfirmDiscard(false)}>{t('继续编辑','Keep editing')}</Button>
   <Button kind="danger" onClick={onClose}>{post?t('放弃更改','Discard changes'):t('放弃草稿','Discard draft')}</Button>
  </div>
 </Modal>}
 <SlidePresence>{choosingCity&&<CityPicker mode="single" initialCityId={cityId||post?.cityId||''}
  onClose={()=>setChoosingCity(false)} onConfirm={place=>{setPickedCity(place);setChoosingCity(false);}}/>}</SlidePresence></>;
}

function StoryGallery({images}:{images:string[]}){
 const {t}=useApp();
 const track=useRef<HTMLDivElement>(null);
 const [active,setActive]=useState(0);
 const [ratio,setRatio]=useState(1);
 const multiple=images.length>1;
 const goTo=(index:number)=>{
  const el=track.current;
  if(el)el.scrollTo({left:Math.max(0,Math.min(images.length-1,index))*el.clientWidth});
 };
 return <div className="story-gallery">
  <div className="story-photo">
   <div className="story-photo-track" ref={track} style={{aspectRatio:ratio}} tabIndex={multiple?0:undefined}
    role="group" aria-label={t('手记照片','Story photos')}
    onScroll={e=>{
     const {scrollLeft,clientWidth}=e.currentTarget;
     if(clientWidth)setActive(Math.max(0,Math.min(images.length-1,Math.round(scrollLeft/clientWidth))));
    }}
    onKeyDown={e=>{
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();goTo(active+(e.key==='ArrowRight'?1:-1));}
    }}>
    {images.map((src,index)=><div key={`${src}:${index}`} className="story-photo-slide" onLoad={index===0?event=>{
     const img=event.target;
     if(img instanceof HTMLImageElement&&img.naturalHeight)setRatio(Math.max(0.75,Math.min(1.91,img.naturalWidth/img.naturalHeight)));
    }:undefined}><Cover src={src} alt={t(`手记照片 ${index+1}`,`Story photo ${index+1}`)}/></div>)}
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

function StoryDetail({initialPost,onLike,liking,onClose,onPostLoaded,onReload,onPostRemoved}:{initialPost:Post;onLike:(post:Post)=>void;liking:boolean;onClose:()=>void;onPostLoaded:(post:Post)=>void;onReload:()=>void;onPostRemoved:()=>void}){
 const {t,locale,user,requireAuth,openProfile}=useApp();
 const path=postPath(initialPost.id);
 const details=useLoad(()=>initialPost.editedAt===undefined?Promise.resolve(initialPost):api<Post>(path),[initialPost.id,user?.id]);
 useLayoutEffect(()=>{if(details.data)onPostLoaded(details.data);},[details.data,onPostLoaded]);
 const commentsPath=path+'/comments';
 const comments=useLoad(()=>api<Page<PostComment>>(commentsPath),[initialPost.id,user?.id]);
 const [olderComments,setOlderComments]=useState<Page<PostComment>|null>(null);
 const [olderError,setOlderError]=useState(''),[olderBusy,setOlderBusy]=useState(false);
 const olderLoading=useRef(false),savingComment=useRef(false),requests=useCreationRequests();
 const post=details.data??initialPost;
 const [body,setBody]=useState(''),[commentDraft,setCommentDraft]=useState<{id:string;body:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[report,setReport]=useState(false);
 const [editing,setEditing]=useState(false),[deleting,setDeleting]=useState<'post'|PostComment|null>(null);
 const [unavailable,setUnavailable]=useState(false);
 const commentsHeading=useRef<HTMLHeadingElement>(null);
 const revealSavedComment=useRef(false);
 const showComments=()=>{
  const heading=commentsHeading.current;
  const panel=heading?.closest('.modal-body');
  if(!heading||!panel)return;
  heading.focus({preventScroll:true});
  panel.scrollTop+=heading.getBoundingClientRect().top-panel.getBoundingClientRect().top-12;
 };
 useLayoutEffect(()=>{
  if(!revealSavedComment.current||!comments.data)return;
  revealSavedComment.current=false;
  const scrollPanel=commentsHeading.current?.closest('.modal-body');
  if(scrollPanel)scrollPanel.scrollTop=scrollPanel.scrollHeight;
 },[comments.data]);
 const canEdit=post.editedAt!==undefined&&post.userId===user?.id;
 const authorName=(author?:User)=>author?.name||t('旅行者','Traveller');
 const commentPath=(item:{id:string})=>path+'/comments/'+encodeURIComponent(item.id);
 const olderCursor=olderComments?olderComments.nextCursor:comments.data?.nextCursor;
 const currentIds=new Set(comments.data?.items.map(item=>item.id));
 const visibleComments=comments.error?[]:[
  ...(olderComments?.items.filter(item=>!currentIds.has(item.id))??[]),
  ...(comments.data?.items??[]),
 ];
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
 const updateComment=(id:string,saved?:PostComment)=>{
  const apply=(page:Page<PostComment>)=>({...page,items:saved?
   page.items.map(item=>item.id===id?saved:item):page.items.filter(item=>item.id!==id)});
  setOlderComments(page=>page&&apply(page));
  comments.setData(page=>page&&apply(page));
 };
 const refreshComments=()=>{setOlderComments(null);setOlderError('');comments.reload();};
 const saveComment=async(e:React.FormEvent)=>{
  e.preventDefault();
  if(busy||savingComment.current||olderLoading.current||!requireAuth())return;
  savingComment.current=true;setBusy(true);setError('');
  try{
   if(commentDraft){
    const saved=await send<PostComment>(commentPath(commentDraft),{body:commentDraft.body},'PATCH');
    updateComment(saved.id,saved);
    setCommentDraft(null);
   }else{
    const data={body:body.trim()};
    const saved=await send<PostComment>(commentsPath,{...data,requestId:requests.idFor(data)});
    requests.complete(data);
    revealSavedComment.current=true;
    comments.setData(current=>current&&{...current,items:[...current.items.filter(item=>item.id!==saved.id),saved]});
    setBody('');
   }
  }catch(e){
   setError(errorMessage(e));
   if(isMissing(e)){setCommentDraft(null);details.reload();refreshComments();}
  }finally{savingComment.current=false;setBusy(false);}
 };
 const remove=async()=>{
  if(busy||olderLoading.current||!deleting)return;
  setBusy(true);setError('');
  try{
   await send(deleting==='post'?path:commentPath(deleting),undefined,'DELETE');
   if(deleting==='post'){onPostRemoved();return;}
   updateComment(deleting.id);
   if(commentDraft?.id===deleting.id)setCommentDraft(null);
   setDeleting(null);
  }catch(e){
   if(isMissing(e)&&deleting==='post'){setUnavailable(true);setDeleting(null);onReload();}
   else if(isMissing(e)){setDeleting(null);setError(errorMessage(e));refreshComments();details.reload();}
   else setError(errorMessage(e));
  }finally{setBusy(false);}
 };
 if(editing)return <StoryComposer post={post} onClose={()=>setEditing(false)} onDone={saved=>{
  details.setData(saved);setEditing(false);
 }}/>;
 if(deleting)return <Modal title={deleting==='post'?t('删除手记？','Delete this story?'):t('删除评论？','Delete this comment?')} onClose={()=>{if(!busy){setDeleting(null);setError('');}}}>
  <div className="form-stack">
   <p>{deleting==='post'?t('删除后，其他人将无法看到这篇手记和它的评论。','This story and its comments will disappear from the community.'):t('删除后，其他人将无法看到这条评论。','This comment will disappear from the community.')}</p>
   <ErrorBox message={error}/>
   <div className="story-actions"><Button kind="secondary" disabled={busy} onClick={()=>{setDeleting(null);setError('');}}>{t('取消','Cancel')}</Button><Button kind="danger" busy={busy} onClick={()=>void remove()}>{t('确认删除','Confirm deletion')}</Button></div>
  </div>
 </Modal>;
 if(unavailable||details.error)return <Modal title={t('旅行手记','Travel story')} onClose={()=>{onReload();onClose();}}>
  {unavailable
   ?<p>{t('这篇手记已不可见。','This story is no longer available.')}</p>
   :<ErrorBox message={details.error} retry={details.reload}/>}
 </Modal>;
 const commentComposer=!commentDraft&&<div className="story-comment-composer">
  <ErrorBox message={error}/>
  <div className="story-interactions">
   {comments.data&&!comments.error&&<form className="comment-form" onSubmit={saveComment}>
   <input aria-label={t('写评论','Write a comment')} value={body} onChange={e=>setBody(e.target.value)} placeholder={t('说说你的想法…','Add a comment…')} maxLength={4000} required/>
   {body.trim()&&<IconButton type="submit" disabled={busy||olderBusy} label={t('发送','Send')}><Send size={18}/></IconButton>}
  </form>}
   <button className="story-detail-like" aria-label={t('喜欢','Like')} aria-pressed={!!initialPost.liked} disabled={liking} onClick={()=>onLike(initialPost)}>
    <Heart size={20} fill={initialPost.liked?'currentColor':'none'}/>{initialPost.likes}
   </button>
   <IconButton label={t('评论','Comments')} onClick={showComments}><MessageCircle size={20}/></IconButton>
  </div>
 </div>;
 const authorHeading=<button className="story-author" onClick={()=>openProfile(post.userId)}><Avatar src={post.author?.avatar} name={authorName(post.author)}/><span>{authorName(post.author)}</span></button>;
 return <Modal title={post.title} back heading={authorHeading} onClose={onClose} className="story-detail-modal"
  footer={details.loading&&initialPost.editedAt!==undefined?undefined:commentComposer}>
  {details.loading&&initialPost.editedAt!==undefined?<Loading/>:<>
   <div className="story-reading">
   {post.images.length>0&&<StoryGallery images={post.images}/>}
   <div className="story-detail-copy">
    <h2>{post.title}</h2>
    <p className="story-body preserve-lines">{post.body}</p>
   <div className="story-detail-byline">
    <time dateTime={post.createdAt}>{formatDate(post.createdAt,locale)}{post.editedAt?' · '+t('已编辑','Edited'):''}</time>
    {canEdit?<div className="story-actions"><Button kind="ghost" disabled={busy} onClick={()=>setEditing(true)}>{t('编辑手记','Edit story')}</Button><Button kind="ghost" disabled={busy} onClick={()=>{setError('');setDeleting('post');}}>{t('删除手记','Delete story')}</Button></div>
     :<IconButton label={t('举报','Report')} onClick={()=>setReport(true)}><Flag size={16}/></IconButton>}
   </div>
   </div>
   <section className="story-discussion" aria-labelledby="story-comments-heading">
   <h3 id="story-comments-heading" ref={commentsHeading} tabIndex={-1}><MessageCircle size={17} aria-hidden="true"/>{t('评论','Comments')}</h3>
   {comments.loading&&<Loading/>}
   {comments.data&&!comments.error&&!visibleComments.length&&<p className="story-comments-empty">{t('还没有评论','No comments yet')}</p>}
   <ErrorBox message={comments.error} retry={refreshComments}/>
   {olderCursor&&!comments.error&&<Button kind="ghost" busy={olderBusy} disabled={busy} onClick={()=>void loadOlder()}>{t('加载较早的评论','Load earlier comments')}</Button>}
   <ErrorBox message={olderError}/>
   {visibleComments.map(item=><div className="comment" key={item.id}>
    <Avatar src={item.author?.avatar} name={authorName(item.author)} size="small"/>
    <div className="story-comment-content">
     <strong>{authorName(item.author)}</strong>
     {commentDraft?.id===item.id?<form className="form-stack" onSubmit={saveComment}>
      <label>{t('编辑评论','Edit comment')}<textarea value={commentDraft.body} onChange={e=>setCommentDraft({...commentDraft,body:e.target.value})} maxLength={4000} rows={2} required/></label>
      <div className="story-actions"><Button type="button" kind="secondary" disabled={busy} onClick={()=>{setCommentDraft(null);setError('');}}>{t('取消','Cancel')}</Button><Button type="submit" busy={busy} disabled={olderBusy}>{t('保存评论','Save comment')}</Button></div>
      <ErrorBox message={error}/>
     </form>:<p className="preserve-lines">{item.body}</p>}
     <small>{formatDate(item.createdAt,locale)}{item.editedAt?' · '+t('已编辑','Edited'):''}</small>
     {item.editedAt!==undefined&&user&&item.author?.id===user.id&&commentDraft?.id!==item.id&&<div className="story-actions">
      <Button kind="ghost" disabled={busy||olderBusy} onClick={()=>{setError('');setCommentDraft({id:item.id,body:item.body});}}>{t('编辑评论','Edit comment')}</Button>
      <Button kind="ghost" disabled={busy||olderBusy} onClick={()=>{setError('');setDeleting(item);}}>{t('删除评论','Delete comment')}</Button>
     </div>}
    </div>
   </div>)}
   </section>
   </div>
   {report&&<ReportDialog targetType="post" targetId={post.id} onClose={()=>setReport(false)}/>}
  </>}
 </Modal>;
}

export function ReportDialog({targetType,targetId,onClose}:{targetType:string;targetId:string;onClose:()=>void}){
 const {t,requireAuth,toast}=useApp();const requests=useCreationRequests();const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');return <Modal title={t('告诉我们发生了什么','Tell us what happened')} onClose={onClose}><form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!requireAuth())return;setBusy(true);try{const payload={targetType,targetId,reason:reason.trim()};await send('/reports',{...payload,requestId:requests.idFor(payload)});requests.complete(payload);toast(t('已提交，平台会查看这条举报','Report submitted for review'));onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('原因和必要说明','Reason and details')}<textarea value={reason} onChange={e=>setReason(e.target.value)} required rows={5}/></label><ErrorBox message={error}/><Button type="submit" busy={busy}>{t('提交举报','Submit report')}</Button></form></Modal>;
}
