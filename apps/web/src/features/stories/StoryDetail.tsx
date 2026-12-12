import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal,flushSync} from 'react-dom';
import {Flag,Forward,Heart,MessageCircle,Send,Star,Trash2,X} from 'lucide-react';
import type {Page,Post,PostComment,PostCommentsPage,User} from '@yotrip/contracts';
import {ApiError,api,send} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useCreationRequests,useLoad} from '../../hooks';
import {formatDate} from '../../i18n';
import {Avatar,Button,ErrorBox,IconButton,Loading,Modal} from '../../ui';
import {ReportDialog} from '../moderation/ReportDialog';
import {PuzzlePhotoViewer,usePuzzlePhotoPreview} from '../profile/PuzzlePhotoViewer';
import {groupStoryComments} from './comment-threads';
import {postPath} from './story-path';
import {StoryComposer} from './StoryComposer';
import {StoryGallery,StoryVideo} from './StoryMedia';
import {CommentText,StoryText} from './StoryText';
import {useStoryKeyboard} from './useStoryKeyboard';

const isMissing=(error:unknown)=>error instanceof ApiError&&error.status===404;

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

export function StoryDetail({postId,initialPost,onLike,liking,onClose,onPostLoaded,onReload,onPostRemoved,inProfile=false,onOpenProfile,commentId,active=true}:{
 postId:string;initialPost?:Post;onLike:(post:Post)=>void;liking:boolean;onClose:()=>void;
 onPostLoaded:(post:Post)=>void;onReload:()=>void;onPostRemoved:()=>void;inProfile?:boolean;onOpenProfile?:(id:string)=>void;commentId?:string;active?:boolean;
}){
 const {safetyEnabled,locale,t,user,requireAuth,openProfile,appViewport,toast}=useApp();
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
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[report,setReport]=useState<{kind:'post'|'comment';id:string}|null>(null);
 const [editing,setEditing]=useState(false),[deleting,setDeleting]=useState<'post'|PostComment|null>(null);
 const [sharing,setSharing]=useState(false);
 const [unavailable,setUnavailable]=useState(false);
 const {puzzle:photoPreview,openPuzzle:openPhoto,closePuzzle:closePhoto}=usePuzzlePhotoPreview(postId);
 const readerLayer=useRef<HTMLDivElement>(null);
 const {keyboardOpen}=useStoryKeyboard(active&&!editing&&!unavailable&&!details.error,{readerLayer:inProfile?readerLayer:undefined});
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
 const editor=editing&&post&&<StoryComposer active={active} inProfile={inProfile} post={post} onClose={()=>setEditing(false)} onDone={saved=>{
  details.setData(saved);setEditing(false);
  if(inProfile||saved.cityId!==post.cityId)onReload();
 }}/>;
 if(!active)return <>{null}{editor}</>;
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
   <span>{t('回复 {0}','Replying to {0}',authorName(replyDraft.target.author))}</span>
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
   {post.mediaHeld?<p role="status">{t('媒体暂未公开，请在设置中查看审核进度。','Media is private. Check review status in Settings.')}</p>:post.video?<StoryVideo key={post.video.id} src={post.video.url} paused={editing}/>:post.images.length>0&&<StoryGallery images={post.images} previews={post.imagePreviews?.details} onOpenPhoto={(index,trigger)=>openPhoto(index,trigger,{
    label:t('手记原图','Original story photos'),title:post.title,description:post.body,
    photos:post.images.map((src,i)=>({src,alt:t('手记原图 {0}','Original story photo {0}',i+1)})),
   })}/>}
   <div className="story-detail-copy">
    <StoryText key={JSON.stringify([post.id, post.title, post.body, locale])} post={post}/>
   <div className="story-detail-byline">
    <time dateTime={post.createdAt}>{formatDate(post.createdAt,locale)}{post.editedAt?' · '+t('已编辑','Edited'):''}</time>
    {canEdit?<div className="story-actions"><Button kind="ghost" disabled={busy||details.loading} onClick={()=>setEditing(true)}>{t('编辑手记','Edit story')}</Button><Button kind="ghost" disabled={busy||details.loading} onClick={()=>{setError('');setDeleting('post');}}>{t('删除手记','Delete story')}</Button></div>
     :<IconButton label={t('举报','Report')} onClick={()=>setReport({kind:'post',id:post.id})}><Flag size={16}/></IconButton>}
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
      aria-label={t('查看 {0} 的主页','View {0}’s profile',name)} onClick={()=>openAuthorProfile(authorId)}>{avatar}</button>:
      <span className="story-comment-avatar">{avatar}</span>}
     <div className="story-comment-content">
      <strong>{name}</strong>
      {item.parentId&&<span className="story-reply-to">{parent?t('回复 {0}','Reply to {0}',authorName(parent.author)):t('回复评论','Reply to a comment')}</span>}
      <CommentText postId={post.id} id={item.id} body={item.body}/>
      <div className="story-comment-byline">
       <small>{formatDate(item.createdAt,locale)}{item.editedAt?' · '+t('已编辑','Edited'):''}</small>
       {safetyEnabled&&(!user||authorId!==user.id)&&<button className="story-reply-action" type="button"
        aria-label={t('举报评论','Report comment')} onClick={()=>setReport({kind:'comment',id:item.id})}><Flag size={14}/></button>}
       {comments.data?.repliesEnabled&&<button className="story-reply-action" type="button" disabled={busy||olderBusy}
        onClick={()=>startReply(item)}>{t('回复','Reply')}</button>}
      </div>
     </div>
     {item.likes!==undefined&&<button type="button" className="story-comment-like" aria-pressed={!!item.liked}
      aria-label={t('点赞评论，{0} 个赞','Like comment, {0} likes',item.likes)}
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
   {report&&<ReportDialog targetType={report.kind} targetId={report.id} onClose={()=>setReport(null)}/>}
 </Modal>{deleteDialog}{sharing&&<StoryLinkDialog url={url.href} onClose={()=>setSharing(false)}/>}
 {photoPreview&&<PuzzlePhotoViewer album={photoPreview.album} initialIndex={photoPreview.index} onClose={closePhoto}/>}
 </div>)}
 {editor}</>;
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
