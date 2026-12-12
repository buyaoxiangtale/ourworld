import {useState,type FormEvent} from 'react';
import {categories} from './Safety';
import {send} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useCreationRequests} from '../../hooks';
import {Button,ErrorBox,Modal} from '../../ui';

export function ReportDialog({targetType,targetId,onClose}:{targetType:'user'|'post'|'message'|'comment'|'package';targetId:string;onClose:()=>void}){
 const {t,requireAuth,toast,user,safetyEnabled}=useApp();
 const [category,setCategory]=useState('other');
 const notice=safetyEnabled&&!user?.verified&&['post','comment','package'].includes(targetType);
 const requests=useCreationRequests();
 const [reason,setReason]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');

 const submit=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  if(!notice&&!requireAuth())return;
  const payload={targetType,targetId,reason:reason.trim(),...(safetyEnabled&&{category})};
  setBusy(true);
  setError('');
  try{
   if(notice)await send('/notices',payload);
   else await send('/reports',{...payload,requestId:requests.idFor(payload)});
   requests.complete(payload);
   toast(t('已提交，平台会查看这条举报','Report submitted for review'));
   onClose();
  }catch(cause){setError(errorMessage(cause));}
  finally{setBusy(false);}
 };

 return <Modal keyboardForm title={t('告诉我们发生了什么','Tell us what happened')} onClose={onClose}>
  <form className="form-stack" onSubmit={submit}>
   {safetyEnabled&&<label>{t('举报类型','Report category')}<select value={category} onChange={e=>setCategory(e.target.value)}>
    {Object.entries(categories).map(([key,value])=><option key={key} value={key}>{t(...value)}</option>)}
   </select></label>}
   <label>{t('原因和必要说明','Reason and details')}<textarea value={reason} onChange={event=>setReason(event.target.value)} required rows={5} maxLength={4000}/></label>
   <ErrorBox message={error}/>
   <Button type="submit" busy={busy}>{t('提交举报','Submit report')}</Button>
  </form>
 </Modal>;
}
