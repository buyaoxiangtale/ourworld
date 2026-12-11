import {useEffect,useRef,useState} from 'react';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {Button,ErrorBox} from '../../ui';

export function EmailCodeField({code,onChange,onSend,disabled=false}:{
 code:string;onChange:(code:string)=>void;onSend:()=>Promise<void>;disabled?:boolean;
}){
 const {t}=useApp();
 const [busy,setBusy]=useState(false);
 const [remaining,setRemaining]=useState(0);
 const [error,setError]=useState('');
 const sending=useRef(false);
 const retryAt=useRef(0);
 useEffect(()=>{
  if(!remaining)return;
  const timer=window.setInterval(()=>setRemaining(Math.max(0,Math.ceil((retryAt.current-Date.now())/1000))),1000);
  return ()=>window.clearInterval(timer);
 },[!!remaining]);
 const sendCode=async()=>{
  if(sending.current||Date.now()<retryAt.current)return;
  sending.current=true;setBusy(true);setError('');
  try{
   await onSend();
   retryAt.current=Date.now()+60_000;
   setRemaining(60);
  }catch(cause){setError(errorMessage(cause));}
  finally{sending.current=false;setBusy(false);}
 };
 return <div className="email-code-field">
  <div className="email-code-entry">
   <label>{t('邮箱验证码','Email verification code')}
    <input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required disabled={disabled}
     value={code} onChange={event=>onChange(event.target.value.replace(/\D/g,''))}/>
   </label>
   <Button type="button" kind="secondary" busy={busy} disabled={disabled||remaining>0} onClick={()=>void sendCode()}>
    {remaining>0?t(`${remaining} 秒后重发`,`Resend in ${remaining}s`):t('发送验证码','Send code')}
   </Button>
  </div>
  {remaining>0&&<p className="muted">{t('请查收邮箱，验证码 10 分钟内有效。','Check your email. Codes are valid for 10 minutes.')}</p>}
  <ErrorBox message={error}/>
 </div>;
}
