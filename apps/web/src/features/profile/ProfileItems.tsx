import {useId,useState} from 'react';
import {EDUCATION_LEVELS,type EducationLevel,type User} from '@yotrip/contracts';
import {getSession,send,setSession} from '../../api';
import {CityPicker} from '../../CityPicker';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {Button,ErrorBox,Modal} from '../../ui';

const educationLabels:Record<EducationLevel,[string,string]>={
 'high-school':['高中','High school'],vocational:['中专 / 职业教育','Vocational education'],associate:['大专','Associate degree'],bachelor:['本科','Bachelor’s degree'],master:['硕士','Master’s degree'],doctorate:['博士','Doctorate'],other:['其他','Other'],
};
export const educationText=(user:User,locale:'zh'|'en')=>[user.school,user.educationLevel&&educationLabels[user.educationLevel]?.[locale==='zh'?0:1]].filter(Boolean).join(' · ');

export function EducationDialog({onClose,onDone,initialUser}:{onClose:()=>void;onDone:()=>void;initialUser?:User}){
 const {t,user,refreshUser,toast}=useApp();const fieldId=useId();const initial=initialUser||user;const [school,setSchool]=useState(initial?.school||'');const [level,setLevel]=useState<EducationLevel|''>(initial?.educationLevel||'');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 return <Modal title={t('学校与学历','School & education')} onClose={()=>{if(!busy)onClose();}}><form className="form-stack" onSubmit={async event=>{
  event.preventDefault();setBusy(true);setError('');
  try{const updated=await send<User>('/me',{school:school.trim()||null,educationLevel:level||null},'PATCH');setSession({...getSession()!,user:updated});await refreshUser();toast(t('学校与学历已更新','Education updated'));onDone();}catch(error){setError(errorMessage(error));}finally{setBusy(false);}
 }}><div className="profile-item-field"><label htmlFor={`${fieldId}-school`}>{t('学校','School')}</label><input id={`${fieldId}-school`} name="school" value={school} maxLength={120} onChange={event=>setSchool(event.target.value)} placeholder={t('填写你的学校名称','Your school or university')} disabled={busy}/></div><div className="profile-item-field"><label htmlFor={`${fieldId}-level`}>{t('学历','Education level')}</label><select id={`${fieldId}-level`} value={level} onChange={event=>setLevel(event.target.value as EducationLevel|'')} disabled={busy}><option value="">{t('暂不填写','Prefer not to say')}</option>{EDUCATION_LEVELS.map(value=><option key={value} value={value}>{t(...educationLabels[value])}</option>)}</select></div><ErrorBox message={error}/><Button type="submit" busy={busy}>{t('保存','Save')}</Button></form></Modal>;
}

export function ServiceCitiesPage({onClose,onDone,initialUser}:{onClose:()=>void;onDone:()=>void;initialUser?:User}){
 const {t,user,refreshUser,toast}=useApp();
 return <CityPicker initialCityIds={(initialUser||user)?.cityIds||[]} onClose={onClose} onConfirm={async cityIds=>{const updated=await send<User>('/me',{cityIds},'PATCH');setSession({...getSession()!,user:updated});await refreshUser();toast(t('服务城市已更新','Service cities updated'));onDone();}}/>;
}
