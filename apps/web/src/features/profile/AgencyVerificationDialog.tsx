import {useRef,useState} from 'react';
import {api,send,upload} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad} from '../../hooks';
import {Button,ErrorBox,Modal} from '../../ui';
import type {User} from '@yotrip/contracts';

export function AgencyVerificationDialog({user,onClose,onSubmitted}:{user:User;onClose:()=>void;onSubmitted:()=>void}){
 const {t,refreshUser,toast}=useApp();
 const available=window.isSecureContext;
 const current=useLoad(()=>available?api<{kind:string;status:string;reason?:string}|null>('/verification'):Promise.resolve(null),[available]);
 const [name,setName]=useState('');
 const [description,setDescription]=useState('');
 const [files,setFiles]=useState<File[]>([]);
 const [busy,setBusy]=useState(false);
 const [submitted,setSubmitted]=useState(false);
 const [error,setError]=useState('');
 const uploads=useRef(new Map<File,string>());
 const submitting=useRef(false);
 const application=current.data?.kind==='agency'?current.data:null;
 const approved=user.accountType==='agency'&&user.providerStatus==='approved';
 const pending=submitted||application?.status==='pending';
 const submit=async()=>{
  if(!available||current.loading||current.error||approved||pending||!name.trim()||!description.trim()||!files.length||submitting.current)return;
  submitting.current=true;
  setBusy(true);
  setError('');
  try{
   const fileIds:string[]=[];
   for(const file of files){
    let id=uploads.current.get(file);
    if(!id){id=(await upload(file,'verification')).id;uploads.current.set(file,id);}
    fileIds.push(id);
   }
   await send('/verification',{kind:'agency',name:name.trim(),description:description.trim(),fileIds});
   setSubmitted(true);
   current.reload();
   onSubmitted();
   void refreshUser().catch(()=>{});
   toast(t('旅行社资质已提交人工审核','Agency credentials submitted for manual review'));
  }catch(cause){setError(errorMessage(cause));}
  finally{submitting.current=false;setBusy(false);}
 };
 return <Modal profileEditor title={t('旅行社资质认证','Agency verification')} onClose={()=>{if(!busy)onClose();}}>
  {!available?<p className="muted">{t('请通过 HTTPS 访问后再提交证件。','Open this site over HTTPS to submit documents.')}</p>:<>
   {approved&&<p className="notice">{t('旅行社资质已通过','Agency credentials approved')}</p>}
   {!approved&&pending&&<p className="notice">{t('资质材料正在人工审核','Your documents are under manual review')}</p>}
   {!approved&&!pending&&application?.status==='rejected'&&<p className="notice">{t('上一份申请未通过。','Your last application was declined.')} {application.reason}</p>}
   {!approved&&!pending&&<form className="form-stack" onSubmit={event=>{event.preventDefault();void submit();}}>
    <label>{t('旅行社注册名称','Registered agency name')}<input required maxLength={100} value={name} disabled={busy} onChange={event=>setName(event.target.value)}/></label>
    <label>{t('资质与经营范围说明','Qualification and business scope')}<textarea required rows={3} maxLength={10000} value={description} disabled={busy} onChange={event=>setDescription(event.target.value)}/></label>
    <label>{t('上传旅行社资质','Upload agency credentials')}
     <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple required disabled={busy} onChange={event=>setFiles(Array.from(event.target.files??[]))}/>
    </label>
    <p className="micro-note">{t('审核材料仅供你与有权限的审核人员查看。','Supporting documents are visible only to you and authorized reviewers.')}</p>
    <Button type="submit" busy={busy} disabled={current.loading||!!current.error||!name.trim()||!description.trim()||!files.length}>{t('提交人工审核','Submit for manual review')}</Button>
   </form>}
   <ErrorBox message={error||current.error} retry={current.error?current.reload:undefined}/>
  </>}
 </Modal>;
}
