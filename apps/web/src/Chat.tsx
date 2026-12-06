import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type {ReactNode} from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeft, CalendarDays, Check, ChevronRight, Flag, ImagePlus, Link, List, MapPin, MessageCircle, MoreHorizontal, Plus, Search, Send, Shield, ShieldBan, ShieldCheck, Star, Trash2, UserRound, UserRoundPlus, Users, X } from 'lucide-react';
import {cityLocalReplyText} from '@yotrip/contracts';
import type { ActivityCounts, ActivityItem, Conversation, ConversationMember, FriendRequest, FriendRequestState, GroupConversation, Message, Page, Place, Trip, ServicePackage } from '@yotrip/contracts';
import { ApiError, api, getSession, send, upload } from './api';
import type {Translate} from './i18n';
import { useApp } from './context';
import { errorMessage, newClientRequestId, useCreationRequests, useLoad, useRealtime } from './hooks';
import { Avatar, Button, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader } from './ui';
import { formatDate, formatDateTime, formatMessageTime } from './i18n';
import { CityPicker } from './CityPicker';
import { SlidePresence } from './SlidePresence';
import { ActivityStoryReader, ReportDialog } from './Stories';
import { ActivityCategories, ActivityInbox, type InboxSection } from './features/chat/ActivityInbox';
import { FriendRequestCard, FriendsList } from './features/chat/Friends';
import { BlockList } from './features/chat/BlockList';
import { ConversationSwipeRow } from './ConversationSwipeRow';
import { conversationListKey, readConversationListState, saveConversationListState, type ConversationListState } from './conversation-list-state';
import './group-picker.css';
import {canShowServiceDetails} from './features/profile/profile-content';
import {useCityLocalProfileText} from './features/profile/useCityLocalProfileText';

type ChatConversation=Conversation|GroupConversation;
const isGroup=(conversation:ChatConversation):conversation is GroupConversation=>'kind' in conversation&&conversation.kind==='group';
const conversationName=(conversation:ChatConversation)=>isGroup(conversation)?conversation.title:conversation.peer.name;
type ConversationPage=Page<ChatConversation>&{groupsEnabled?:boolean;listStateSync?:boolean;friendsEnabled?:boolean;blockListEnabled?:boolean};
const loadConversationPage=(cursor:string|null,signal?:AbortSignal)=>{
 const params=new URLSearchParams({includeGroups:'true'});
 if(cursor)params.set('cursor',cursor);
 return api<ConversationPage>('/conversations?'+params,{signal});
};

export function Chat({active,covered,activityCounts,onActivityRead,onListSeen}:{active:boolean;covered:boolean;activityCounts?:ActivityCounts;onActivityRead:()=>void;onListSeen:()=>void}){
 const {t,locale,user,openAuth,requireAuth,toast}=useApp();
 const [selected,setSelected]=useState<ChatConversation|null>(null),[creating,setCreating]=useState(false);
 const [blockListOpen,setBlockListOpen]=useState(false);
 const [activityCategory,setActivityCategory]=useState<InboxSection|null>(null);
 const [activityStory,setActivityStory]=useState<ActivityItem|null>(null);
 const [requestedPages,setRequestedPages]=useState(1);
 const [searchOpen,setSearchOpen]=useState(false);
 const [input,setInput]=useState(''),[query,setQuery]=useState('');
 const [actionsId,setActionsId]=useState<string|null>(null);
 const [removing,setRemoving]=useState<ChatConversation|null>(null);
 const [savingRemoval,setSavingRemoval]=useState(false);
 const [preferences,setPreferences]=useState<Map<string,ConversationListState|undefined>>(()=>new Map());
 const migratingPreferences=useRef(new Set<string>());
 const searchButton=useRef<HTMLButtonElement>(null),searchInput=useRef<HTMLInputElement>(null);
 const results=useRef<HTMLDivElement>(null),composing=useRef(false),listScroll=useRef(0);
 const searching=searchOpen&&!!query;
 const openedHere=useRef(new Set<string>());
 const openedKey=(id:string)=>`yotrip.chat.opened.${user?.id}.${id}`;
 const isNew=(item:ChatConversation)=>{
  if(!(item.isNew??!item.lastMessage)||openedHere.current.has(item.id))return false;
  try{return localStorage.getItem(openedKey(item.id))===null;}catch{return true;}
 };
 const preference=(id:string)=>preferences.has(id)?preferences.get(id):user?readConversationListState(user.id,id):undefined;
 const itemPreference=(item:ChatConversation)=>item.listState==='unread'?'unread' as const:
  item.listState==='default'?undefined:preference(item.id);
 const setPreference=(id:string,state?:ConversationListState)=>{
  if(!user)return;
  saveConversationListState(user.id,id,state);
  setPreferences(previous=>new Map(previous).set(id,state));
 };
 useEffect(()=>{
  if(!user)return;
  const prefix=conversationListKey(user.id);
  const sync=(event:StorageEvent)=>{
   if(event.storageArea!==localStorage)return;
   if(event.key===null){setPreferences(new Map());return;}
   if(event.key.startsWith(prefix)){
    const id=decodeURIComponent(event.key.slice(prefix.length));
    setPreferences(previous=>{
     const next=new Map(previous);
     next.delete(id);
     return next;
    });
   }
  };
  window.addEventListener('storage',sync);
  return()=>window.removeEventListener('storage',sync);
 },[user?.id]);
 useEffect(()=>{
  if(!actionsId||removing)return;
  const outside=(event:PointerEvent)=>{
   if(event.target instanceof Element&&!event.target.closest('.conversation-swipe[data-open]'))setActionsId(null);
  };
  document.addEventListener('pointerdown',outside,true);
  return()=>document.removeEventListener('pointerdown',outside,true);
 },[actionsId,removing]);
 const openThread=(item:ChatConversation)=>{
  const state=itemPreference(item);
  if(state&&(state==='unread'||'hiddenAt' in state))void saveListState(item,'default');
  setActionsId(null);
  if(item.isNew??!item.lastMessage){
   openedHere.current.add(item.id);
   try{localStorage.setItem(openedKey(item.id),'1');}catch{/* In-memory fallback for this session. */}
   // An empty conversation can be opened before there is a message to acknowledge.
   void send(`/conversations/${encodeURIComponent(item.id)}/read`,{sequence:0},'PUT').catch(()=>{});
  }
  setSelected(item);
 };
 const list=useLoad<ConversationPage>(async()=>{
  if(!user)return {items:[],groupsEnabled:false,friendsEnabled:false,nextCursor:null};
  const items=new Map<string,ChatConversation>();
  let cursor:string|null=null,groupsEnabled=false,listStateSync=false,friendsEnabled=false,blockListEnabled=false;
  for(let page=0;page<requestedPages;page++){
   const result:ConversationPage=await loadConversationPage(cursor);
   for(const item of result.items)if(!items.has(item.id))items.set(item.id,item);
   groupsEnabled=result.groupsEnabled===true;
   listStateSync=result.listStateSync===true;
   friendsEnabled=result.friendsEnabled===true;
   blockListEnabled=result.blockListEnabled===true;
   cursor=result.nextCursor??null;
   if(!cursor)break;
  }
  return {items:[...items.values()],groupsEnabled,listStateSync,friendsEnabled,blockListEnabled,nextCursor:cursor};
 },[user?.id,requestedPages]);
 async function saveListState(item:ChatConversation,state:'default'|'unread'|'removed'){
  if(!list.data?.listStateSync){
   setPreference(item.id,state==='removed'?{removedAt:item.updatedAt}:state==='unread'?state:undefined);
   return true;
  }
  try{
   await send(`/conversations/${encodeURIComponent(item.id)}/list-state`,
    state==='removed'?{state,sequence:item.lastSequence}:{state},'PUT');
   setPreference(item.id);
   if(state==='removed')hideListedThread(item.id);
   list.reload();
   return true;
  }catch(e){
   toast(errorMessage(e),'error');
   return false;
  }
 }
 const searchBase=list.data;
 const [remaining,setRemaining]=useState<{base:typeof searchBase;items:ChatConversation[];error?:string}>();
 const [searchRetry,setSearchRetry]=useState(0);
 const hideListedThread=(id:string)=>{
  list.setData(current=>current&&({...current,items:current.items.filter(item=>item.id!==id)}));
  setRemaining(current=>current&&({...current,items:current.items.filter(item=>item.id!==id)}));
 };
 useEffect(()=>{
  if(!user||!active||!searching||selected||list.loading)return;
  const request=new AbortController();
  const signal=typeof AbortSignal.any==='function'
   ?AbortSignal.any([request.signal,AbortSignal.timeout(20000)]):request.signal;
  // Keep earlier pages mounted while a refresh is in flight, including the row under a swipe.
  setRemaining(previous=>previous?.error?{...previous,base:undefined,error:undefined}:previous);
  const load=async()=>{
   const items=new Map<string,ChatConversation>();
   let cursor:string|null=null;
   try{
    do{
     const page=await loadConversationPage(cursor,signal);
     for(const item of page.items)if(!items.has(item.id))items.set(item.id,item);
     cursor=page.nextCursor;
    }while(cursor&&!signal.aborted);
    if(signal.aborted)throw signal.reason;
    setRemaining({base:searchBase,items:[...items.values()]});
   }catch(e){
    if(request.signal.aborted)return;
    for(const item of searchBase?.items??[])if(!items.has(item.id))items.set(item.id,item);
    setRemaining({base:searchBase,items:[...items.values()],error:errorMessage(e)});
   }
  };
  void load();
  return()=>request.abort();
 },[user?.id,active,searching,selected,list.loading,searchBase,searchRetry]);
 useLayoutEffect(()=>{
  if(results.current)results.current.scrollTop=0;
  setActionsId(null);
 },[query,searchOpen]);
 useEffect(()=>{
  if(!user||!list.data?.listStateSync)return;
  const items=new Map([...(remaining?.items??[]),...list.data.items].map(item=>[item.id,item]));
  const uploads=[];
  for(const item of items.values()){
   if(item.listState!==null||migratingPreferences.current.has(item.id))continue;
   const old=readConversationListState(user.id,item.id);
   const state=old==='unread'?{state:'unread'}:
    old&&'removedAt' in old&&item.lastSequence!==undefined&&Date.parse(item.updatedAt)<=Date.parse(old.removedAt)
     ?{state:'removed',sequence:item.lastSequence}:null;
   if(!state)continue;
   migratingPreferences.current.add(item.id);
   uploads.push(send(`/conversations/${encodeURIComponent(item.id)}/list-state`,{...state,onlyIfUnset:true},'PUT')
    .then(()=>{setPreference(item.id);return true;},()=>false)
    .finally(()=>migratingPreferences.current.delete(item.id)));
  }
  if(uploads.length)void Promise.all(uploads).then(results=>{if(results.some(Boolean))list.reload();});
 },[user?.id,list.data,remaining]);
 const closeThread=()=>{setSelected(null);list.reload();};
 useEffect(()=>{if(active){onListSeen();list.reload();}else{setActionsId(null);setRemoving(null);setBlockListOpen(false);}},[active]);
 useRealtime(e=>{
  if(!user)return;
  if(e.event==='conversation.list-state'&&e.data.state==='removed'&&typeof e.data.conversationId==='string')hideListedThread(e.data.conversationId);
  if(e.event==='auth.ready')setRemaining(undefined);
  if(e.event==='conversation.created'&&e.data.local===true&&typeof e.data.conversationId==='string'){
   const state=preference(e.data.conversationId);
   if(state&&state!=='unread')setPreference(e.data.conversationId);
  }
  if(e.event==='group.left'){
   for(const [id,message] of outbox)if(message.conversationId===e.data.conversationId)outbox.delete(id);
   setSelected(current=>current&&isGroup(current)&&current.id===e.data.conversationId?null:current);
  }
  if(e.event==='group.left'||!selected&&['conversation.created','conversation.list-state','message.created','conversation.read','auth.ready','friendship.changed','group.created','group.message.created','group.read'].includes(e.event))list.reload();
 });
 if(!user)return <section className="paper-page"><PageHeader title={t('消息','Messages')} eyebrow={t('从一句你好开始','GOOD THINGS BEGIN WITH HELLO')}/><Empty title={t('下一段故事，从一句你好开始','Your next story begins with hello')} description={t('登录后，右滑遇见的人会留在这里。','Sign in to keep your new connections here.')} action={<Button onClick={openAuth}>{t('登录，开始对话','Sign in to connect')}</Button>}/></section>;
 const friendsEnabled=!!list.data?.friendsEnabled;
 if(selected)return <ChatThread key={selected.id} conversation={selected} active={active} friendsEnabled={friendsEnabled} onBack={closeThread}/>;
 const searchResult=searching?remaining:undefined;
 const searchIsCurrent=!!searchResult&&searchResult.base===searchBase;
 const searchLoading=searching&&(list.loading||!searchIsCurrent);
 const searchError=searchIsCurrent?searchResult.error:undefined;
 const pages=searchIsCurrent?searchResult.items:searchBase?.items??[];
 const candidates=searchResult&&!searchIsCurrent
  ? [...new Map([...searchResult.items,...pages].map(item=>[item.id,item])).values()]
  : pages;
 const items=candidates
  .filter(item=>{
   const state=itemPreference(item);
   if(state&&state!=='unread'){
    const updatedAt=Date.parse(item.updatedAt);
    if('removedAt' in state&&updatedAt<=Date.parse(state.removedAt))return false;
    if('hiddenAt' in state&&updatedAt<=Date.parse(state.hiddenAt))return false;
   }
   return !searching||conversationName(item).normalize('NFKC').toLowerCase().includes(query);
  })
  .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
 const updateQuery=(value:string)=>setQuery(value.normalize('NFKC').trim().toLowerCase());
 const searchLabel=t('搜索联系人或群聊','Search contacts or groups');
 const openSearch=()=>{
  listScroll.current=results.current?.scrollTop??0;
  // Focus inside the tap so iOS can open its keyboard with the new field.
  flushSync(()=>setSearchOpen(true));
  searchInput.current?.focus({preventScroll:true});
 };
 const closeSearch=()=>{
  composing.current=false;
  flushSync(()=>{setSearchOpen(false);setInput('');setQuery('');});
  if(results.current)results.current.scrollTop=listScroll.current;
  searchButton.current?.focus({preventScroll:true});
 };
 const deleteTitle=t('删除会话？','Delete conversation?');
 const visibleSection=searchOpen||activityCategory==='friends'&&!friendsEnabled?null:activityCategory;
 return <><section className="chat-page paper-page" inert={!!activityStory}>
  {searchOpen?<header className="message-search-header" onKeyDown={event=>{
   if(event.key==='Escape'&&!event.nativeEvent.isComposing&&!composing.current){event.preventDefault();closeSearch();}
  }}>
   <form className="conversation-search" role="search" onSubmit={event=>{
    event.preventDefault();
    if(!composing.current){updateQuery(input);searchInput.current?.blur();}
   }}>
    <Search size={18} aria-hidden="true"/>
    <input ref={searchInput} type="search" placeholder={searchLabel} aria-label={searchLabel}
     autoComplete="off" enterKeyHint="search" maxLength={160} value={input}
     onCompositionStart={()=>{composing.current=true;}}
     onCompositionEnd={e=>{composing.current=false;updateQuery(e.currentTarget.value);}}
     onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229))e.preventDefault();}}
     onChange={e=>{setInput(e.target.value);if(!composing.current)updateQuery(e.target.value);}}/>
    {input&&<IconButton type="button" label={t('清除搜索','Clear search')} onMouseDown={event=>event.preventDefault()}
     onClick={()=>{setInput('');updateQuery('');searchInput.current?.focus({preventScroll:true});}}><X size={16}/></IconButton>}
   </form>
   <Button kind="ghost" type="button" onClick={closeSearch}>{t('取消','Cancel')}</Button>
  </header>:<>
   <PageHeader title={t('消息','Messages')} actions={<div className="message-header-actions">
    <button type="button" ref={searchButton} className="icon-button message-header-icon" aria-label={t('搜索会话','Search chats')} onClick={openSearch}>
     <Search size={21} aria-hidden="true"/>
    </button>
    {(list.data?.groupsEnabled||list.data?.blockListEnabled)&&<ChatActionsMenu active={active&&!covered&&!activityStory}
     triggerLabel={t('更多操作','More actions')} label={t('消息操作','Message actions')} icon={<List size={22} aria-hidden="true"/>}
     className="message-header-icon message-actions-trigger">{close=><>
      {list.data?.groupsEnabled&&<button type="button" className="thread-menu-action" onClick={()=>{
       close();if(requireAuth(()=>setCreating(true)))setCreating(true);
      }}>
       <span className="thread-menu-icon"><Users size={17} aria-hidden="true"/></span>{t('新建群聊','New group chat')}
      </button>}
      {list.data?.blockListEnabled&&<button type="button" className="thread-menu-action" onClick={()=>{close();setBlockListOpen(true);}}>
       <span className="thread-menu-icon"><ShieldBan size={17} aria-hidden="true"/></span>{t('查看黑名单','View blocked users')}
      </button>}
     </>}</ChatActionsMenu>}
   </div>}/>
   <ActivityCategories current={visibleSection} counts={activityCounts} friendsEnabled={friendsEnabled} select={category=>{
   setActionsId(null);
   setActivityCategory(current=>current===category?null:category);
   }}/>
  </>}
  {visibleSection==='friends'?<FriendsList active={active} onBack={()=>setActivityCategory(null)}/>:
   visibleSection?<ActivityInbox key={visibleSection} category={visibleSection} visible={active&&!covered&&!activityStory}
   onBack={()=>setActivityCategory(null)} onRead={onActivityRead} onOpenStory={setActivityStory}/>:<div className="conversation-results" ref={results}>
  <ErrorBox message={list.error} retry={list.reload}/>
  <ErrorBox message={searchError??''} retry={()=>setSearchRetry(n=>n+1)}/>
  {list.loading&&!list.data?<Loading/>:items.length?<div className="conversation-list">{items.map(item=>{
   const group=isGroup(item),name=conversationName(item),fresh=isNew(item),marked=itemPreference(item)==='unread';
   return <ConversationSwipeRow key={item.id} open={actionsId===item.id} onReveal={()=>setActionsId(item.id)}
    onClose={()=>setActionsId(null)} onOpen={()=>openThread(item)}
    onUnread={()=>{setActionsId(null);void saveListState(item,'unread');}}
    onRemove={()=>setRemoving(item)}>
    <div className="conversation-avatar">{group?<GroupAvatar/>:<Avatar src={item.peer.avatar} name={name} size="large"/>}{(fresh||marked||item.unread>0)&&<span className="unread-dot" role="img" aria-label={marked?t('未读消息','Unread messages'):fresh?t('新对话','New conversation'):t('未读消息','Unread messages')}/>}</div>
    <div className="conversation-summary"><h3><strong>{name}</strong><time dateTime={item.updatedAt}>{formatDate(item.updatedAt,locale)}</time></h3>
     <p>{item.lastMessage?group?item.lastMessage:messageSummary(cityLocalReplyText(item.peer.id,item.lastMessage),t):group?t('群聊已创建','Group created'):t('说一句你好','Say hello')}</p>
    </div>
    {item.unread>0&&<span className="unread-count">{item.unread}</span>}
   </ConversationSwipeRow>;
  })}</div>:!list.loading&&!list.error&&list.data&&!searchLoading&&!searchError&&
   (searching?<Empty title={t('没有找到匹配的联系人或群聊','No matching contacts or groups')}/>:
    <Empty title={t('从一座城市，认识一个人','Meet someone through a city')} description={t('在城市里右滑一位当地人，对话就会出现在这里。','Swipe right on a local to start a conversation here.')}/>)}
  {searchLoading&&<Loading/>}
  {!searching&&list.data?.nextCursor&&<Button className="chat-history-more" kind="secondary" busy={list.loading} disabled={!!list.error||list.loading} onClick={()=>setRequestedPages(pages=>pages+1)}>{t('加载更多会话','Load more conversations')}</Button>}
  </div>}
  {removing&&<Modal className="conversation-delete-modal" title={deleteTitle} headerAction={false}
   heading={<div className="conversation-delete-heading"><span aria-hidden="true"><Trash2 size={19}/></span><h2>{deleteTitle}</h2></div>}
   onClose={()=>{if(!savingRemoval)setRemoving(null);}} footer={
    <div className="conversation-delete-actions">
     <Button kind="secondary" disabled={savingRemoval} onClick={()=>setRemoving(null)}>{t('取消','Cancel')}</Button>
     <Button kind="danger" busy={savingRemoval} onClick={async()=>{
      setSavingRemoval(true);
      try{
       if(await saveListState(removing,'removed')){setRemoving(null);setActionsId(null);}
      }finally{setSavingRemoval(false);}
     }}>{t('确认删除','Confirm deletion')}</Button>
    </div>
   }>
   <p><strong>{conversationName(removing)}</strong>{list.data?.listStateSync?t(' 将从你各设备的会话列表和搜索结果中移除，收到对方的新消息后会重新显示。',
    ' will be removed from your chat list and search results across devices. It will return when someone else sends a new message.'):
    t(' 将从当前浏览器的会话列表和搜索结果中移除，收到新消息后会重新显示。',
     ' will be removed from the chat list and search results in this browser. New messages bring it back.')}</p>
  </Modal>}
  {creating&&<CreateGroup onClose={()=>setCreating(false)} onCreated={group=>{setCreating(false);openThread(group);list.reload();}}/>}
  {blockListOpen&&<BlockList onClose={()=>setBlockListOpen(false)}/>}
 </section>
 {active&&activityStory?.post&&<ActivityStoryReader key={activityStory.id} postId={activityStory.post.id} commentId={activityStory.comment?.id}
  onClose={()=>setActivityStory(null)}/>}
 </>;
}
function GroupAvatar(){return <span className="avatar large group-avatar" aria-hidden="true"><Users size={23}/></span>;}

function CreateGroup({onClose,onCreated}:{onClose:()=>void;onCreated:(group:GroupConversation)=>void}){
 const {t}=useApp();
 const formId=useId();
 const results=useRef<HTMLDivElement>(null);
 const contacts=useLoad(()=>api<{items:ConversationMember[]}>('/conversations/group/contacts'),[]);
 const requests=useCreationRequests(),submitting=useRef(false);
 const [title,setTitle]=useState(''),[query,setQuery]=useState('');
 const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  if(!contacts.data)return;
  const eligible=new Set(contacts.data.items.map(member=>member.id));
  setSelected(current=>current.every(id=>eligible.has(id))?current:current.filter(id=>eligible.has(id)));
 },[contacts.data]);
 const members=contacts.data?.items??[];
 const search=query.trim().toLowerCase();
 const matches=members.filter(member=>member.name.toLowerCase().includes(search));
 const preview=members.filter(member=>selected.includes(member.id)).slice(0,4);
 const canCreate=!!title.trim()&&selected.length>=2&&selected.length<=19;
 return <Modal back keyboardForm className="group-picker" title={t('新建群聊','New group chat')} onClose={()=>{if(!busy)onClose();}}
  footer={<>
   <ErrorBox message={error}/>
   <div className="group-picker-actions">
    <span role="status">{t(`已选 ${selected.length} 人`,`${selected.length} selected`)}</span>
    <Button form={formId} type="submit" busy={busy} disabled={!canCreate}>{t('创建群聊','Create group')}</Button>
   </div>
  </>}>
  <form id={formId} onSubmit={async event=>{
   event.preventDefault();
   if(submitting.current||!canCreate)return;
   submitting.current=true;setBusy(true);setError('');
   const payload={title:title.trim(),memberIds:[...selected].sort()};
   try{
    const group=await send<GroupConversation>('/conversations/group',{...payload,requestId:requests.idFor(payload)});
    requests.complete(payload);onCreated(group);
   }catch(e){
    if(e instanceof ApiError&&['INVALID_GROUP_CONTACTS','GROUP_BLOCKED'].includes(e.code))contacts.reload();
    setError(errorMessage(e));
   }
   finally{submitting.current=false;setBusy(false);}
  }}>
   <div className="group-picker-identity">
    <div className="group-picker-portrait" aria-hidden="true">
     {preview.length<2?<Users size={25}/>:<div className="group-picker-mosaic">{preview.map(member=><Avatar key={member.id} src={member.avatar} name={member.name}/>)}</div>}
    </div>
    <label>{t('群聊名称','Group name')}
     <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={80} required disabled={busy}
      placeholder={t('给群聊起个名字','Name your group')}/>
    </label>
   </div>
   <div className="group-picker-tools">
    <label className="group-picker-search"><Search size={18} aria-hidden="true"/>
     <input type="search" aria-label={t('搜索联系人','Search contacts')} placeholder={t('搜索联系人','Search contacts')}
      value={query} onChange={e=>{setQuery(e.target.value);if(results.current)results.current.scrollTop=0;}}
      disabled={busy} enterKeyHint="search"
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.preventDefault();}}/>
    </label>
    <div className="group-picker-heading">
     <h3 id={formId+'-members'}>{t('选择联系人','Select contacts')}</h3>
     <span>{t('选择 2–19 人','Choose 2–19')}</span>
    </div>
   </div>
   <div className="group-picker-results" ref={results}>
    <ErrorBox message={contacts.error} retry={contacts.reload}/>
    {contacts.loading&&!contacts.data?<Loading/>:contacts.data&&<div role="group" aria-labelledby={formId+'-members'} className="group-picker-list">
     {members.length<2&&<p className="group-picker-note">{t('请从挚友和当前会话中的私聊联系人里选择至少两位。','Choose at least two friends or people in your current private chats.')}</p>}
     {members.length>0&&!matches.length&&<p className="group-picker-note">{t('没有找到匹配的联系人','No matching contacts')}</p>}
     {matches.map(member=>{
      const checked=selected.includes(member.id);
      return <label className="group-picker-contact" key={member.id}>
       <input type="checkbox" checked={checked} aria-label={member.name} disabled={busy||(!checked&&selected.length>=19)}
        onChange={event=>{
         const add=event.target.checked;
         setSelected(ids=>add?[...ids,member.id]:ids.filter(id=>id!==member.id));
        }}/>
       <span className="group-picker-check" aria-hidden="true"><Check size={14} strokeWidth={3}/></span>
       <span aria-hidden="true"><Avatar src={member.avatar} name={member.name}/></span>
       <span className="group-picker-name">{member.name}</span>
      </label>;
     })}
    </div>}
   </div>
  </form>
 </Modal>;
}

function useGroupMembers(id?:string){
 const members=useLoad(()=>id?api<{items:ConversationMember[]}>(`/conversations/${id}/members`):Promise.resolve({items:[]}),[id]);
 useRealtime(e=>{if(id&&(e.event==='auth.ready'||e.event==='group.members.changed'&&e.data.conversationId===id))members.reload();});
 return members;
}

function GroupMembers({id,members,onClose,onLeft}:{id:string;members:ReturnType<typeof useGroupMembers>;onClose:()=>void;onLeft:()=>void}){
 const {t}=useApp();
 const path=`/conversations/${id}/members`;
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <Modal title={confirm?t('退出群聊？','Leave this group?'):t('群聊成员','Group members')} onClose={()=>{if(!busy)onClose();}}>
  <div className="form-stack">{confirm?<>
   <p>{t('退出后，你将无法查看群消息。其他成员可以继续聊天。','After leaving, you will lose access to the messages. Other members can keep chatting.')}</p>
   <ErrorBox message={error}/>
   <Button kind="secondary" disabled={busy} onClick={()=>{setConfirm(false);setError('');}}>{t('取消','Cancel')}</Button>
   <Button kind="danger" busy={busy} onClick={async()=>{
    if(busy)return;
    setBusy(true);setError('');
    try{await send(path+'/me',undefined,'DELETE');onLeft();}
    catch(e){setError(errorMessage(e));}
    finally{setBusy(false);}
   }}>{t('确认退群','Confirm leave')}</Button>
  </>:<>
   <ErrorBox message={members.error} retry={members.reload}/>
   {members.loading&&!members.data?<Loading/>:<ul className="group-contacts">{members.data?.items.map(member=><li className="group-person" key={member.id}>
    <Avatar src={member.avatar} name={member.name} size="small"/><span>{member.name}</span>
   </li>)}</ul>}
   <Button kind="danger" onClick={()=>setConfirm(true)}>{t('退出群聊','Leave group')}</Button>
  </>}</div>
 </Modal>;
}

type LocalMessage=Message&{delivery?:'sending'|'failed'};
const outbox=new Map<string,LocalMessage>();
function messageSummary(value:string,t:(zh:string,en:string)=>string){return value.replace(/^\[friend-request-cancelled\]$/,t('好友申请已取消','Friend request cancelled')).replace(/^\[friend-request\]$/,t('好友申请','Friend request')).replace(/^\[image\].*/,t('图片','Photo')).replace(/^\[contact\]\s*/,t('联系方式 · ','Contact · ')).replace(/^\[place\].*/,t('分享了地点','Shared a place')).replace(/^\[package\]\s*/,t('服务 · ','Experience · ')).replace(/^\[trip\]\s*/,t('行程 · ','Trip · '));}
function ChatPeerBio({peer}:{peer:Conversation['peer']}){
 const {bio,textLanguage,translation}=useCityLocalProfileText(peer);
 return <><p lang={textLanguage}>{bio}</p>{translation}</>;
}

function BlockPersonAction({peerId}:{peerId:string}){
 const {user,t,toast}=useApp();
 const path=`/blocks/${encodeURIComponent(peerId)}`;
 const cacheKey=`yotrip.blocked.${user?.id}.${peerId}`;
 const [saving,setSaving]=useState(false);
 const state=useLoad(async()=>{
  try{return await api<{blockedByMe:boolean}>(path);}
  catch(e){
   // During a rolling upgrade the old API supports writes but has no status route.
   if(!(e instanceof ApiError&&e.status===404))throw e;
   let blockedByMe=false;
   try{blockedByMe=localStorage.getItem(cacheKey)==='1';}catch{/* Storage may be disabled. */}
   return {blockedByMe};
  }
 },[cacheKey]);
 const toggle=async()=>{
  if(saving||!state.data)return;
  const next=!state.data.blockedByMe;
  setSaving(true);
  try{
   await send(path,undefined,next?'PUT':'DELETE');
   state.setData({blockedByMe:next});
   try{if(next)localStorage.setItem(cacheKey,'1');else localStorage.removeItem(cacheKey);}catch{/* The current menu still reflects the confirmed change. */}
   toast(next?t('已拉黑用户','Person blocked'):t('已取消拉黑','Person unblocked'));
  }catch(e){toast(errorMessage(e),'error');state.reload();}
  finally{setSaving(false);}
 };
 const busy=saving||state.loading;
 const blocked=state.data?.blockedByMe;
 const Icon=busy||state.error?Shield:blocked?ShieldCheck:ShieldBan;
 const label=state.error?t('重试加载拉黑状态','Retry loading block status'):busy?t('处理中…','Working…'):
  blocked?t('取消拉黑','Unblock person'):t('拉黑用户','Block person');
 return <button type="button" className="thread-menu-action" disabled={busy||(!state.error&&!state.data)}
  aria-busy={busy} onClick={state.error?state.reload:()=>void toggle()}>
  <span className="thread-menu-icon" data-danger={!busy&&!state.error&&!blocked||undefined}><Icon size={17} aria-hidden="true"/></span>
  <span>{label}</span>
 </button>;
}

function ChatActionsMenu({label,triggerLabel,icon,className='',active=true,children}:{
 label:string;triggerLabel:string;icon:ReactNode;className?:string;active?:boolean;children:(close:()=>void)=>ReactNode;
}){
 const [open,setOpen]=useState(false);
 const container=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const id=useId();
 const close=()=>{
  setOpen(false);
  trigger.current?.focus({preventScroll:true});
 };
 useEffect(()=>{if(!active)setOpen(false);},[active]);
 useEffect(()=>{
  if(!open)return;
  const outside=(event:PointerEvent)=>{
   if(event.target instanceof Node&&!container.current?.contains(event.target))setOpen(false);
  };
  document.addEventListener('pointerdown',outside,true);
  return()=>document.removeEventListener('pointerdown',outside,true);
 },[open]);
 return <div className="thread-more" ref={container}
  onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))setOpen(false);}}
  onKeyDown={event=>{if(open&&event.key==='Escape'){event.preventDefault();close();}}}>
  <button ref={trigger} type="button" className={`icon-button ${className}`} aria-label={triggerLabel}
   aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(value=>!value)}>
   {icon}
  </button>
  {open&&<div id={id} className="thread-menu" role="group" aria-label={label}>{children(close)}</div>}
 </div>;
}

function ChatThreadActions({peerId,onReport,onInvite}:{peerId:string;onReport:()=>void;onInvite?:()=>void}){
 const {t}=useApp();
 return <ChatActionsMenu triggerLabel={t('更多','More')} label={t('私聊操作','Chat actions')}
  icon={<MoreHorizontal size={22} aria-hidden="true"/>}>{close=><>
   {onInvite&&<button type="button" className="thread-menu-action" onClick={()=>{close();onInvite();}}>
    <span className="thread-menu-icon"><UserRoundPlus size={17} aria-hidden="true"/></span>
    <span>{t('发送好友申请','Send friend request')}</span>
    <ChevronRight size={15} aria-hidden="true"/>
   </button>}
   <button type="button" className="thread-menu-action" onClick={()=>{close();onReport();}}>
    <span className="thread-menu-icon" data-danger><Flag size={17} aria-hidden="true"/></span>
    <span>{t('举报用户','Report person')}</span>
    <ChevronRight size={15} aria-hidden="true"/>
   </button>
   <BlockPersonAction peerId={peerId}/>
 </>}</ChatActionsMenu>;
}

function MessageTime({at,previous}:{at:string;previous?:string}){
 const {locale}=useApp();
 const date=new Date(at);
 if(previous){
  const last=new Date(previous);
  if(date.toDateString()===last.toDateString()&&Math.abs(date.getTime()-last.getTime())<5*60_000)return null;
 }
 return <time className="chat-time-divider" dateTime={at}>{formatMessageTime(at,locale)}</time>;
}

function ChatProfileAvatar({userId,src,name,size}:{userId:string;src?:string;name:string;size?:'large'}){
 const {t,openProfile}=useApp();
 return <button type="button" className="chat-profile-avatar"
  aria-label={t(`查看 ${name} 的主页`,`View ${name}’s profile`)} onClick={()=>openProfile(userId)}>
  <Avatar src={src} name={name} size={size}/>
 </button>;
}

function ChatThread({conversation,active,friendsEnabled,onBack}:{conversation:ChatConversation;active:boolean;friendsEnabled:boolean;onBack:()=>void}){
 const {t,locale,user,openProfile,toast}=useApp();
 const canOfferServices=canShowServiceDetails(user);
 const [messages,setMessages]=useState<LocalMessage[]>(()=>[...outbox.values()].filter(m=>m.conversationId===conversation.id&&m.senderId===user?.id));
 const [text,setText]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[hasOlder,setHasOlder]=useState(false),[attachment,setAttachment]=useState(false),[contact,setContact]=useState(false),[trips,setTrips]=useState(false),[share,setShare]=useState<'place'|'package'|null>(null),[report,setReport]=useState<{type:string;id:string}|null>(null),[uploading,setUploading]=useState(false),[newMessages,setNewMessages]=useState(false);
 const group=isGroup(conversation), direct=isGroup(conversation)?null:conversation;
 const path=`/conversations/${conversation.id}`;
 const friendPath=path+'/friend-request';
 const friendship=useLoad(()=>direct&&active&&friendsEnabled?api<FriendRequestState>(friendPath):Promise.resolve(undefined),[direct?.id,active,friendsEnabled]);
 const [friendBusy,setFriendBusy]=useState(false);
 const members=useGroupMembers(group?conversation.id:undefined);
 const [showMembers,setShowMembers]=useState(false);
 const scroll=useRef<HTMLDivElement>(null),nearBottom=useRef(true),messagesRef=useRef<LocalMessage[]>([]),imageInput=useRef<HTMLInputElement>(null),longPress=useRef<{timer:number;x:number;y:number}|null>(null);
 const historyAnchor=useRef<{row:Element;offset:number}|null>(null);
 const lastObservedMessage=useRef<{id:string;historyLoaded:boolean}>(undefined);
 const activeRef=useRef(active),mounted=useRef(true),latestCursor=useRef<number|null>(null),readCursor=useRef(0),visibleCursor=useRef(0),readInFlight=useRef(false),readFrame=useRef(0),syncing=useRef(false),syncRequested=useRef(false),historyBusy=useRef(false);
 const composerInput=useRef<HTMLTextAreaElement>(null);
 const [composerPhase,setComposerPhase]=useState<'idle'|'opening'|'editing'>('idle');
 const keyboardWasOpen=useRef(false);
 const touchWebKit=!!window.visualViewport&&navigator.maxTouchPoints>0&&CSS.supports('-webkit-touch-callout','none');
 const messageLabel=t('消息','Message');
 const messagePlaceholder=uploading?t('正在上传图片…','Uploading photo…'):t('写一条消息…','Write a message…');
 useEffect(()=>{
  const viewport=window.visualViewport;
  if(!active||!touchWebKit||!viewport||composerPhase==='idle')return;
  let timer:number|undefined;
  const settle=()=>{
   const open=document.documentElement.hasAttribute('data-soft-keyboard');
   if(keyboardWasOpen.current&&!open){
    composerInput.current?.blur();
    return;
   }
   keyboardWasOpen.current=open;
   if(composerPhase==='opening'){
    window.clearTimeout(timer);
    timer=window.setTimeout(()=>setComposerPhase('editing'),open?120:800);
   }
  };
  settle();
  viewport.addEventListener('resize',settle);
  viewport.addEventListener('scroll',settle);
  window.addEventListener('resize',settle);
  return ()=>{
   window.clearTimeout(timer);
   viewport.removeEventListener('resize',settle);
   viewport.removeEventListener('scroll',settle);
   window.removeEventListener('resize',settle);
  };
 },[active,composerPhase,touchWebKit]);
 useLayoutEffect(()=>{
  const input=composerInput.current;
  if(!active||!input)return;
  input.style.height='auto';
  if(text)input.style.height=`${input.scrollHeight+input.offsetHeight-input.clientHeight}px`;
 },[text,active]);
 messagesRef.current=messages;activeRef.current=active;
 const place=useLoad(()=>direct?.cityId?api<Place>(`/places/${encodeURIComponent(direct.cityId)}`):Promise.resolve(null),[direct?.cityId]);
 const merge=(incoming:Message[])=>{
  for(const item of incoming)if(item.senderId===user?.id)outbox.delete(item.clientMessageId);
  setMessages(prev=>{
   const result=[...prev];
   for(const item of incoming){
    const idx=result.findIndex(m=>m.id===item.id||m.senderId===item.senderId&&m.clientMessageId===item.clientMessageId);
    if(idx>=0)result[idx]=item;else result.push(item);
   }
   return result.sort((a,b)=>a.sequence-b.sequence||a.createdAt.localeCompare(b.createdAt));
  });
 };
 const markRequestCancelled=(message:Message)=>{
  if(messagesRef.current.some(current=>current.id===message.id))merge([message]);
  friendship.setData(current=>current?.request?.messageId===message.id?{...current,request:null}:current);
 };
 const loadPage=(cursor:string)=>api<Page<Message>>(path+'/messages'+cursor);
 const updateReadPosition=async()=>{
  const element=scroll.current;
  if(!mounted.current||!activeRef.current||document.visibilityState!=='visible'||!element?.clientHeight)return;
  const viewport=element.getBoundingClientRect();
  const rows=element.querySelectorAll<HTMLElement>('[data-message-sequence]');
  const fetched=latestCursor.current??0;
  for(let i=rows.length-1;i>=0;i--){
   const row=rows[i],sequence=Number(row.dataset.messageSequence);
   if(sequence>fetched)continue;
   const rect=row.getBoundingClientRect();
   if(rect.top<viewport.bottom&&rect.bottom>viewport.top){
    visibleCursor.current=Math.max(visibleCursor.current,sequence);
    break;
   }
  }
  if(readInFlight.current||visibleCursor.current<=readCursor.current)return;
  readInFlight.current=true;
  try{
   while(mounted.current&&activeRef.current&&document.visibilityState==='visible'&&visibleCursor.current>readCursor.current){
    const sequence=visibleCursor.current;
    await send(path+'/read',{sequence},'PUT');
    readCursor.current=sequence;
   }
  }catch(e){if(mounted.current&&activeRef.current)setError(errorMessage(e));}
  finally{readInFlight.current=false;}
 };
 const scheduleRead=()=>{
  if(readFrame.current)return;
  readFrame.current=requestAnimationFrame(()=>{readFrame.current=0;void updateReadPosition();});
 };
 const syncMessages=async()=>{
  if(!activeRef.current)return;
  syncRequested.current=true;
  if(syncing.current)return;
  syncing.current=true;
  setError('');
  try{
   while(syncRequested.current&&mounted.current&&activeRef.current){
    syncRequested.current=false;
    const cursor=latestCursor.current;
    let page=await loadPage(cursor===null?'':`?after=${cursor}`);
    if(!mounted.current)return;
    if(cursor===null)setHasOlder(!!page.nextCursor);
    merge(page.items);
    latestCursor.current=page.items.at(-1)?.sequence??cursor??0;
    while(cursor!==null&&page.nextCursor&&activeRef.current){
     page=await loadPage(`?after=${encodeURIComponent(page.nextCursor)}`);
     if(!mounted.current)return;
     merge(page.items);
     latestCursor.current=page.items.at(-1)?.sequence??latestCursor.current;
    }
    scheduleRead();
   }
  }catch(e){
   if(!mounted.current)return;
   if(group&&e instanceof ApiError&&e.status===404){onBack();return;}
   setError(errorMessage(e));
  }finally{syncing.current=false;if(mounted.current)setLoading(false);}
 };
 const loadOlder=async()=>{
  const first=messagesRef.current.find(message=>!message.delivery);
  if(!first||historyBusy.current)return;
  historyBusy.current=true;
  setError('');
  try{
   const page=await loadPage(`?before=${first.sequence}`);
   if(!mounted.current)return;
   const list=scroll.current;
   const row=list?.querySelector(`[data-message-sequence="${first.sequence}"]`);
   if(list?.clientHeight&&row)historyAnchor.current={row,offset:row.getBoundingClientRect().top-list.getBoundingClientRect().top};
   merge(page.items);
   setHasOlder(!!page.nextCursor);
  }catch(e){if(mounted.current)setError(errorMessage(e));}
  finally{historyBusy.current=false;}
 };
 useEffect(()=>{
  mounted.current=true;
  return()=>{mounted.current=false;cancelAnimationFrame(readFrame.current);readFrame.current=0;if(longPress.current)clearTimeout(longPress.current.timer);};
 },[conversation.id]);
 useEffect(()=>{if(active)void syncMessages();},[active,conversation.id]);
 useEffect(()=>{
  const list=scroll.current;
  if(!active||!list)return;
  let visibleHeight=list.clientHeight;
  const observer=new ResizeObserver(()=>{
   const nextHeight=list.clientHeight;
   // Follow the composer as the keyboard resizes the list when reading the latest messages.
   if(nextHeight&&nextHeight!==visibleHeight&&nearBottom.current&&messagesRef.current.length){
    list.scrollTop=list.scrollHeight;
   }
   visibleHeight=nextHeight;
   scheduleRead();
  });
  observer.observe(list);
  return()=>observer.disconnect();
 },[active,conversation.id]);
 const lastMessage=messages.at(-1);
 const historyLoaded=latestCursor.current!==null;
 useLayoutEffect(()=>{
  const list=scroll.current;
  if(!active||!list?.clientHeight||!lastMessage)return;
  const previous=lastObservedMessage.current;
  if(previous?.id===lastMessage.id&&previous.historyLoaded===historyLoaded)return;
  lastObservedMessage.current={id:lastMessage.id,historyLoaded};
  // Position the first history page before paint, even if a pending send was already visible.
  if(!previous?.historyLoaded){
   list.scrollTop=list.scrollHeight;
   nearBottom.current=true;
  }else if(nearBottom.current||lastMessage.senderId===user?.id){
   list.scrollTo({top:list.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   setNewMessages(false);
  }else setNewMessages(true);
 },[active,historyLoaded,lastMessage?.id]);
 useLayoutEffect(()=>{
  const anchor=historyAnchor.current;
  historyAnchor.current=null;
  const list=scroll.current;
  if(!anchor||!list?.clientHeight||!list.contains(anchor.row))return;
  const offset=anchor.row.getBoundingClientRect().top-list.getBoundingClientRect().top;
  list.scrollTop+=offset-anchor.offset;
 },[messages]);
 useEffect(()=>{
  if(active)scheduleRead();
 },[messages,active]);
 useEffect(()=>{
  document.addEventListener('visibilitychange',scheduleRead);
  return()=>document.removeEventListener('visibilitychange',scheduleRead);
 },[conversation.id]);
 useRealtime(e=>{
  if(e.event==='auth.ready'){void syncMessages();if(direct)friendship.reload();return;}
  if(group){
   if(e.event==='group.message.created'&&e.data.conversationId===conversation.id&&Number(e.data.sequence)>(latestCursor.current??0))void syncMessages();
   return;
  }
  if(e.event==='message.created'){
   const message=(e.data.message||e.data) as unknown as Message;
   if(message.conversationId===conversation.id){
    if(message.sequence>(latestCursor.current??0))void syncMessages();
    if(message.type==='friend-request')friendship.reload();
   }
  }
  if(e.event==='friendship.changed'&&e.data.conversationId===conversation.id){
   const message=e.data.message as Message|undefined;
   if(message?.data?.friendRequestCancelled===true)markRequestCancelled(message);
   friendship.reload();
  }
  if(e.event==='activity.changed')friendship.reload();
 });
 const updateFriendship=async(action?:{messageId:string;type:'accept'|'cancel'})=>{
  if(friendBusy)return;
  setFriendBusy(true);
  try{
   const endpoint=action?`${friendPath}/${encodeURIComponent(action.messageId)}/${action.type}`:friendPath;
   if(action?.type==='cancel')markRequestCancelled(await send<Message>(endpoint));
   else{
    const request=await send<FriendRequest>(endpoint);
    friendship.setData(current=>current&&({...current,request}));
   }
   friendship.reload();
   if(!action)void syncMessages();
  }catch(e){toast(errorMessage(e),'error');friendship.reload();}
  finally{setFriendBusy(false);}
 };
 const deliver=async(type:Message['type'],body:string,data?:Record<string,unknown>,existingId?:string)=>{
  if(!user)return;
  // getRandomValues is available on the current HTTP site as well as HTTPS.
  const id=existingId||newClientRequestId();
  if(outbox.get(id)?.delivery==='sending')return;
  const temporary:LocalMessage={id:`local-${id}`,conversationId:conversation.id,senderId:user.id,senderName:group?user.name:undefined,clientMessageId:id,sequence:Number.MAX_SAFE_INTEGER,type,body,data,createdAt:new Date().toISOString(),delivery:'sending'};outbox.set(id,temporary);setMessages(prev=>[...prev.filter(m=>m.senderId!==user.id||m.clientMessageId!==id),temporary]);
  try{
   const result=await send<Message>(path+'/messages',{clientMessageId:id,type,body,data});
   merge([result]);void syncMessages();
  }catch(e){
   if(!outbox.has(id))return;
   outbox.set(id,{...temporary,delivery:'failed'});
   setMessages(prev=>prev.map(m=>m.senderId===user.id&&m.clientMessageId===id?{...m,delivery:'failed'}:m));
   if(group&&e instanceof ApiError&&e.status===404){outbox.delete(id);onBack();}
  }
 };
 const cancelLongPress=()=>{if(longPress.current)clearTimeout(longPress.current.timer);longPress.current=null;};
 return <section className="chat-thread paper-page">
  <header className="thread-header"><IconButton label={t('返回','Back')} onClick={onBack}><ArrowLeft size={21}/></IconButton>
   {isGroup(conversation)?<><div className="thread-person"><GroupAvatar/><h1 className="thread-name">{conversation.title}</h1></div>
    <IconButton label={t('群聊成员','Group members')} onClick={()=>{members.reload();setShowMembers(true);}}><Users size={22}/></IconButton></>:
    <><button className="thread-person" onClick={()=>openProfile(conversation.peer.id)}><Avatar src={conversation.peer.avatar} name={conversation.peer.name}/><span><h1 className="thread-name">{conversation.peer.name}</h1>{conversation.peer.id.startsWith('city-local-')?<small>{t('演示账号','Demo account')}</small>:place.data&&<small>{t(`在${place.data.name[locale]}认识`,`Connected in ${place.data.name[locale]}`)}</small>}</span></button>
    <ChatThreadActions peerId={conversation.peer.id} onReport={()=>setReport({type:'user',id:conversation.peer.id})}
     onInvite={friendship.data?.canInteract&&!friendship.data.request&&!friendBusy?()=>void updateFriendship():undefined}/></>}
  </header>
  <div className="message-scroll" ref={scroll} onScroll={e=>{const el=e.currentTarget;nearBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;if(nearBottom.current)setNewMessages(false);scheduleRead();}}>
   {hasOlder&&messages.length>0&&<button className="history-button" onClick={()=>void loadOlder()}>{t('更早的消息','Earlier messages')}</button>}
   {loading&&!messages.length?<Loading/>:messages.length===0?direct?<div className="chat-introduction"><ChatProfileAvatar userId={direct.peer.id} src={direct.peer.avatar} name={direct.peer.name} size="large"/><h2>{t(`和 ${direct.peer.name} 聊聊这座城市`,`Discover the city with ${direct.peer.name}`)}</h2>{direct.peer.bio&&<ChatPeerBio peer={direct.peer}/>}</div>:<div className="chat-introduction"><p>{t('发条消息，开始聊天。','Send a message to start the conversation.')}</p></div>:messages.map((message,index)=>{
    const mine=message.senderId===user?.id;
    const sender=mine?user:direct?.peer??members.data?.items.find(member=>member.id===message.senderId);
    const name=sender?.name||message.senderName||t('群成员','Group member');
    return <Fragment key={message.id}>
     <MessageTime at={message.createdAt} previous={messages[index-1]?.createdAt}/>
     <div className={`message-row${mine?' mine':''}`} data-message-sequence={message.delivery?undefined:message.sequence}>
      <ChatProfileAvatar userId={message.senderId} src={sender?.avatar} name={name}/>
      <div className="message-content">
       {group&&!mine&&<span className="group-message-sender">{name}</span>}
       <div className={message.type==='friend-request'?'message-bubble friend-request-bubble':'message-bubble'}
        onContextMenu={e=>{e.preventDefault();if(!message.delivery)setReport({type:'message',id:message.id});}}
        onPointerDown={e=>{if(message.delivery||(e.target as HTMLElement).closest('button,a'))return;cancelLongPress();longPress.current={x:e.clientX,y:e.clientY,timer:window.setTimeout(()=>setReport({type:'message',id:message.id}),550)};}}
        onPointerMove={e=>{if(longPress.current&&Math.hypot(e.clientX-longPress.current.x,e.clientY-longPress.current.y)>8)cancelLongPress();}} onPointerUp={cancelLongPress} onPointerCancel={cancelLongPress}>
        {message.type==='friend-request'?<FriendRequestCard message={message} mine={mine} state={friendship.data} loading={friendship.loading} busy={friendBusy}
         onAccept={()=>void updateFriendship({messageId:message.id,type:'accept'})}
         onCancel={()=>void updateFriendship({messageId:message.id,type:'cancel'})}/>:
         message.type==='image'?<AuthedImage src={String(message.data?.url||message.body)} alt={t('聊天图片','Chat photo')}/>:message.type==='contact'?<div className="contact-card"><span><UserRound size={18}/>{t('联系方式','Contact details')}</span><strong>{contactLabel(String(message.data?.label||'Contact'),t)}</strong><p>{String(message.data?.value||message.body)}</p></div>:message.type==='trip'?<button className="message-linked-card" onClick={()=>setTrips(true)}><CalendarDays size={20}/><span>{message.body}</span></button>:message.type==='place'||message.type==='package'?<div><div className="message-share-title">{message.type==='place'?t('分享地点','Shared place'):t('服务体验','Experience')}</div><p>{message.type==='place'&&typeof message.data?.placeId==='string'?<SharedPlaceName id={message.data.placeId}/>:message.body}</p></div>:<p>{message.type==='text'&&message.clientMessageId?.startsWith('local-reply-')?cityLocalReplyText(message.senderId,message.body):message.body}</p>}
       </div>
       {message.delivery==='failed'?<div className="message-info"><span>{t('发送失败','Send failed')}</span><button onClick={()=>void deliver(message.type,message.body,message.data,message.clientMessageId)}>{t('重试','Retry')}</button></div>
        :message.delivery==='sending'?<span className="message-info">{t('发送中','Sending')}</span>
        :null}
      </div>
     </div>
    </Fragment>;
   })}
  </div>
  {newMessages&&<button className="latest-messages" onClick={()=>{nearBottom.current=true;scroll.current?.scrollTo({top:scroll.current.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});scheduleRead();setNewMessages(false);}}>{t('最新消息','Latest messages')}</button>}
  <ErrorBox message={error} retry={()=>void syncMessages()}/>
  <form className="message-composer" onSubmit={e=>{e.preventDefault();if(text.trim()){void deliver('text',text.trim());setText('');}}}>
   {direct&&<IconButton label={t('添加附件','Add attachment')} type="button" onClick={()=>setAttachment(true)}><Plus size={24}/></IconButton>}
   <div className="chat-composer-field" data-phase={touchWebKit?composerPhase:undefined}>
    {touchWebKit&&composerPhase!=='editing'&&<button type="button" className="chat-composer-trigger"
     aria-label={messageLabel} aria-hidden={composerPhase==='opening'||undefined} tabIndex={composerPhase==='idle'?0:-1}
     data-placeholder={!text||undefined} onClick={()=>{
      if(composerPhase!=='idle')return;
      flushSync(()=>setComposerPhase('opening'));
      composerInput.current?.focus({preventScroll:true});
     }}>{text||messagePlaceholder}</button>}
    <textarea ref={composerInput} value={text} onChange={e=>setText(e.target.value)} rows={1}
     aria-label={messageLabel} placeholder={messagePlaceholder} onBlur={()=>{
      keyboardWasOpen.current=false;
      setComposerPhase('idle');
     }}/>
   </div>
   <IconButton className="send-button" label={t('发送','Send')} type="submit" disabled={!text.trim()}><Send size={21}/></IconButton>
   <input ref={imageInput} hidden type="file" accept="image/*" disabled={uploading} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setUploading(true);try{const result=await upload(file,'chat');await deliver('image',result.url,{url:result.url,fileId:result.id});}catch(e){setError(errorMessage(e));}finally{setUploading(false);if(imageInput.current)imageInput.current.value='';}}}/>
  </form>
  {attachment&&<Modal title={t('分享旅途中的事','Share something from your journey')} onClose={()=>setAttachment(false)}><div className="chat-attachments"><Button kind="secondary" disabled={uploading} onClick={()=>{setAttachment(false);imageInput.current?.click();}}><ImagePlus size={20}/>{t('图片','Photo')}</Button><Button kind="secondary" onClick={()=>{setAttachment(false);setContact(true);}}><Link size={20}/>{t('联系方式','Contact details')}</Button><Button kind="secondary" onClick={()=>{setAttachment(false);setShare('place');}}><MapPin size={20}/>{t('地点','Place')}</Button>{canOfferServices&&<Button kind="secondary" onClick={()=>{setAttachment(false);setShare('package');}}><MessageCircle size={20}/>{t('我的服务','My experiences')}</Button>}<Button kind="secondary" onClick={()=>{setAttachment(false);setTrips(true);}}><CalendarDays size={20}/>{t('行程与评价','Trips & reviews')}</Button></div></Modal>}
  {contact&&<ContactDialog onClose={()=>setContact(false)} onSend={(label,value)=>{void deliver('contact',value,{label,value});setContact(false);}}/>}
  <SlidePresence>{share==='place'&&<CityPicker mode="single" initialCityId="" title={t('分享地点','Share a place')}
   confirmText={city=>city?t(`发送「${city.name.zh}」`,`Send ${city.name.en}`):t('发送地点','Send place')}
   onClose={()=>setShare(null)} onConfirm={city=>{setShare(null);void deliver('place',city.name[locale],{placeId:city.id});}}/>}</SlidePresence>
  {canOfferServices&&share==='package'&&<SharePackageDialog onClose={()=>setShare(null)} onSend={item=>{setShare(null);void deliver('package',item.title,{packageId:item.id});}}/>}
  {showMembers&&group&&<GroupMembers id={conversation.id} members={members} onClose={()=>setShowMembers(false)} onLeft={()=>{for(const [key,message] of outbox)if(message.conversationId===conversation.id)outbox.delete(key);onBack();}}/>}
  {trips&&direct&&<TripsDialog conversation={direct} onClose={()=>setTrips(false)}/>}{report&&<ReportDialog targetType={report.type} targetId={report.id} onClose={()=>setReport(null)}/>}
 </section>;
}
function SharedPlaceName({id}:{id:string}){
 const {locale,t}=useApp();
 const place=useLoad(()=>api<Place>(`/places/${encodeURIComponent(id)}`),[id]);
 return place.data?.name[locale]||(place.loading?'…':t('地点详情暂不可用','Place details unavailable'));
}
function SharePackageDialog({onClose,onSend}:{onClose:()=>void;onSend:(item:ServicePackage)=>void}){
 const {t,user}=useApp();
 const data=useLoad(async()=>(await api<{items:ServicePackage[]}>(`/packages?userId=${encodeURIComponent(user!.id)}`)).items.filter(p=>p.status==='published'),[user?.id]);
 return <Modal title={t('分享服务','Share an experience')} onClose={onClose}>
  <ErrorBox message={data.error} retry={data.reload}/>
  {data.loading?<Loading/>:data.data?.length?<div className="chat-attachments">{data.data.map(item=><Button kind="secondary" key={item.id} onClick={()=>onSend(item)}>{item.title}</Button>)}</div>:!data.error&&data.data&&<p>{t('暂无可分享的内容','Nothing to share yet')}</p>}
 </Modal>;
}
function AuthedImage({src,alt}:{src:string;alt:string}){const [url,setUrl]=useState('');useEffect(()=>{let alive=true;let objectUrl='';const source=new URL(src,location.href);if(source.origin!==location.origin){setUrl(src);return;}const controller=new AbortController();fetch(source,{headers:getSession()?{Authorization:`Bearer ${getSession()!.accessToken}`}:{},signal:controller.signal}).then(r=>{if(!r.ok)throw new Error('Image unavailable');return r.blob();}).then(blob=>{objectUrl=URL.createObjectURL(blob);if(alive)setUrl(objectUrl);}).catch(()=>{if(alive)setUrl('');});return()=>{alive=false;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};},[src]);return url?<a href={url} target="_blank" rel="noreferrer"><img className="message-image" src={url} alt={alt}/></a>:<span className="muted">{alt} · …</span>;}
function contactLabel(label:string,t:Translate){
 switch(label){
  case 'WeChat':return t('微信','WeChat');
  case 'Email':return t('邮箱','Email');
  case 'Phone':return t('电话','Phone');
  case 'Other':return t('其他','Other');
  case 'Contact':return t('联系方式','Contact');
  default:return label;
 }
}
function ContactDialog({onClose,onSend}:{onClose:()=>void;onSend:(label:string,value:string)=>void}){const {t}=useApp();const [label,setLabel]=useState('WhatsApp');const [value,setValue]=useState('');return <Modal keyboardForm title={t('分享你的联系方式','Share your contact details')} onClose={onClose}><form className="form-stack" onSubmit={e=>{e.preventDefault();onSend(label,value);}}><p className="muted">{t('仅向当前对话分享你填写的联系方式。','Only the details you enter will be shared in this conversation.')}</p><label>{t('联系方式类型','Contact type')}<select value={label} onChange={e=>setLabel(e.target.value)}>{['WhatsApp','WeChat','Telegram','Email','Phone','Other'].map(value=><option key={value} value={value}>{contactLabel(value,t)}</option>)}</select></label><label>{t('账号或号码','Handle or number')}<input value={value} onChange={e=>setValue(e.target.value)} required/></label><Button type="submit">{t('分享到当前对话','Share in this chat')}<Send size={16}/></Button></form></Modal>;}

function TripsDialog({conversation,onClose}:{conversation:Conversation;onClose:()=>void}){
 const {t,locale,user,toast}=useApp();const requests=useCreationRequests();const list=useLoad(()=>api<{items:Trip[]}>(`/conversations/${conversation.id}/trips`),[conversation.id]);const cities=useLoad(()=>api<{items:Place[]}>('/places?kind=city'),[]);const [create,setCreate]=useState(false);const [title,setTitle]=useState('');const [cityId,setCityId]=useState(conversation.cityId||'');const [endAt,setEndAt]=useState('');const [busy,setBusy]=useState('');const [error,setError]=useState('');const [review,setReview]=useState<Trip|null>(null);const [editing,setEditing]=useState<Trip|null>(null);
 useRealtime(e=>{if(e.event==='trip.updated')list.reload();});
 const action=async(trip:Trip,operation:string)=>{setBusy(trip.id);setError('');try{await send(`/trips/${trip.id}/${operation}`,operation==='accept'?{expectedEndAt:trip.endAt,expectedVersion:trip.proposalVersion}:undefined);list.reload();}catch(e){setError(errorMessage(e));list.reload();}finally{setBusy('');}};
 return <Modal title={t('一起去过的地方','Places shared together')} onClose={onClose}><div className="trip-intro"><CalendarDays size={24}/><p>{t('记录共同约定的行程。到期、双方确认结束或管理员确认后，可以互相评价。','Keep an agreed trip here. Reviews open at its end date, after both confirmations, or after admin review.')}</p></div><ErrorBox message={error||list.error} retry={list.error&&!error?list.reload:undefined}/>{list.loading?<Loading/>:list.data?.items.map(trip=><article className="trip-card" key={trip.id}><div className="trip-card-top"><span className="eyebrow">{trip.frozen?t('争议处理中','UNDER REVIEW'):trip.status==='proposed'?t('等待确认','AWAITING ACCEPTANCE'):trip.status==='active'?t('行程进行中','A SHARED JOURNEY'):trip.status==='reviewable'?t('可以评价','READY TO REVIEW'):t('已取消','CANCELLED')}</span><CalendarDays size={18}/></div><h3>{trip.title}</h3><p>{t('约定结束时间','Agreed end')} · {formatDateTime(trip.endAt,locale)}</p>{trip.frozen&&<p className="warning-note">{t('管理员已暂停此行程的操作。','An administrator has paused actions on this trip.')}</p>}<div className="trip-actions">{!trip.frozen&&['proposed','active'].includes(trip.status)&&<Button kind="ghost" onClick={()=>setEditing(trip)}>{t('修改时间','Change end time')}</Button>}{!trip.frozen&&trip.status==='proposed'&&trip.creatorId!==user?.id&&<Button busy={busy===trip.id} onClick={()=>void action(trip,'accept')}>{t('接受行程','Accept trip')}</Button>}{trip.status==='active'&&!trip.frozen&&<Button kind="secondary" busy={busy===trip.id} disabled={trip.confirmations.includes(user!.id)} onClick={()=>void action(trip,'confirm-end')}>{trip.confirmations.includes(user!.id)?t('你已确认结束','You confirmed completion'):t('确认行程结束','Confirm completion')}</Button>}{trip.status==='reviewable'&&!trip.frozen&&<Button onClick={()=>setReview(trip)}>{t('写下评价','Leave a review')}</Button>}{!trip.frozen&&trip.status==='proposed'&&<Button kind="ghost" busy={busy===trip.id} onClick={()=>void action(trip,'cancel')}>{t('取消','Cancel')}</Button>}</div></article>)}{!list.loading&&!list.error&&list.data?.items.length===0&&<Empty title={t('记录第一段共同的旅程','A shared journey starts here')}/>}<Button kind="secondary" onClick={()=>setCreate(!create)}><Plus size={17}/>{t('创建行程记录','Add a trip')}</Button>{create&&<form className="form-stack inset-form" onSubmit={async e=>{e.preventDefault();setBusy('create');setError('');try{const payload={cityId,title:title.trim(),endAt:new Date(endAt).toISOString()};await send(`/conversations/${conversation.id}/trips`,{...payload,requestId:requests.idFor(payload)});requests.complete(payload);setCreate(false);setTitle('');setEndAt('');list.reload();toast(t('已发送行程，等待对方确认','Trip sent for the other person to accept'));}catch(e){setError(errorMessage(e));}finally{setBusy('');}}}><label>{t('行程名称','Trip title')}<input value={title} onChange={e=>setTitle(e.target.value)} required/></label><label>{t('城市','City')}<select value={cityId} onChange={e=>setCityId(e.target.value)} required><option value="">{t('选择城市','Choose city')}</option>{cities.data?.items.map(p=><option key={p.id} value={p.id}>{p.name[locale]}</option>)}</select></label><label>{t('约定结束时间（本地时区）','Agreed end (your local time)')}<input type="datetime-local" value={endAt} onChange={e=>setEndAt(e.target.value)} required/></label><Button type="submit" busy={busy==='create'}>{t('发送行程邀请','Send trip invitation')}</Button></form>}{editing&&<TripTimeDialog trip={editing} onClose={()=>setEditing(null)} onDone={()=>{setEditing(null);list.reload();toast(t('已更新，等待对方重新确认','Updated. The other person must accept again.'));}}/>}{review&&<ReviewDialog trip={review} onClose={()=>setReview(null)} onDone={()=>{setReview(null);toast(t('评价已提交','Review submitted'));list.reload();}}/>}</Modal>;
}
function ReviewDialog({trip,onClose,onDone}:{trip:Trip;onClose:()=>void;onDone:()=>void}){const {t}=useApp();const [rating,setRating]=useState(5);const [body,setBody]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');return <Modal keyboardForm title={t('留下一份真实的评价','A thoughtful, honest review')} onClose={onClose}><form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await send(`/trips/${trip.id}/reviews`,{rating,body});onDone();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><p>{trip.title}</p><div className="rating-picker">{[1,2,3,4,5].map(n=><button key={n} type="button" aria-label={`${n} stars`} onClick={()=>setRating(n)} className={n<=rating?'selected':''}><Star size={24} fill={n<=rating?'currentColor':'none'}/></button>)}</div><textarea value={body} onChange={e=>setBody(e.target.value)} placeholder={t('分享你的体验…','Share your experience…')} rows={5} required/><ErrorBox message={error}/><Button busy={busy} type="submit">{t('提交评价','Submit review')}</Button></form></Modal>;}

function TripTimeDialog({trip,onClose,onDone}:{trip:Trip;onClose:()=>void;onDone:()=>void}){
 const {t}=useApp();const initial=new Date(new Date(trip.endAt).getTime()-new Date(trip.endAt).getTimezoneOffset()*60000).toISOString().slice(0,16);const [endAt,setEndAt]=useState(initial);const [title,setTitle]=useState(trip.title);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 return <Modal keyboardForm title={t('重新约定行程','Update an agreed journey')} onClose={onClose}><form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await send(`/trips/${trip.id}`,{endAt:new Date(endAt).toISOString(),title,expectedVersion:trip.proposalVersion},'PATCH');onDone();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}><p className="muted">{t('修改后需对方重新确认，已有聊天记录会保留。','Changes require the other person to accept again. Earlier chat records remain.')}</p><label>{t('行程名称','Trip title')}<input value={title} onChange={e=>setTitle(e.target.value)} required/></label><label>{t('新的结束时间（本地时区）','New end time (your local time)')}<input type="datetime-local" value={endAt} onChange={e=>setEndAt(e.target.value)} required/></label><ErrorBox message={error}/><Button type="submit" busy={busy}>{t('发送修改请求','Send updated agreement')}</Button></form></Modal>;
}
