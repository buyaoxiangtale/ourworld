import {useId,useRef,useState,type FormEvent} from 'react';
import {getSession,send,setSession} from '../../api';
import {useApp} from '../../context';
import {EmailCodeField} from '../account/EmailCodeField';
import {errorMessage} from '../../hooks';
import {Button,ErrorBox,Modal} from '../../ui';
import type {User} from '@yotrip/contracts';

export type AccountEmailAction='verify'|'password'|'close';

export function AccountEmailDialog({action,email,onClose}:{
 action:AccountEmailAction;email:string;onClose:()=>void;
}){
 const {t,toast}=useApp();
 const [code,setCode]=useState('');
 const [password,setPassword]=useState('');
 const [repeatPassword,setRepeatPassword]=useState('');
 const [repeatBlurred,setRepeatBlurred]=useState(false);
 const mismatchId=useId();
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const submitting=useRef(false);
 const closing=action==='close';
 const changing=action==='password';
 const invalidPassword=changing&&(password.length<8||password!==repeatPassword);
 const mismatch=changing&&repeatPassword.length>0&&password!==repeatPassword&&
  (repeatBlurred||repeatPassword.length>=password.length);
 const title=closing?t('注销账号','Close account'):changing?t('修改密码','Change password'):t('验证邮箱','Verify email');

 const submit=async(event:FormEvent)=>{
  event.preventDefault();
  const before=getSession();
  if(!before||submitting.current||invalidPassword||(closing&&!confirmed))return;
  submitting.current=true;setBusy(true);setError('');
  try{
   if(action==='verify'){
    const {user}=await send<{user:User}>('/me/email/verify',{code});
    const current=getSession();
    if(current?.clientId!==before.clientId)return;
    setSession({...current,user});
    toast(t('邮箱已验证','Email verified'));
   }else{
    if(changing)await send('/auth/reset',{email,code,password});
    else await send('/me/closure',{code});
    const current=getSession();
    if(current&&current.clientId!==before.clientId)return;
    setSession(null);
    toast(changing?t('密码已修改，请重新登录','Password changed. Sign in again.'):t('账号已注销','Account closed'));
   }
   onClose();
  }catch(cause){setError(errorMessage(cause));}
  finally{submitting.current=false;setBusy(false);}
 };
 return <Modal keyboardForm profileEditor={!closing} title={title} onClose={()=>{if(!submitting.current)onClose();}}>
  <form className="form-stack" onSubmit={event=>void submit(event)}>
   <p className="muted">{email}</p>
   {closing&&<p>{t('注销后无法恢复，你的主页和公开内容将下线，历史聊天记录会保留。','Closing is permanent. Your profile and public content will be taken down. Chat history is retained.')}</p>}
   {changing&&<p>{t('改密后，所有设备都需要重新登录。','All devices will need to sign in again after the change.')}</p>}
   <EmailCodeField code={code} onChange={setCode} disabled={busy}
    onSend={()=>changing?send('/auth/forgot',{email}):send(closing?'/me/closure/code':'/me/email/code')}/>
   {changing&&<label>{t('新密码','New password')}<input type="password" autoComplete="new-password" minLength={8} maxLength={128}
    disabled={busy} required value={password} onChange={event=>setPassword(event.target.value)}/></label>}
   {changing&&<label>{t('确认新密码','Confirm new password')}
    <input type="password" autoComplete="new-password" minLength={8} maxLength={128} required
     disabled={busy} value={repeatPassword} aria-invalid={mismatch} aria-describedby={mismatch?mismatchId:undefined}
     onBlur={()=>setRepeatBlurred(true)} onChange={event=>setRepeatPassword(event.target.value)}/>
   </label>}
   {mismatch&&<div id={mismatchId}><ErrorBox message={t('两次输入的密码不一致','Passwords do not match')}/></div>}
   {closing&&<label className="account-closure-confirmation"><input type="checkbox" checked={confirmed} disabled={busy}
    onChange={event=>setConfirmed(event.target.checked)}/><span>{t('我确认注销此账号','I confirm that I want to close this account')}</span></label>}
   <ErrorBox message={error}/>
   <Button type="submit" kind={closing?'danger':'primary'} busy={busy} disabled={code.length!==6||invalidPassword||(closing&&!confirmed)}>
    {closing?t('确认注销','Confirm closure'):changing?t('更新密码','Update password'):title}
   </Button>
  </form>
 </Modal>;
}
