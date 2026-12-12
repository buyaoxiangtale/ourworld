import {placeText} from '@yotrip/contracts';
import { useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ChevronRight, Send, X } from 'lucide-react';
import type { Conversation, Message } from '@yotrip/contracts';
import { ApiError, getSession, send } from '../../api';
import { useApp } from '../../context';
import { errorMessage } from '../../hooks';
import { Avatar, Button, ErrorBox, IconButton } from '../../ui';
import { MAX_FIRST_MESSAGE_LENGTH, MAX_GUEST_CONTACTS, rememberFirstMessage, removePendingContact, type PendingContact } from './pending-contacts';

export function PendingContacts({contacts,onOpen}:{contacts:PendingContact[];onOpen:(id:string)=>void}){
 const {t,locale,user}=useApp();
 return <section className="pending-contacts" aria-label={t('待联系','Pending contacts')}>
  <header><h2>{t('待联系','Pending contacts')}</h2>
   <span>{user?contacts.length:`${contacts.length} / ${MAX_GUEST_CONTACTS}`}</span></header>
  <ul>{contacts.map(contact=><li key={contact.requestId}>
   <button className="pending-contact-row" onClick={()=>onOpen(contact.id)}>
    <Avatar src={contact.avatar} name={contact.name}/>
    <span><strong>{contact.name}</strong><small>{placeText(contact.cityName,locale)}</small></span>
    <ChevronRight size={18} aria-hidden="true"/>
   </button>
   <IconButton label={t('移除 {0}','Remove {0}',contact.name)} onClick={()=>removePendingContact(user?.id,contact)}>
    <X size={18}/>
   </IconButton>
  </li>)}</ul>
 </section>;
}

export function PendingChat({contact,onBack,onSent}:{contact:PendingContact;onBack:()=>void;onSent:(thread:Conversation,message:Message)=>void}){
 const {t,locale,user,requireAuth,openProfile}=useApp();
 const [draft,setDraft]=useState(contact.firstMessage??'');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const submitting=useRef(false);
 const text=contact.firstMessage??draft;
 const submit=async(event:FormEvent)=>{
  event.preventDefault();
  const session=getSession();
  if(!session?.user.verified||session.user.id!==user?.id||submitting.current||!text.trim())return;
  const attempt=rememberFirstMessage(session.user.id,contact,text.trim());
  if(!attempt?.firstMessage)return;
  submitting.current=true;
  setBusy(true);
  setError('');
  const sameSession=()=>getSession()?.clientId===session.clientId;
  try{
   const thread=await send<Conversation>('/conversations/direct',{
    userId:contact.id,cityId:contact.cityId,restoreRemoved:true,
   });
   if(!sameSession())return;
   const message=await send<Message>(`/conversations/${encodeURIComponent(thread.id)}/messages`,{
    clientMessageId:attempt.requestId,type:'text',body:attempt.firstMessage,
   });
   if(!sameSession())return;
   onSent(thread,message);
   removePendingContact(session.user.id,attempt);
  }catch(cause){
   if(sameSession())setError(cause instanceof ApiError&&(cause.code==='BLOCKED'||cause.status===404)?
    t('暂时无法联系这位用户。','This person is currently unavailable.'):errorMessage(cause));
  }finally{submitting.current=false;setBusy(false);}
 };

 return <section className="chat-thread paper-page pending-chat">
  <header className="thread-header">
   <IconButton label={t('返回','Back')} disabled={busy} onClick={onBack}><ArrowLeft size={21}/></IconButton>
   <button className="thread-person" onClick={()=>openProfile(contact.id)}>
    <Avatar src={contact.avatar} name={contact.name}/>
    <span><h1 className="thread-name">{contact.name}</h1><small>{placeText(contact.cityName,locale)}</small></span>
   </button>
  </header>
  <div className="message-scroll">
   <div className="chat-introduction">
    <Avatar src={contact.avatar} name={contact.name} size="large"/>
    <h2>{t('和 {0} 打个招呼','Say hello to {0}',contact.name)}</h2>
    <p>{user?.verified?t('发送第一条消息即可开始会话。','Send your first message to start the conversation.'):
     t('登录或注册后即可发送消息。','Sign in or create an account to send a message.')}</p>
   </div>
  </div>
  <ErrorBox message={error}/>
  {user?.verified?<form className="message-composer" onSubmit={event=>void submit(event)}>
   <div className="chat-composer-field">
    <textarea aria-label={t('消息','Message')} placeholder={t('写一条消息…','Write a message…')} maxLength={MAX_FIRST_MESSAGE_LENGTH}
     rows={1} value={text} readOnly={busy||contact.firstMessage!==undefined} onChange={event=>setDraft(event.target.value)}/>
   </div>
   {contact.firstMessage&&!busy?<Button type="submit" kind="secondary">{t('重试发送','Retry send')}</Button>:
    <IconButton type="submit" className="send-button" label={t('发送','Send')} disabled={busy||!text.trim()}><Send size={21}/></IconButton>}
  </form>:<div className="message-composer">
   <button type="button" className="pending-chat-auth" onClick={()=>requireAuth()}>
    {t('登录或注册后发消息','Sign in or register to send messages')}<Send size={19} aria-hidden="true"/>
   </button>
  </div>}
 </section>;
}
