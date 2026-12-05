import {useRef,useState} from 'react';
import {api,send,upload} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad} from '../../hooks';
import {Button,ErrorBox,Modal} from '../../ui';
import type {User} from '@yotrip/contracts';

export function GuideVerificationDialog({user,eligible,onClose,onSubmitted}:{
 user:User;
 eligible:boolean;
 onClose:()=>void;
 onSubmitted:()=>void;
}){
 const {t,refreshUser,toast}=useApp();
 const available=eligible&&user.guideVerified!==undefined&&window.isSecureContext;
 const current=useLoad(()=>available?api<{kind:string;status:string;reason?:string}|null>('/verification'):Promise.resolve(null),[available]);
 const [name,setName]=useState(user.name);
 const [description,setDescription]=useState('');
 const [license,setLicense]=useState<File>();
 const [identity,setIdentity]=useState<File>();
 const [consent,setConsent]=useState(false);
 const [submitted,setSubmitted]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const submittedFiles=useRef(new Map<File,string>());
 const submitting=useRef(false);
 const application=current.data?.kind==='guide'?current.data:null;
 const pending=submitted||application?.status==='pending';
 const approved=user.guideVerified||application?.status==='approved';
 const uploadDocument=async(file:File)=>{
  const previous=submittedFiles.current.get(file);
  if(previous)return previous;
  const {id}=await upload(file,'verification');
  submittedFiles.current.set(file,id);
  return id;
 };
 const submit=async()=>{
  if(!available||current.loading||current.error||pending||approved||!license||!name.trim()||!description.trim()||!consent||submitting.current)return;
  submitting.current=true;
  setBusy(true);setError('');
  try{
   const licenseId=await uploadDocument(license);
   const identityId=identity?await uploadDocument(identity):undefined;
   await send('/verification',{kind:'guide',name:name.trim(),description:description.trim(),
    guideDocuments:{licenseId,identityId},consent});
   setSubmitted(true);
   current.reload();
   onSubmitted();
   toast(t('向导资质已提交人工审核','Guide application submitted for manual review'));
   void refreshUser().catch(()=>{});
  }catch(cause){setError(errorMessage(cause));}
  finally{submitting.current=false;setBusy(false);}
 };
 return <Modal title={t('认证向导','Guide verification')} onClose={()=>{if(!busy)onClose();}}>
  {!eligible?<p className="muted">{t('已保存为「个人」类型的账号可以申请向导认证。旅行社请在「身份与服务审核」提交资质。','Guide verification is for accounts saved as Individual. Travel agencies can submit credentials under Identity & service review.')}</p>:
   !available?<p className="muted">{window.isSecureContext?t('向导认证暂未开放。','Guide verification is not available yet.'):
   t('请通过 HTTPS 访问后再提交证件。','Open this site over HTTPS to submit documents.')}</p>:<>
   {approved&&<p className="notice">{t('向导认证已通过','Guide verification approved')}</p>}
   {!approved&&pending&&<p className="notice">{t('资质材料正在人工审核','Your documents are under manual review')}</p>}
   {!approved&&!pending&&application?.status==='rejected'&&<p className="notice">
    {t('上一份申请未通过。','Your last application was declined.')} {application.reason}
   </p>}
   {!approved&&!pending&&<form className="form-stack" onSubmit={event=>{event.preventDefault();void submit();}}>
    <label>{t('真实姓名','Full name')}<input required maxLength={100} value={name} disabled={busy} onChange={event=>setName(event.target.value)}/></label>
    <label>{t('执业地区与资质说明','Region and qualifications')}<textarea required maxLength={10000} rows={3} value={description} disabled={busy} onChange={event=>setDescription(event.target.value)}/></label>
    <label>{t('导游证或当地执业凭证','Guide licence or local credential')}
     <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required disabled={busy} onChange={event=>setLicense(event.target.files?.[0])}/>
    </label>
    <label>{t('身份证明（审核需要时补充）','Proof of identity (if requested)')}
     <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={event=>setIdentity(event.target.files?.[0])}/>
    </label>
    <label className="guide-verification-consent">
     <input type="checkbox" checked={consent} disabled={busy} onChange={event=>setConsent(event.target.checked)}/>
     <span>{t('我单独同意将这些证件用于人工核验身份及执业资质。审核人员可查看材料，个人主页只展示认证结果。','I consent to these documents being used for manual identity and credential checks. Reviewers can see the documents. My profile displays only the result.')}</span>
    </label>
    <Button type="submit" busy={busy} disabled={current.loading||!!current.error||!license||!name.trim()||!description.trim()||!consent}>{t('提交人工审核','Submit for manual review')}</Button>
   </form>}
   <ErrorBox message={error||current.error} retry={current.error?current.reload:undefined}/>
  </>}
 </Modal>;
}
