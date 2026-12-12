import {ageAt,MINIMUM_AGE,type User} from '@yotrip/contracts';
import {useId,useState} from 'react';
import {CalendarDays} from 'lucide-react';
import {getSession,send,setSession,signOut} from '../../api';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {Button,ErrorBox,Modal} from '../../ui';

export const adultDate=(value:string)=>(ageAt(value)??-1)>=MINIMUM_AGE;

export function BirthDateField({value,onChange,disabled}:{value:string;onChange:(v:string)=>void;disabled:boolean}){
 const {t}=useApp();
 const hint=useId();
 const invalid=!!value&&!adultDate(value);
 return <div className="birth-date">
  <label>{t('出生日期','Date of birth')}
   <input type="date" autoComplete="bday" required disabled={disabled} value={value}
    max={new Date().toISOString().slice(0,10)} aria-describedby={hint} aria-invalid={invalid}
    onChange={event=>onChange(event.target.value)}/>
  </label>
  <small id={hint}>{t('出生日期仅用于确认和计算年龄，不会公开。提交后无法自行修改。','Your birth date stays private and is used to check and calculate your age. You cannot edit it after submission.')}</small>
  {invalid&&<ErrorBox message={ageAt(value)===null?t('请输入有效的出生日期。','Enter a valid date of birth.'):t('须年满 18 周岁才能使用此账号。','You must be at least 18 to use this account.')}/>}
 </div>;
}

export function BirthDateGate(){
 const {t}=useApp();
 const [value,setValue]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');

 const submit=async()=>{
  const before=getSession();
  if(!before||busy||!adultDate(value))return;
  setBusy(true);setError('');
  try{
   const user=await send<User>('/me/birth-date',{birthDate:value});
   const current=getSession();
   if(current?.clientId===before.clientId)setSession({...current,user});
  }catch(e){setError(errorMessage(e));}finally{setBusy(false);}
 };
 return <div className="app-auth-layer">
  <Modal title={t('确认年龄','Confirm your age')} onClose={()=>{}} headerAction={<span/>} keyboardForm>
   <form className="auth-form" onSubmit={e=>{e.preventDefault();void submit();}}>
    <span className="auth-symbol"><CalendarDays size={30}/></span>
    <h2>{t('请填写出生日期','Enter your date of birth')}</h2>
    <BirthDateField value={value} onChange={v=>{setValue(v);setError('');}} disabled={busy}/>
    <ErrorBox message={error}/>
    <Button type="submit" busy={busy} disabled={!adultDate(value)}>{t('确认并继续','Confirm and continue')}</Button>
    <Button type="button" kind="secondary" disabled={busy} onClick={()=>void signOut()}>{t('退出登录','Sign out')}</Button>
   </form>
  </Modal>
 </div>;
}
