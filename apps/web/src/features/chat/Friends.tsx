import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Check,ChevronRight,Trash2,UserRoundPlus} from 'lucide-react';
import type {Friend,FriendRequestState,Message} from '@yotrip/contracts';
import {api,send} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad,useRealtime} from '../../hooks';
import {Avatar,Button,Empty,ErrorBox,IconButton,Loading,Modal} from '../../ui';

export function FriendsList({onBack,active,onOpenChat}:{onBack:()=>void;active:boolean;onOpenChat:(userId:string,signal:AbortSignal)=>Promise<void>}){
 const {t,openProfile,toast}=useApp();
 const friends=useLoad(()=>api<{items:Friend[]}>('/me/friends'),[active]);
 const [removing,setRemoving]=useState<Friend|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [opening,setOpening]=useState(false);
 const chatRequest=useRef<AbortController>(null);
 const removeTrigger=useRef<HTMLButtonElement>(null);
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>()=>chatRequest.current?.abort(),[active]);
 useRealtime(event=>{
  if(['auth.ready','friendship.changed','activity.changed'].includes(event.event))friends.reload();
 });
 const title=t('我的挚友','My friends');
 const deleteTitle=t('删除挚友','Remove friend');
 const openChat=async(userId:string)=>{
  if(chatRequest.current)return;
  const request=new AbortController();
  chatRequest.current=request;
  setOpening(true);
  try{await onOpenChat(userId,request.signal);}
  catch(cause){if(!request.signal.aborted)toast(errorMessage(cause),'error');}
  finally{chatRequest.current=null;setOpening(false);}
 };
 const cancel=()=>{
  if(busy)return;
  setRemoving(null);
  requestAnimationFrame(()=>{
   const target=removeTrigger.current?.isConnected?removeTrigger.current:heading.current;
   target?.focus({preventScroll:true});
  });
 };
 const remove=async()=>{
  if(!removing||busy)return;
  setBusy(true);
  setError('');
  try{
   const {friendshipId}=removing;
   await send(`/me/friends/${encodeURIComponent(friendshipId)}`,undefined,'DELETE');
   friends.setData(current=>current&&{items:current.items.filter(person=>person.friendshipId!==friendshipId)});
   friends.reload();
   setRemoving(null);
   requestAnimationFrame(()=>heading.current?.focus({preventScroll:true}));
   toast(t('挚友已删除','Friend removed'));
  }catch(cause){setError(errorMessage(cause));}
  finally{setBusy(false);}
 };
 return <><section className="message-activity" aria-label={title} inert={!!removing}>
  <div className="message-activity-heading">
   <h2 ref={heading} tabIndex={-1}>{title}</h2>
   <Button kind="ghost" onClick={onBack}><ArrowLeft size={15} aria-hidden="true"/>{t('返回会话','Back to chats')}</Button>
  </div>
  <div className="message-activity-content">
   <ErrorBox message={friends.error} retry={friends.reload}/>
   {friends.loading&&!friends.data?<Loading/>:friends.data?.items.length?<ul className="message-activity-list">
    {friends.data.items.map(person=><li className="friend-list-row" key={person.id}>
     <button className="friend-list-avatar" type="button" aria-label={t(`查看${person.name}的主页`,`View ${person.name}'s profile`)}
      disabled={opening} onClick={()=>openProfile(person.id)}>
      <Avatar src={person.avatar} name={person.name}/>
     </button>
     <button className="friend-list-chat" type="button" disabled={opening} onClick={()=>void openChat(person.id)}>
      <strong>{person.name}</strong><ChevronRight size={17} aria-hidden="true"/>
     </button>
     {person.friendshipId&&<IconButton type="button" className="friend-list-remove" aria-haspopup="dialog"
      label={t(`删除挚友 ${person.name}`,`Remove friend ${person.name}`)} disabled={opening} onClick={event=>{
       removeTrigger.current=event.currentTarget;
       setError('');
       setRemoving(person);
      }}><Trash2 size={17} aria-hidden="true"/></IconButton>}
    </li>)}
   </ul>:!friends.error&&<Empty title={t('还没有挚友','No friends yet')}
    description={t('在私聊的「更多」菜单中发送好友申请。','Send a friend request from the More menu in a private chat.')}/>}
  </div>
 </section>
 {removing&&<Modal className="conversation-delete-modal" title={deleteTitle} headerAction={false}
  heading={<div className="conversation-delete-heading"><span aria-hidden="true"><Trash2 size={19}/></span><h2>{deleteTitle}</h2></div>}
  onClose={cancel} footer={<div className="conversation-delete-actions">
   <Button type="button" kind="secondary" disabled={busy} onClick={cancel}>{t('取消','Cancel')}</Button>
   <Button type="button" kind="danger" busy={busy} onClick={()=>void remove()}>{t('确认删除','Confirm deletion')}</Button>
  </div>}>
  <p>{t(`删除「${removing.name}」后，双方将解除挚友关系，原有会话和聊天记录仍可查看。`,
   `You and ${removing.name} will be removed from each other’s friends list. Your chat history will stay available.`)}</p>
  <ErrorBox message={error}/>
 </Modal>}</>;
}

export function FriendRequestCard({message,mine,state,loading,busy,onAccept,onCancel}:{
 message:Message;mine:boolean;state?:FriendRequestState;loading:boolean;busy:boolean;onAccept:()=>void;onCancel:()=>void;
}){
 const {t}=useApp();
 const known=state?.request?.messageId===message.id;
 const accepted=known&&!!state.request?.acceptedAt;
 const ended=message.data?.friendshipEnded===true;
 const cancelled=message.data?.friendRequestCancelled===true;
 const expired=!known&&!loading&&state?.canCancelRequests===true;
 return <div className="friend-request-card">
  <div className="friend-request-heading">
   <span>{accepted?<Check size={20} aria-hidden="true"/>:<UserRoundPlus size={20} aria-hidden="true"/>}</span>
   <strong>{t('好友申请','Friend request')}</strong>
  </div>
  {ended?<p role="status">{t('挚友关系已解除','Friendship ended')}</p>:
   cancelled?<p role="status">{t('好友申请已取消','Friend request cancelled')}</p>:
   expired?<p role="status">{t('好友申请已失效','Friend request expired')}</p>:
   accepted?<p role="status">{t('已成为挚友','You’re now friends')}</p>:
   mine?<>
    <p>{t('已发送好友申请，等待对方同意','Friend request sent. Waiting for their response.')}</p>
    {known&&state.canCancelRequests&&<Button type="button" kind="secondary" busy={busy} onClick={onCancel}>{t('取消申请','Cancel request')}</Button>}
   </>:
   known&&state.canInteract?<Button type="button" busy={busy} onClick={onAccept}>{t('同意','Accept')}</Button>:
   known?<p>{t('当前无法同意此申请','This request can’t be accepted right now')}</p>:null}
 </div>;
}
