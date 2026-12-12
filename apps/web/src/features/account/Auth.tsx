import {BirthDateField,adultDate} from './BirthDate';
import {placeText} from '@yotrip/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CalendarDays, Globe2, Mail, MapPin } from 'lucide-react';
import type { Place, User } from '@yotrip/contracts';
import { getSession, send, setSession, upload } from '../../api';
import type { Session } from '../../session';
import { CityPicker } from '../explore/CityPicker';
import { EmailCodeField } from './EmailCodeField';
import { useApp } from '../../context';
import { errorMessage } from '../../hooks';
import { SignOutButton } from './SignOutButton';
import { Button, ErrorBox, Modal } from '../../ui';
import './onboarding.css';

type Mode = 'login' | 'register' | 'reset';
type VerificationKind = 'guide' | 'agency';
type Identity = 'individual' | VerificationKind;

export function Auth({onClose,onSession,onRequestVerification}:{
 onClose:()=>void;
 onSession:(session:Session)=>void;
 onRequestVerification:(kind:VerificationKind)=>void;
}){
 const {t,locale,user,toast,birthDateEnabled}=useApp();
 const [mode,setMode]=useState<Mode>('login');
 const [stage,setStage]=useState<'credentials'|'profile'|'verification'>('credentials');
 const [email,setEmail]=useState('');
 const [birthDate,setBirthDate]=useState('');
 const [dateConfirmed,setDateConfirmed]=useState(false);
 const needsDate=mode==='register'&&birthDateEnabled;
 const blocked=needsDate&&!adultDate(birthDate);
 const [name,setName]=useState('');
 const [password,setPassword]=useState('');
 const [code,setCode]=useState('');
 const [identity,setIdentity]=useState<Identity|''>('');
 const [avatar,setAvatar]=useState<File>();
 const [city,setCity]=useState<Place>();
 const [bio,setBio]=useState('');
 const [selectingCity,setSelectingCity]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const submitting=useRef(false);
 const avatarUpload=useRef<{file:File;url:string}|undefined>(undefined);
 const awaitingVerification=useRef(user?.verified===false?user.id:undefined);
 useEffect(()=>{
  if(!user?.verified||awaitingVerification.current!==user.id)return;
  awaitingVerification.current=undefined;
  if(stage==='credentials')onClose();
 },[user,stage,onClose]);

 const run=async(operation:()=>Promise<void>)=>{
  if(submitting.current)return;
  submitting.current=true;
  setBusy(true);
  setError('');
  try{await operation();}
  catch(cause){setError(errorMessage(cause));}
  finally{submitting.current=false;setBusy(false);}
 };
 const changeMode=(next:Mode)=>{setMode(next);setDateConfirmed(false);setBirthDate('');setCode('');setError('');setNotice('');};
 const submit=(event:FormEvent)=>{
  event.preventDefault();
  if(mode==='register'&&(blocked||!identity||!name.trim()))return;
  void run(async()=>{
   if(mode==='reset'){
    await send('/auth/reset',{email:email.trim(),code,password});
    setPassword('');
    changeMode('login');
    setNotice(t('密码已更新，请登录。','Password updated. Please sign in.'));
    return;
   }
   const before=getSession()?.clientId;
   const session=await send<Session>(`/auth/${mode}`,{
    email:email.trim(),password,...(mode==='register'?{name:name.trim(),code,...(needsDate&&{birthDate})}:{}),
   });
   if(getSession()?.clientId!==before)return;
   if(mode==='register'){setBirthDate('');setStage('profile');}
   if(!session.user.verified)awaitingVerification.current=session.user.id;
   setPassword('');
   setCode('');
   onSession(session);
   if(mode==='login'&&session.user.verified){
    toast(t('很高兴再次见到你','Welcome to your world'));
    onClose();
   }
  });
 };
 const verify=(event:FormEvent)=>{
  event.preventDefault();
  void run(async()=>{
   const before=getSession();
   if(!before)return;
   const {user:fresh}=await send<{user:User}>('/me/email/verify',{code});
   const current=getSession();
   if(current?.clientId===before.clientId)setSession({...current,user:fresh});
  });
 };
 const next=()=>{
  setError('');
  if(identity==='guide'||identity==='agency')setStage('verification');
  else onClose();
 };
 const saveProfile=(event:FormEvent)=>{
  event.preventDefault();
  void run(async()=>{
   const before=getSession();
   if(!before?.user.verified)return;
   const patch:{avatar?:string;cityIds?:string[];bio?:string}={};
   if(avatar){
    if(avatarUpload.current?.file!==avatar)avatarUpload.current={file:avatar,url:(await upload(avatar)).url};
    patch.avatar=avatarUpload.current.url;
   }
   if(city)patch.cityIds=[city.id];
   if(bio.trim())patch.bio=bio.trim();
   if(Object.keys(patch).length){
    if(getSession()?.clientId!==before.clientId)return;
    const fresh=await send<User>('/me',patch,'PATCH');
    const current=getSession();
    if(current?.clientId!==before.clientId)return;
    setSession({...current,user:fresh});
   }
   next();
  });
 };
 const title=stage==='profile'&&user?.verified?t('完善个人主页','Set up your profile'):
  stage==='verification'?t('资质认证','Professional credentials'):t('欢迎来到 YoTrip','Welcome to YoTrip');
 const close=()=>{if(!submitting.current)onClose();};

 return <div className="app-auth-layer">
  <Modal keyboardForm title={title} onClose={close} hidden={selectingCity} inert={selectingCity}>
   {user&&!user.verified?<form className="auth-form" onSubmit={verify}>
    <span className="auth-symbol"><Mail size={30}/></span>
    <h2>{t('旅程开始前，再一步','One small step before you go')}</h2>
    <p className="muted">{user.email}</p>
    <EmailCodeField key={user.id} code={code} onChange={setCode} disabled={busy} onSend={()=>send('/me/email/code')}/>
    <ErrorBox message={error}/>
    <Button type="submit" busy={busy}>{t('验证邮箱','Verify email')}</Button>
    <SignOutButton kind="ghost" label={t('切换账号','Use another account')}/>
   </form>:stage==='profile'?<form className="form-stack onboarding-profile" onSubmit={saveProfile}>
    <p className="muted">{t('头像、城市和简介会显示在个人主页。你也可以稍后补充。','Your avatar, city and bio appear on your profile. You can add them later.')}</p>
    <label>{t('头像','Avatar')}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
     onChange={event=>setAvatar(event.target.files?.[0])}/></label>
    <div className="onboarding-city">
     <span>{t('所在城市','City')}</span>
     <Button type="button" kind="secondary" disabled={busy} onClick={()=>setSelectingCity(true)}>
      <MapPin size={17}/>{placeText(city?.name,locale)??t('选择城市','Choose a city')}
     </Button>
    </div>
    <label>{t('简介','Bio')}<textarea rows={3} maxLength={5000} value={bio} disabled={busy} onChange={event=>setBio(event.target.value)}/></label>
    <ErrorBox message={error}/>
    <div className="onboarding-actions">
     <Button type="button" kind="secondary" disabled={busy} onClick={next}>{t('跳过','Skip')}</Button>
     <Button type="submit" busy={busy} disabled={!avatar&&!city&&!bio.trim()}>{t('保存并继续','Save and continue')}</Button>
    </div>
   </form>:stage==='verification'&&(identity==='guide'||identity==='agency')?<div className="form-stack">
    <p className="muted">{t('上传一张资质证照片即可认证，其他登录用户可以查看。平台不核验证件。','Share one credential photo to activate your role. Other signed-in users can view it. YoTrip does not verify it.')}</p>
    <div className="onboarding-actions">
     <Button kind="secondary" onClick={close}>{t('稍后认证','Later')}</Button>
     <Button onClick={()=>onRequestVerification(identity)}>{t('现在认证','Add credential')}</Button>
    </div>
   </div>:needsDate&&!dateConfirmed?<form className="auth-form" onSubmit={e=>{e.preventDefault();if(!blocked)setDateConfirmed(true);}}>
    <span className="auth-symbol"><CalendarDays size={30}/></span>
    <h2>{t('请填写出生日期','Enter your date of birth')}</h2>
    <BirthDateField value={birthDate} disabled={busy} onChange={setBirthDate}/>
    <Button disabled={blocked} type="submit">{t('确认并继续','Confirm and continue')}<ArrowRight size={17}/></Button>
    <div className="auth-links">
     <button type="button" onClick={()=>changeMode('login')}>{t('已有账号，登录','Already have an account? Sign in')}</button>
    </div>
   </form>:<form className="auth-form" onSubmit={submit}>
    <span className="auth-symbol"><Globe2 size={32}/></span>
    <h2>{mode==='register'?t('创建账号','Create an account'):mode==='reset'?t('设置新密码','Choose a new password'):t('世界很大，总有人在等你','The world is closer than you think')}</h2>
    {needsDate&&<div className="auth-links"><button type="button" disabled={busy} onClick={()=>{setDateConfirmed(false);setCode('');setError('');}}>
     {t('修改出生日期','Edit date of birth')}
    </button></div>}
    {mode==='register'&&<>
     <label>{t('公开昵称','Public display name')}<input autoComplete="nickname" maxLength={80} value={name}
      disabled={busy} onChange={event=>setName(event.target.value)} required/></label>
     <label>{t('选择身份','Choose an identity')}<select required value={identity} disabled={busy}
      onChange={event=>setIdentity(event.target.value as Identity|'')}>
      <option value="" disabled>{t('请选择身份','Select an identity')}</option>
      <option value="individual">{t('旅行者','Traveler')}</option>
      <option value="guide">{t('专业向导','Professional guide')}</option>
      <option value="agency">{t('旅行社','Travel agency')}</option>
     </select></label>
     {identity&&identity!=='individual'&&<p className="onboarding-identity-note">{t('上传一张资质证照片即可认证。照片对登录用户可见，平台不核验。','Share one credential photo to activate your role. Signed-in users can view it. YoTrip does not verify it.')}</p>}
    </>}
    <label>{t('邮箱','Email')}<input type="email" autoComplete="email" maxLength={254} value={email}
     disabled={busy} onChange={event=>{setEmail(event.target.value);setCode('');}} required/></label>
    {mode!=='login'&&<EmailCodeField key={mode+email.trim().toLowerCase()} code={code} onChange={setCode}
     disabled={busy||blocked||!email.trim()} onSend={()=>send(mode==='register'?'/auth/register/code':'/auth/forgot',{email:email.trim(),...(needsDate&&{birthDate})})}/>}
    <label>{mode==='reset'?t('新密码','New password'):t('密码','Password')}<input type="password" autoComplete={mode==='login'?'current-password':'new-password'}
     minLength={8} maxLength={128} value={password} disabled={busy} onChange={event=>setPassword(event.target.value)} required/></label>
    <ErrorBox message={error}/>
    {notice&&<div className="notice" role="status">{notice}</div>}
    <Button type="submit" busy={busy} disabled={mode==='register'&&(blocked||!identity||!name.trim())}>
     {mode==='login'?t('进入我的世界','Enter my world'):mode==='register'?t('创建账号','Create account'):
      t('更新密码','Update password')}<ArrowRight size={17}/>
    </Button>
    <div className="auth-links">
     <button type="button" disabled={busy} onClick={()=>changeMode(mode==='login'?'register':'login')}>
      {mode==='login'?t('还没有账号？注册','New here? Create account'):t('已有账号，登录','Already have an account? Sign in')}
     </button>
     {mode==='login'&&<button type="button" disabled={busy} onClick={()=>changeMode('reset')}>{t('忘记密码','Forgot password')}</button>}
    </div>
   </form>}
  </Modal>
  {selectingCity&&<CityPicker centered mode="single" initialCityId={city?.id??''}
   onClose={()=>setSelectingCity(false)} onConfirm={chosen=>{setCity(chosen);setSelectingCity(false);}}/>}
 </div>;
}
