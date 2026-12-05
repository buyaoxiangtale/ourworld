import {useEffect,useRef,useState,type InputHTMLAttributes,type ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {CURRENCIES,GENDERS,MAX_PROFILE_AGE,PRICE_UNITS,type Currency,type Gender,type Locale,type Localized,type PriceRange,type PriceUnit,type User} from '@yotrip/contracts';
import {getSession,send,setSession} from '../../api';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {unitLabels} from '../../i18n';
import {Button,ErrorBox,Modal,SaveCancelButtons,SaveClearButtons,type SaveClearAction} from '../../ui';

export type BasicProfileField='name'|'signature'|'gender'|'age'|'years'|'quote'|'price';
type DetailsPatch=Partial<Pick<User,'name'|'signature'|'quote'>> & {
 gender?:Gender|null;age?:number|null;experienceYears?:number|null;priceRange?:PriceRange|null;
};
const genderLabels:Record<Gender,Localized>={
 male:{zh:'男',en:'Male'},female:{zh:'女',en:'Female'},other:{zh:'其他',en:'Other'},
};
export const genderText=(value:Gender|undefined,locale:Locale)=>value?genderLabels[value]?.[locale]??'':'';

export function ProfileFieldSheet({title,onClose,children,hidden=false}:{
 title:string;onClose:()=>void;children:ReactNode;hidden?:boolean;
}){
 return <Modal profileEditor hidden={hidden} className="profile-field-editor" title={title} onClose={onClose}>
  {children}
 </Modal>;
}

export function DockedProfileInput({value,...props}:InputHTMLAttributes<HTMLInputElement>&{value:string}){
 const input=useRef<HTMLInputElement>(null);
 const [focusLift,setFocusLift]=useState<number|null>(null);
 const opening=focusLift!==null;
 const webkit=!!window.visualViewport&&navigator.maxTouchPoints>0&&CSS.supports('-webkit-touch-callout','none')&&
  matchMedia('(max-width:800px), (pointer:coarse) and (max-height:540px)').matches;
 useEffect(()=>{
  const viewport=window.visualViewport;
  if(!webkit||!viewport)return;
  let timer:number|undefined,wasOpen=false;
  const sync=()=>{
   const root=document.documentElement;
   const open=root.hasAttribute('data-soft-keyboard');
   const restingHeight=parseFloat(root.style.getPropertyValue('--app-resting-height'))||innerHeight;
   if(wasOpen&&!open&&viewport.height>=restingHeight-2&&document.activeElement===input.current)input.current?.blur();
   wasOpen=open||wasOpen&&document.activeElement===input.current;
   if(!opening)return;
   clearTimeout(timer);
   timer=window.setTimeout(()=>setFocusLift(null),open?120:750);
  };
  sync();
  viewport.addEventListener('resize',sync);
  viewport.addEventListener('scroll',sync);
  return ()=>{
   clearTimeout(timer);
   viewport.removeEventListener('resize',sync);
   viewport.removeEventListener('scroll',sync);
  };
 },[opening,webkit]);
 return <span className="profile-docked-input" data-opening={opening||undefined}>
  {opening&&<span className="profile-docked-input-preview" aria-hidden="true">{value||props.placeholder}</span>}
  <input {...props} value={value} ref={input} style={{...props.style,top:focusLift??undefined}} onBlur={()=>setFocusLift(null)} onMouseDown={event=>{
   if(!webkit||event.button!==0||props.disabled||event.currentTarget===document.activeElement)return;
   event.preventDefault();
   // Keep the caret in the upper part of the viewport while the keyboard opens.
   const top=event.currentTarget.getBoundingClientRect().top-(window.visualViewport?.offsetTop??0);
   flushSync(()=>setFocusLift(Math.min(0,72-top)));
   input.current?.focus({preventScroll:true});
  }}/>
 </span>;
}

export function BasicProfileEditor({field,user,onClose,onSaved}:{
 field:BasicProfileField;user:User;onClose:()=>void;onSaved:()=>void;
}){
 const {t,locale,refreshUser}=useApp();
 const fields={
  name:{label:t('昵称','Nickname'),value:user.name,maxLength:80},
  signature:{label:t('个性签名','Profile signature'),value:user.signature??'',maxLength:100},
  gender:{label:t('性别','Gender'),value:user.gender??'',maxLength:0},
  age:{label:t('年龄','Age'),value:user.age?.toString()??'',maxLength:3},
  years:{label:t('从业年限','Experience'),value:user.experienceYears?.toString()??'',maxLength:2},
  quote:{label:t('服务报价说明','Rate note'),value:user.quote??'',maxLength:100},
  price:{label:t('报价区间','Rates'),value:'',maxLength:0},
 };
 const {label,value:initialValue,maxLength}=fields[field];
 const [value,setValue]=useState(initialValue);
 const [pending,setPending]=useState<SaveClearAction|null>(null);
 const busy=pending!==null;
 const [error,setError]=useState('');
 const saving=useRef(false);
 const close=()=>{if(!saving.current)onClose();};
 const save=async(patch:DetailsPatch,action:SaveClearAction='save')=>{
  const session=getSession();
  if(saving.current||session?.user.id!==user.id)return;
  saving.current=true;
  setPending(action);
  setError('');
  try{
   const updated=await send<User>('/me',patch,'PATCH');
   const current=getSession();
   if(current?.clientId!==session.clientId||current?.user.id!==user.id)return;
   setSession({...current,user:updated});
   onSaved();
   void refreshUser().catch(()=>{});
  }catch(cause){setError(errorMessage(cause));}
  finally{saving.current=false;setPending(null);}
 };
 if(field==='price')return <ProfileRateEditor initial={user.priceRange} pending={pending} error={error}
  onSave={(rate,action)=>void save({priceRange:rate},action)} onClose={close}/>;
 const years=field==='years';
 const age=field==='age';
 const gender=field==='gender';
 const numeric=years||age;
 const minimum=age?1:0;
 const maximum=age?MAX_PROFILE_AGE:90;
 const cleaned=value.trim();
 const number=cleaned===''?null:Number(cleaned);
 const invalidNumber=numeric&&number!==null&&(!Number.isInteger(number)||number<minimum||number>maximum);
 const invalid=field==='name'&&!cleaned||invalidNumber;
 const patch:DetailsPatch=gender?{gender:GENDERS.find(option=>option===value)??null}:
  age?{age:number}:years?{experienceYears:number}:{[field]:cleaned};
 const clearPatch=years?{experienceYears:null}:field==='quote'?{quote:''}:undefined;
 return <ProfileFieldSheet title={label} onClose={close}>
  <form className="form-stack" onSubmit={event=>{event.preventDefault();if(!invalid)void save(patch);}}>
   {gender?<select aria-label={label} value={value} disabled={busy} onChange={event=>setValue(event.target.value)}>
    <option value="">{t('暂不填写','Prefer not to say')}</option>
    {GENDERS.map(option=><option key={option} value={option}>{genderText(option,locale)}</option>)}
   </select>:<DockedProfileInput aria-label={label} value={value} disabled={busy} required={field==='name'} maxLength={maxLength}
    placeholder={field==='quote'?t('例如：含交通与讲解','e.g. transport and guiding included'):undefined}
    type={numeric?'number':'text'} min={numeric?minimum:undefined} max={numeric?maximum:undefined}
    inputMode={numeric?'numeric':undefined} enterKeyHint="done" onChange={event=>setValue(event.target.value)}/>}
   {age&&<p className="muted">{t('选填，填写后会在个人主页展示。','Optional. Your age will be shown on your profile when provided.')}</p>}
   {invalidNumber&&<ErrorBox message={t(`请输入 ${minimum} 到 ${maximum} 的整数。`,`Enter a whole number from ${minimum} to ${maximum}.`)}/>}
   <ErrorBox message={error}/>
   {clearPatch?<SaveClearButtons pending={pending} saveDisabled={invalid} onClear={()=>void save(clearPatch,'clear')}/>:
    <SaveCancelButtons busy={busy} saveDisabled={invalid} onCancel={close}/>}
  </form>
 </ProfileFieldSheet>;
}

function ProfileRateEditor({initial,pending,error,onSave,onClose}:{
 initial?:PriceRange;pending:SaveClearAction|null;error:string;onSave:(rate:PriceRange|null,action?:SaveClearAction)=>void;onClose:()=>void;
}){
 const {t,locale}=useApp();
 const busy=pending!==null;
 const [bounds,setBounds]=useState({min:initial?.min?.toString()??'',max:initial?.max?.toString()??''});
 const [currency,setCurrency]=useState<Currency|''>(initial?.currency??'');
 const [unit,setUnit]=useState<PriceUnit|''>(initial?.unit??'');
 const [editing,setEditing]=useState<'min'|'max'|null>(null);
 const [draft,setDraft]=useState('');
 const boundLabels={min:t('报价下限','Rate from'),max:t('报价上限','Rate to')};
 const absent=!bounds.min&&!bounds.max;
 const validAmount=(amount:string)=>Number.isFinite(Number(amount))&&Number(amount)>=0&&Number(amount)<=1_000_000;
 const invalid=!absent&&(!bounds.min||!bounds.max||!validAmount(bounds.min)||!validAmount(bounds.max)||Number(bounds.min)>Number(bounds.max)||!currency||!unit);
 const draftValid=draft===''||validAmount(draft);
 const boundTrigger=useRef<HTMLButtonElement>(null);
 const closeBound=()=>{
  setEditing(null);
  requestAnimationFrame(()=>boundTrigger.current?.focus({preventScroll:true}));
 };
 return <>
  <ProfileFieldSheet title={t('报价区间','Rates')} onClose={onClose} hidden={!!editing}>
   <form className="form-stack" onSubmit={event=>{
    event.preventDefault();
    if(absent)onSave(null);
    else if(!invalid&&currency&&unit)onSave({min:Number(bounds.min),max:Number(bounds.max),currency,unit});
   }}>
    <div className="profile-rate-actions">
     {(['min','max'] as const).map(bound=><Button key={bound} type="button" kind="secondary" disabled={busy} aria-haspopup="dialog"
      aria-label={boundLabels[bound]} onClick={event=>{boundTrigger.current=event.currentTarget;setDraft(bounds[bound]);setEditing(bound);}}>
      <span>{boundLabels[bound]}</span><strong>{bounds[bound]||t('填写','Add')}</strong>
     </Button>)}
    </div>
    <div className="form-columns">
     <label>{t('币种','Currency')}<select aria-label={t('币种','Currency')} value={currency} disabled={busy} onChange={event=>setCurrency(event.target.value as Currency|'')}>
      <option value="">{t('选择币种','Choose currency')}</option>{CURRENCIES.map(code=><option key={code}>{code}</option>)}
     </select></label>
     <label>{t('计价单位','Per')}<select aria-label={t('计价单位','Per')} value={unit} disabled={busy} onChange={event=>setUnit(event.target.value as PriceUnit|'')}>
      <option value="">{t('选择计价单位','Choose a unit')}</option>{PRICE_UNITS.map(value=><option key={value} value={value}>{unitLabels[value][locale==='zh'?0:1]}</option>)}
     </select></label>
    </div>
    {invalid&&<ErrorBox message={t('请填写完整的区间、币种和计价单位，下限需小于或等于上限。','Complete the range, currency and unit. The minimum must not exceed the maximum.')}/>}
    <ErrorBox message={error}/>
    <SaveClearButtons pending={pending} saveDisabled={invalid||absent&&!initial} onClear={()=>onSave(null,'clear')}/>
   </form>
  </ProfileFieldSheet>
  {editing&&<ProfileFieldSheet title={boundLabels[editing]} onClose={closeBound}>
   <form className="form-stack" onSubmit={event=>{
    event.preventDefault();
    if(draftValid){setBounds({...bounds,[editing]:draft});closeBound();}
   }}>
    <DockedProfileInput type="number" inputMode="decimal" min={0} max={1000000} step="any" enterKeyHint="done"
     aria-label={boundLabels[editing]} value={draft} onChange={event=>setDraft(event.target.value)}/>
    {!draftValid&&<ErrorBox message={t('请输入 0 到 1,000,000 的金额。','Enter an amount from 0 to 1,000,000.')}/>}
    <Button type="submit" disabled={!draftValid}>{t('确定','Done')}</Button>
   </form>
  </ProfileFieldSheet>}
 </>;
}
