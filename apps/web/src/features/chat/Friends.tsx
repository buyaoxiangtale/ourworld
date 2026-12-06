import {ArrowLeft,Check,ChevronRight,UserRoundPlus} from 'lucide-react';
import type {ConversationMember,FriendRequestState,Message} from '@yotrip/contracts';
import {api} from '../../api';
import {useApp} from '../../context';
import {useLoad,useRealtime} from '../../hooks';
import {Avatar,Button,Empty,ErrorBox,Loading} from '../../ui';

export function FriendsList({onBack,active}:{onBack:()=>void;active:boolean}){
 const {t,openProfile}=useApp();
 const friends=useLoad(()=>api<{items:ConversationMember[]}>('/me/friends'),[active]);
 useRealtime(event=>{
  if(['auth.ready','friendship.changed','activity.changed'].includes(event.event))friends.reload();
 });
 const title=t('我的挚友','My friends');
 return <section className="message-activity" aria-label={title}>
  <div className="message-activity-heading">
   <h2>{title}</h2>
   <Button kind="ghost" onClick={onBack}><ArrowLeft size={15} aria-hidden="true"/>{t('返回会话','Back to chats')}</Button>
  </div>
  <div className="message-activity-content">
   <ErrorBox message={friends.error} retry={friends.reload}/>
   {friends.loading&&!friends.data?<Loading/>:friends.data?.items.length?<ul className="message-activity-list">
    {friends.data.items.map(person=><li className="friend-list-row" key={person.id}>
     <button type="button" onClick={()=>openProfile(person.id)}>
      <span aria-hidden="true"><Avatar src={person.avatar} name={person.name}/></span><strong>{person.name}</strong><ChevronRight size={17} aria-hidden="true"/>
     </button>
    </li>)}
   </ul>:!friends.error&&<Empty title={t('还没有挚友','No friends yet')}
    description={t('在私聊的「更多」菜单中发送好友申请。','Send a friend request from the More menu in a private chat.')}/>}
  </div>
 </section>;
}

export function FriendRequestCard({message,mine,state,loading,busy,onAccept,onCancel}:{
 message:Message;mine:boolean;state?:FriendRequestState;loading:boolean;busy:boolean;onAccept:()=>void;onCancel:()=>void;
}){
 const {t}=useApp();
 const known=state?.request?.messageId===message.id;
 const accepted=known&&!!state.request?.acceptedAt;
 const cancelled=message.data?.friendRequestCancelled===true||!known&&!loading&&state?.canCancelRequests===true;
 return <div className="friend-request-card">
  <div className="friend-request-heading">
   <span>{accepted?<Check size={20} aria-hidden="true"/>:<UserRoundPlus size={20} aria-hidden="true"/>}</span>
   <strong>{t('好友申请','Friend request')}</strong>
  </div>
  {cancelled?<p role="status">{t('好友申请已取消','Friend request cancelled')}</p>:
   accepted?<p role="status">{t('已成为挚友','You’re now friends')}</p>:
   mine?<>
    <p>{t('已发送好友申请，等待对方同意','Friend request sent. Waiting for their response.')}</p>
    {known&&state.canCancelRequests&&<Button type="button" kind="secondary" busy={busy} onClick={onCancel}>{t('取消申请','Cancel request')}</Button>}
   </>:
   known&&state.canInteract?<Button type="button" busy={busy} onClick={onAccept}>{t('同意','Accept')}</Button>:
   known?<p>{t('当前无法同意此申请','This request can’t be accepted right now')}</p>:null}
 </div>;
}
