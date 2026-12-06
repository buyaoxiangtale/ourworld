import {useState} from 'react';
import type {ConversationMember} from '@yotrip/contracts';
import {api,send} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad,useRealtime} from '../../hooks';
import {Avatar,Button,Empty,ErrorBox,Loading,Modal} from '../../ui';

export function BlockList({onClose}:{onClose:()=>void}){
 const {t}=useApp();
 const list=useLoad(()=>api<{items:ConversationMember[]}>('/blocks'));
 const [pending,setPending]=useState<string|null>(null);
 const [unblockError,setUnblockError]=useState('');
 useRealtime(event=>{
  if(event.event==='auth.ready'||event.event==='people-feed.changed')list.reload();
 });

 async function unblock(id:string){
  if(pending)return;
  setPending(id);
  setUnblockError('');
  try{
   await send(`/blocks/${encodeURIComponent(id)}`,undefined,'DELETE');
   list.setData(current=>current&&{items:current.items.filter(person=>person.id!==id)});
   list.reload();
  }catch(error){
   setUnblockError(errorMessage(error));
  }finally{
   setPending(null);
  }
 }

 return <Modal title={t('黑名单','Blocked users')} className="block-list-dialog" onClose={onClose}>
  <ErrorBox message={list.error} retry={list.reload}/>
  <ErrorBox message={unblockError}/>
  {list.data?.items.length?<ul className="block-list">
   {list.data.items.map(person=><li key={person.id}>
    <span aria-hidden="true"><Avatar src={person.avatar} name={person.name}/></span>
    <strong>{person.name}</strong>
    <Button type="button" kind="secondary" busy={pending===person.id} disabled={pending!==null}
     aria-label={t(`解除拉黑 ${person.name}`,`Unblock ${person.name}`)} onClick={()=>void unblock(person.id)}>
     {t('解除拉黑','Unblock')}
    </Button>
   </li>)}
  </ul>:list.error?null:list.data?<Empty title={t('黑名单为空','No blocked users')}/>:<Loading/>}
 </Modal>;
}
