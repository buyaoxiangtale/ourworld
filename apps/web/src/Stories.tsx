import { useRef, useState } from 'react';
import { ArrowRight, Flag, Heart, ImagePlus, MessageCircle, Plus, Send } from 'lucide-react';
import type { Page, Place, Post, PostComment, User } from '@yotrip/contracts';
import { ApiError, api, send, upload } from './api';
import { useApp } from './context';
import { errorMessage, useCreationRequests, useLoad } from './hooks';
import { Avatar, Button, Cover, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader } from './ui';
import { formatDate } from './i18n';
export function Stories({city,onClose,userId}:{city?:Place;onClose?:()=>void;userId?:string}){
 const {t,user,requireAuth,openProfile,toast}=useApp();const [compose,setCompose]=useState(false);const [detail,setDetail]=useState<Post|null>(null);const [moreBusy,setMoreBusy]=useState(false);const [error,setError]=useState('');
 const suffix=city?`cityId=${encodeURIComponent(city.id)}`:userId?`userId=${encodeURIComponent(userId)}`:'';
 const posts=useLoad(()=>api<Page<Post>>(`/posts?${suffix}`),[suffix,user?.id]);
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
  }catch(e){toast(errorMessage(e));}
  finally{pendingLikes.current.delete(post.id);setLiking([...pendingLikes.current]);}
 };
 const more=async()=>{if(!posts.data?.nextCursor||moreBusy)return;setMoreBusy(true);try{const r=await api<Page<Post>>(`/posts?${suffix}&cursor=${encodeURIComponent(posts.data.nextCursor)}`);posts.setData(prev=>prev?{...r,items:[...prev.items,...r.items]}:r);}catch(e){setError(errorMessage(e));}finally{setMoreBusy(false);}};
 return <section className="stories-page paper-page"><PageHeader title={city?t(`${city.name.zh}的故事`,`${city.name.en} stories`):onClose?t('旅行手记','Travel journal'):t('社区','Community')} eyebrow={t('小故事，大世界','SMALL STORIES, BIG WORLD')} back={onClose} actions={<IconButton label={t('发布','Write a story')} onClick={()=>{if(requireAuth(()=>setCompose(true)))setCompose(true);}}><Plus size={22}/></IconButton>}/><p className="page-lede">{t('把一个地方，讲给另一个人听。','A little piece of a place, told by its people.')}</p><ErrorBox message={posts.error||error} retry={posts.reload}/>{posts.loading&&!posts.data?<Loading/>:posts.data?.items.length?<div className="story-grid">{posts.data.items.map(post=><article className="story-tile" key={post.id}><button className="story-cover-button" onClick={()=>setDetail(post)}><Cover src={post.images[0]} alt={post.title}/></button><button className="story-title" onClick={()=>setDetail(post)}>{post.title}</button><p>{post.body.slice(0,100)}</p><div className="story-meta"><button className="story-author" onClick={()=>openProfile(post.userId)}><Avatar src={post.author?.avatar} name={post.author?.name||'Traveller'} size="small"/><span>{post.author?.name||t('旅行者','Traveller')}</span></button><button className={post.liked?'liked':''} onClick={()=>void like(post)} disabled={liking.includes(post.id)} aria-pressed={!!post.liked} aria-label={t('喜欢','Like')}><Heart size={16} fill={post.liked?'currentColor':'none'}/>{post.likes}</button></div></article>)}</div>:<Empty title={t('第一篇故事，留给你','The first story could be yours')} description={t('分享一段经历，或者一个喜欢的角落。','Share an experience or a favourite little corner.')} action={<Button onClick={()=>{if(requireAuth(()=>setCompose(true)))setCompose(true);}}>{t('写一篇手记','Write a story')}<ArrowRight size={16}/></Button>}/>} {posts.data?.nextCursor&&<Button kind="secondary" busy={moreBusy} onClick={()=>void more()}>{t('继续阅读','Read a little more')}</Button>}{compose&&<StoryComposer city={city} onClose={()=>setCompose(false)} onDone={()=>{setCompose(false);posts.reload();}}/>}{detail&&<StoryDetail key={`${detail.id}:${user?.id||''}`} initialPost={detail} onClose={()=>setDetail(null)}
  onPostChanged={()=>posts.reload()} onPostRemoved={()=>{setDetail(null);posts.reload();}}/>}</section>;
}

const postPath=(id:string)=>`/posts/${encodeURIComponent(id)}`;
const isMissing=(error:unknown)=>error instanceof ApiError&&error.status===404;

export function StoryComposer({city,post,onClose,onDone}:{city?:Place;post?:Post;onClose:()=>void;onDone:(saved:Post)=>void}){
 const {t,locale}=useApp();
 const cities=useLoad(async()=>city&&!post?[city]:(await api<{items:Place[]}>('/places?kind=city')).items,[city?.id,post?.id]);
 const [cityId,setCityId]=useState(post?.cityId??city?.id??'');
 const [title,setTitle]=useState(post?.title??''),[body,setBody]=useState(post?.body??'');
 const [images,setImages]=useState<string[]>(post?.images??[]);
 const [busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState('');
 const requests=useCreationRequests(),submitting=useRef(false);
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();
  if(submitting.current||uploading)return;
  submitting.current=true;setBusy(true);setError('');
  const data={cityId,title:title.trim(),body:body.trim(),images};
  try{
   const changed=post?{
    ...(cityId!==post.cityId?{cityId}:{}),
    ...(title.trim()!==post.title?{title}:{}),
    ...(body.trim()!==post.body?{body}:{}),
    ...(images!==post.images?{images}:{}),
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
  if(!files.length)return;
  if(files.length+images.length>9){setError(t('最多添加 9 张照片。','You can add up to 9 photos.'));return;}
  setUploading(true);setError('');
  try{for(const file of files){const {url}=await upload(file);setImages(current=>[...current,url]);}}
  catch(e){setError(errorMessage(e));}
  finally{setUploading(false);}
 };
 return <Modal title={post?t('编辑手记','Edit story'):t('写一篇旅行手记','A page from your journal')} onClose={onClose}>
  <form className="form-stack" onSubmit={submit}>
   <label>{t('关于哪个城市','Where is this story?')}<select value={cityId} onChange={e=>setCityId(e.target.value)} required>
    <option value="">{t('选择城市','Choose a city')}</option>
    {cities.data?.map(p=><option key={p.id} value={p.id}>{p.name[locale]}</option>)}
   </select></label>
   <label>{t('标题','Title')}<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={160} required/></label>
   <label>{t('正文','Story')}<textarea value={body} onChange={e=>setBody(e.target.value)} rows={6} maxLength={15000} required/></label>
   <div className="upload-thumbs">{images.map((src,i)=><button key={`${src}:${i}`} type="button" disabled={busy||uploading} onClick={()=>setImages(current=>current.filter((_,j)=>i!==j))}
    aria-label={t(`移除照片 ${i+1}`,`Remove photo ${i+1}`)}><Cover src={src} alt=""/></button>)}</div>
   <label className="upload-button"><ImagePlus size={18}/>{uploading?t('上传中…','Uploading…'):t('添加照片','Add photos')}
    <input type="file" accept="image/*" multiple disabled={busy||uploading||images.length>=9} onChange={addPhotos}/>
   </label>
   <ErrorBox message={error||cities.error} retry={error?undefined:cities.reload}/>
   <Button type="submit" busy={busy} disabled={uploading||(!cities.data&&!!post)}>{post?t('保存修改','Save changes'):t('发布手记','Publish story')}<Send size={18}/></Button>
  </form>
 </Modal>;
}

function StoryDetail({initialPost,onClose,onPostChanged,onPostRemoved}:{initialPost:Post;onClose:()=>void;onPostChanged:()=>void;onPostRemoved:()=>void}){
 const {t,locale,user,requireAuth,openProfile}=useApp();
 const path=postPath(initialPost.id);
 const details=useLoad(()=>initialPost.editedAt===undefined?Promise.resolve(initialPost):api<Post>(path),[initialPost.id,user?.id]);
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
   if(isMissing(e)&&deleting==='post'){setUnavailable(true);setDeleting(null);onPostChanged();}
   else if(isMissing(e)){setDeleting(null);setError(errorMessage(e));refreshComments();details.reload();}
   else setError(errorMessage(e));
  }finally{setBusy(false);}
 };
 if(editing)return <StoryComposer post={post} onClose={()=>setEditing(false)} onDone={saved=>{
  details.setData(saved);setEditing(false);onPostChanged();
 }}/>;
 if(deleting)return <Modal title={deleting==='post'?t('删除手记？','Delete this story?'):t('删除评论？','Delete this comment?')} onClose={()=>{if(!busy){setDeleting(null);setError('');}}}>
  <div className="form-stack">
   <p>{deleting==='post'?t('删除后，其他人将无法看到这篇手记和它的评论。','This story and its comments will disappear from the community.'):t('删除后，其他人将无法看到这条评论。','This comment will disappear from the community.')}</p>
   <ErrorBox message={error}/>
   <div className="story-actions"><Button kind="secondary" disabled={busy} onClick={()=>{setDeleting(null);setError('');}}>{t('取消','Cancel')}</Button><Button kind="danger" busy={busy} onClick={()=>void remove()}>{t('确认删除','Confirm deletion')}</Button></div>
  </div>
 </Modal>;
 if(unavailable||details.error)return <Modal title={t('旅行手记','Travel story')} onClose={()=>{onPostChanged();onClose();}}>
  {unavailable
   ?<p>{t('这篇手记已不可见。','This story is no longer available.')}</p>
   :<ErrorBox message={details.error} retry={details.reload}/>}
 </Modal>;
 return <Modal title={post.title} onClose={onClose} wide>
  {details.loading&&initialPost.editedAt!==undefined?<Loading/>:<>
   <div className="story-detail-images">{post.images.map((src,i)=><Cover key={`${src}:${i}`} src={src} alt={`${post.title} ${i+1}`}/>)}</div>
   <div className="story-detail-author">
    <button className="story-author" onClick={()=>openProfile(post.userId)}><Avatar src={post.author?.avatar} name={authorName(post.author)}/><span>{authorName(post.author)}<small>{formatDate(post.createdAt,locale)}{post.editedAt?' · '+t('已编辑','Edited'):''}</small></span></button>
    {canEdit?<div className="story-actions"><Button kind="ghost" disabled={busy} onClick={()=>setEditing(true)}>{t('编辑手记','Edit story')}</Button><Button kind="ghost" disabled={busy} onClick={()=>{setError('');setDeleting('post');}}>{t('删除手记','Delete story')}</Button></div>
     :<IconButton label={t('举报','Report')} onClick={()=>setReport(true)}><Flag size={16}/></IconButton>}
   </div>
   <p className="preserve-lines">{post.body}</p>
   <div className="section-heading"><h3><MessageCircle size={17}/>{t('聊聊这个故事','A conversation about this story')}</h3></div>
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
   {!commentDraft&&comments.data&&!comments.error&&<form className="comment-form" onSubmit={saveComment}>
    <input value={body} onChange={e=>setBody(e.target.value)} placeholder={t('留下一句话…','Leave a little note…')} maxLength={4000} required/>
    <IconButton type="submit" disabled={busy||olderBusy} label={t('发送','Send')}><Send size={18}/></IconButton>
   </form>}
   {!commentDraft&&<ErrorBox message={error}/>}
   {report&&<ReportDialog targetType="post" targetId={post.id} onClose={()=>setReport(false)}/>}
  </>}
 </Modal>;
}

export function ReportDialog({targetType,targetId,onClose}:{targetType:string;targetId:string;onClose:()=>void}){
 const {t,requireAuth,toast}=useApp();const requests=useCreationRequests();const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');return <Modal title={t('告诉我们发生了什么','Tell us what happened')} onClose={onClose}><form className="form-stack" onSubmit={async e=>{e.preventDefault();if(!requireAuth())return;setBusy(true);try{const payload={targetType,targetId,reason:reason.trim()};await send('/reports',{...payload,requestId:requests.idFor(payload)});requests.complete(payload);toast(t('已提交，平台会查看这条举报','Report submitted for review'));onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><label>{t('原因和必要说明','Reason and details')}<textarea value={reason} onChange={e=>setReason(e.target.value)} required rows={5}/></label><ErrorBox message={error}/><Button type="submit" busy={busy}>{t('提交举报','Submit report')}</Button></form></Modal>;
}
