import type {Translate} from '../../i18n';
import {useId,useState} from 'react';
import {EDUCATION_LEVELS,type EducationLevel,type User} from '@yotrip/contracts';
import {getSession,send,setSession} from '../../api';
import {CityPicker} from '../explore/CityPicker';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {ErrorBox,SaveCancelButtons} from '../../ui';
import {DockedProfileInput,ProfileFieldSheet} from './ProfileFields';

const educationLabels:Record<EducationLevel,[string,string]>={
 'high-school':['高中','High school'],vocational:['中专 / 职业教育','Vocational education'],associate:['大专','Associate degree'],bachelor:['本科','Bachelor’s degree'],master:['硕士','Master’s degree'],doctorate:['博士','Doctorate'],other:['其他','Other'],
};
export const educationText=(user:User,t:Translate)=>[user.school,user.educationLevel&&t(...educationLabels[user.educationLevel])].filter(Boolean).join(' · ');

export function EducationDialog({onClose,onDone,initialUser}:{onClose:()=>void;onDone:()=>void;initialUser?:User}){
 const {t,user}=useApp();
 const fieldId=useId();
 const initial=initialUser||user;
 const [school,setSchool]=useState(initial?.school||'');
 const [level,setLevel]=useState<EducationLevel|''>(initial?.educationLevel||'');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const close=()=>{if(!busy)onClose();};

 const saveEducation=async()=>{
  const session=getSession();
  if(busy||!session||session.user.id!==initial?.id)return;
  const patch={school:school.trim()||null,educationLevel:level||null};
  setBusy(true);
  setError('');
  try{
   const updated=await send<User>('/me',patch,'PATCH');
   const current=getSession();
   if(current?.clientId!==session.clientId||current?.user.id!==session.user.id)return;
   setSession({...current,user:updated});
   onDone();
  }catch(cause){setError(errorMessage(cause));}
  finally{setBusy(false);}
 };

 return <ProfileFieldSheet title={t('学校与学历','School & education')} onClose={close}>
  <form className="form-stack" onSubmit={event=>{event.preventDefault();void saveEducation();}}>
   <div className="profile-item-field">
    <label htmlFor={`${fieldId}-school`}>{t('学校','School')}</label>
    <DockedProfileInput id={`${fieldId}-school`} name="school" value={school} maxLength={120}
     onChange={event=>setSchool(event.target.value)} placeholder={t('填写你的学校名称','Your school or university')} disabled={busy}/>
   </div>
   <div className="profile-item-field">
    <label htmlFor={`${fieldId}-level`}>{t('学历','Education level')}</label>
    <select id={`${fieldId}-level`} value={level} onChange={event=>setLevel(event.target.value as EducationLevel|'')} disabled={busy}>
     <option value="">{t('暂不填写','Prefer not to say')}</option>
     {EDUCATION_LEVELS.map(value=><option key={value} value={value}>{t(...educationLabels[value])}</option>)}
    </select>
   </div>
   <ErrorBox message={error}/>
   <SaveCancelButtons busy={busy} onCancel={close}/>
  </form>
 </ProfileFieldSheet>;
}

export function ServiceCitiesPage({onClose,onDone,initialUser,active}:{onClose:()=>void;onDone:()=>void;initialUser?:User;active:boolean}){
 const {t,user}=useApp();
 const initial=initialUser||user;
 return <CityPicker active={active} allowClear title={t('所在城市','Base cities')} description={t('选择你所在的城市','Select the cities where you are based')}
  initialCityIds={initial?.cityIds||[]} onClose={onClose} onConfirm={async cityIds=>{
  const session=getSession();
  if(!session||session.user.id!==initial?.id)return;
  const updated=await send<User>('/me',{cityIds},'PATCH');
  const current=getSession();
  if(current?.clientId!==session.clientId||current?.user.id!==session.user.id)return;
  setSession({...current,user:updated});
  onDone();
 }}/>;
}
