import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ChevronRight,Heart,MessagesSquare,UsersRound} from 'lucide-react';
import {ACTIVITY_CATEGORIES,type ActivityCategory,type ActivityCounts,type ActivityItem,type Page} from '@yotrip/contracts';
import {API_BASE,ApiError,api,send} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad,useRealtime} from '../../hooks';
import {formatDate} from '../../i18n';
import {Avatar,Button,Cover,Empty,ErrorBox,Loading} from '../../ui';
import './activity-inbox.css';

const categories={
 reactions:{icon:Heart,label:['赞和收藏','Likes & saves'],empty:['还没有收到赞或收藏','No likes or saves yet']},
 comments:{icon:MessagesSquare,label:['互动评论','Comment activity'],empty:['还没有收到评论','No comments yet']},
 friends:{icon:UsersRound,label:['我的挚友','My friends']},
} as const;
export type InboxSection=ActivityCategory|'friends';
const sections=[...ACTIVITY_CATEGORIES,'friends'] as const;

function activityCoverThumbnail(src:string){
 try{
  const api=new URL(API_BASE,location.href);
  const image=new URL(src,location.href);
  if(image.origin!==api.origin||image.search||image.hash||!image.pathname.startsWith(`${api.pathname}/`))return;
  const path=image.pathname.slice(api.pathname.length);
  if(/^\/(?:media|uploads)\/[a-f0-9-]{36}$/i.test(path))return `${image.href}?preview=cover`;
 }catch{/* Legacy image links can be invalid. */}
}

export function ActivityCategories({current,counts,friendsEnabled,select}:{current:InboxSection|null;counts?:ActivityCounts;friendsEnabled:boolean;select:(category:InboxSection)=>void}){
 const {t}=useApp();
 return <div className="message-categories" data-friends={friendsEnabled||undefined} role="group" aria-label={t('消息分类','Message categories')}>
  {(friendsEnabled?sections:ACTIVITY_CATEGORIES).map(category=>{
   const {icon:Icon,label}=categories[category];
   const count=category==='friends'?0:counts?.[category]??0;
   return <button key={category} type="button" className={`message-category ${category}`} aria-pressed={current===category}
    aria-label={count?t(`${label[0]}，${count} 条未读`,`${label[1]}, ${count} unread`):t(label[0],label[1])} onClick={()=>select(category)}>
    <span className="message-category-icon"><Icon size={20} strokeWidth={1.8} aria-hidden="true"/>
     {count>0&&<span className="message-category-count" aria-hidden="true">{count>99?'99+':count}</span>}
    </span>
    <span>{t(label[0],label[1])}</span>
   </button>;
  })}
 </div>;
}

export function ActivityInbox({category,visible,onBack,onRead,onOpenStory}:{category:ActivityCategory;visible:boolean;onBack:()=>void;onRead:()=>void;onOpenStory:(item:ActivityItem)=>void}){
 const {t,locale,openProfile}=useApp();
 const [pages,setPages]=useState(1);
 const [readError,setReadError]=useState('');
 const [readRetry,setReadRetry]=useState(0);
 const pending=useRef(new Set<string>());
 const feed=useLoad(async()=>{
  const items:ActivityItem[]=[];
  let nextCursor:string|null=null;
  for(let page=0;page<pages;page++){
   const params=new URLSearchParams({category});
   if(nextCursor)params.set('before',nextCursor);
   const result=await api<Page<ActivityItem>>('/activity?'+params).catch(error=>{
    if(error instanceof ApiError&&error.status===404)throw new Error(t('互动通知暂不可用','Activity notifications are temporarily unavailable'));
    throw error;
   });
   items.push(...result.items.filter(item=>category==='comments'?item.kind==='comment':item.kind==='like'||item.kind==='save'));
   nextCursor=result.nextCursor;
   if(!nextCursor)break;
  }
  return {items,nextCursor};
 },[pages,visible]);
 useRealtime(event=>{
  if(event.event==='activity.changed'||event.event==='auth.ready')feed.reload();
 });
 useEffect(()=>{
  if(!visible||feed.loading||feed.error)return;
  const ids=(feed.data?.items??[]).filter(item=>item.unread&&!pending.current.has(item.id)).slice(0,100).map(item=>item.id);
  if(!ids.length)return;
  ids.forEach(id=>pending.current.add(id));
  const acknowledged=new Set(ids);
  void send('/activity/read',{ids},'PUT').then(()=>{
   setReadError('');
   feed.setData(current=>current&&({...current,items:current.items.map(item=>acknowledged.has(item.id)?{...item,unread:false}:item)}));
   onRead();
  },error=>setReadError(errorMessage(error))).finally(()=>ids.forEach(id=>pending.current.delete(id)));
 },[visible,feed.loading,feed.error,feed.data,readRetry]);
 const {label:[zh,en],empty:[emptyZh,emptyEn]}=categories[category];
 return <section className={`message-activity message-activity-${category}`} aria-label={t(zh,en)}>
  <div className="message-activity-heading">
   <h2>{t(zh,en)}</h2>
   <Button kind="ghost" onClick={onBack}><ArrowLeft size={15} aria-hidden="true"/>{t('返回会话','Back to chats')}</Button>
  </div>
  <div className="message-activity-content">
   <ErrorBox message={feed.error} retry={feed.reload}/>
   <ErrorBox message={readError} retry={()=>setReadRetry(retry=>retry+1)}/>
   {feed.loading&&!feed.data?<Loading/>:feed.data?.items.length?<ul className="message-activity-list">
    {feed.data.items.map((item,index)=>{
     const action=item.kind==='like'?item.comment?t('赞了你的评论','Liked your comment'):t('赞了你的手记','Liked your story'):
      item.kind==='save'?t('收藏了你的手记','Saved your story'):
      item.comment?.parentId?t('回复了你的评论','Replied to your comment'):t('评论了你的手记','Commented on your story');
     return <li key={item.id} className="message-activity-row">
      <button type="button" className="message-activity-avatar" aria-label={t(`查看 ${item.actor.name} 的主页`,`View ${item.actor.name}’s profile`)}
       onClick={()=>openProfile(item.actor.id)}><Avatar src={item.actor.avatar} name={item.actor.name}/></button>
      <button type="button" className="message-activity-action" onClick={()=>item.post?onOpenStory(item):openProfile(item.actor.id)}>
       <span className="message-activity-copy"><strong>{item.actor.name}</strong><span>{action}</span>
        {item.comment&&<span className="message-activity-preview">{item.comment.body}</span>}
        <span className="message-activity-meta">
         {item.post&&<span className="message-activity-context">{item.post.title}</span>}
         <time dateTime={item.createdAt}>{formatDate(item.createdAt,locale)}</time>
        </span>
       </span>
       {item.post?.image?<Cover src={item.post.image} thumbnail={activityCoverThumbnail(item.post.image)} alt=""
        loading={index<4?'eager':'lazy'}/>:<ChevronRight size={17} aria-hidden="true"/>}
      </button>
     </li>;
    })}
   </ul>:!feed.error&&<Empty title={t(emptyZh,emptyEn)}/>}
   {feed.data?.nextCursor&&<Button kind="ghost" busy={feed.loading} onClick={()=>setPages(current=>current+1)}>{t('加载更多','Load more')}</Button>}
  </div>
 </section>;
}
