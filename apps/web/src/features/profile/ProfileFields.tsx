import {useEffect,useRef,useState,type InputHTMLAttributes,type ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {CURRENCIES,GENDERS,MAX_PROFILE_AGE,PRICE_UNITS,type Currency,type Gender,type Localized,type PriceRange,type PriceUnit,type User} from '@yotrip/contracts';
import {getSession,send,setSession} from '../../api';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {unitLabels,type Translate} from '../../i18n';
import {Button,ErrorBox,Modal,SaveCancelButtons,SaveClearButtons,type SaveClearAction} from '../../ui';

export type BasicProfileField='name'|'signature'|'gender'|'age'|'quote'|'price';
type DetailsPatch=Partial<Pick<User,'name'|'signature'|'quote'>> & {
 gender?:Gender|null;age?:number|null;showAge?:boolean;priceRange?:PriceRange|null;
};
const genderLabels:Record<Gender,Localized>={
 male:{zh:'男',en:'Male'},female:{zh:'女',en:'Female'},other:{zh:'其他',en:'Other'},
};
export const genderText=(value:Gender|undefined,t:Translate)=>value?t(genderLabels[value].zh,genderLabels[value].en):'';

export function PriceUnitSelect({value,onChange,disabled=false,allowEmpty=false}:{
 value:string;onChange:(value:string)=>void;disabled?:boolean;allowEmpty?:boolean;
}){
 const {t}=useApp();
 const label=t('计价单位','Per');
 const legacyUnit=value&&!PRICE_UNITS.some(unit=>unit===value);
 return <label>{label}
  <select aria-label={label} value={value} disabled={disabled} onChange={event=>onChange(event.target.value)}>
   {allowEmpty&&<option value="">{t('选择计价单位','Choose a unit')}</option>}
   {legacyUnit&&<option value={value} disabled>{value}</option>}
   {PRICE_UNITS.map(unit=><option key={unit} value={unit}>{t(...unitLabels[unit])}</option>)}
  </select>
 </label>;
}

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
 const {t,refreshUser}=useApp();
 const fields={
  name:{label:t('昵称','Nickname'),value:user.name,maxLength:80},
  signature:{label:t('个性签名','Profile signature'),value:user.signature??'',maxLength:100},
  gender:{label:t('性别','Gender'),value:user.gender??'',maxLength:0},
  age:{label:t('年龄','Age'),value:user.age?.toString()??'',maxLength:3},
  quote:{label:t('服务范围','Service scope'),value:user.quote??'',maxLength:100},
  price:{label:t('服务价格','Service pricing'),value:'',maxLength:0},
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
 if(field==='age'&&user.computedAge!=null){
  const visible=user.age!=null;
  return <ProfileFieldSheet title={label} onClose={close}>
   <div className="form-stack">
    <strong>{t('{0} 岁','Age {0}',user.computedAge)}</strong>
    <p className="muted">{t('年龄根据出生日期自动更新。只有你选择公开后，访客才能看见年龄。','Age updates automatically. Visitors only see your age if you choose to share it.')}</p>
    <ErrorBox message={error}/>
    <Button busy={busy} onClick={()=>void save({showAge:!visible})}>{visible?t('隐藏年龄','Hide age'):t('公开年龄','Show age on profile')}</Button>
   </div>
  </ProfileFieldSheet>;
 }
 const age=field==='age';
 const gender=field==='gender';
 const cleaned=value.trim();
 const number=cleaned===''?null:Number(cleaned);
 const invalidNumber=age&&number!==null&&(!Number.isInteger(number)||number<1||number>MAX_PROFILE_AGE);
 const invalid=field==='name'&&!cleaned||invalidNumber;
 const patch:DetailsPatch=gender?{gender:GENDERS.find(option=>option===value)??null}:
  age?{age:number}:{[field]:cleaned};
 const clearPatch=age?{age:null}:field==='quote'?{quote:''}:undefined;
 return <ProfileFieldSheet title={label} onClose={close}>
  <form className="form-stack" onSubmit={event=>{event.preventDefault();if(!invalid)void save(patch);}}>
   {gender?<select aria-label={label} value={value} disabled={busy} onChange={event=>setValue(event.target.value)}>
    <option value="">{t('暂不填写','Prefer not to say')}</option>
    {GENDERS.map(option=><option key={option} value={option}>{genderText(option,t)}</option>)}
   </select>:<DockedProfileInput aria-label={label} value={value} disabled={busy} required={field==='name'} maxLength={maxLength}
    placeholder={field==='quote'?t('例如：城市导览、路线规划','e.g. city tours and itinerary planning'):undefined}
    type={age?'number':'text'} min={age?1:undefined} max={age?MAX_PROFILE_AGE:undefined}
    inputMode={age?'numeric':undefined} enterKeyHint="done" onChange={event=>setValue(event.target.value)}/>}
   {invalidNumber&&<ErrorBox message={t('请输入 1 到 {0} 的整数。','Enter a whole number from 1 to {0}.',MAX_PROFILE_AGE)}/>}
   <ErrorBox message={error}/>
   {clearPatch?<SaveClearButtons pending={pending} saveDisabled={invalid} onClear={()=>void save(clearPatch,'clear')}
    clearLabel={t('清空','Clear')}/>:
    <SaveCancelButtons busy={busy} saveDisabled={invalid} onCancel={close}/>}
  </form>
 </ProfileFieldSheet>;
}

function ProfileRateEditor({initial,pending,error,onSave,onClose}:{
 initial?:PriceRange;pending:SaveClearAction|null;error:string;onSave:(rate:PriceRange|null,action?:SaveClearAction)=>void;onClose:()=>void;
}){
 const {t}=useApp();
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
  <ProfileFieldSheet title={t('服务价格','Service pricing')} onClose={onClose} hidden={!!editing}>
   <form className="form-stack" onSubmit={event=>{
    event.preventDefault();
    if(absent)onSave(null);
    else if(!invalid&&currency&&unit)onSave({min:Number(bounds.min),max:Number(bounds.max),currency,unit});
   }}>
    <div className="profile-rate-actions">
     {(['min','max'] as const).map(bound=><Button key={bound} type="button" kind="secondary" disabled={busy} aria-haspopup="dialog"
      aria-label={boundLabels[bound]} onClick={event=>{boundTrigger.current=event.currentTarget;setDraft(bounds[bound]);setEditing(bound);}}>
      <span>{boundLabels[bound]}</span>{bounds[bound]&&<strong>{bounds[bound]}</strong>}
     </Button>)}
    </div>
    <div className="form-columns">
     <label>{t('币种','Currency')}<select aria-label={t('币种','Currency')} value={currency} disabled={busy} onChange={event=>setCurrency(event.target.value as Currency|'')}>
      <option value="">{t('选择币种','Choose currency')}</option>{CURRENCIES.map(code=><option key={code}>{code}</option>)}
     </select></label>
     <PriceUnitSelect value={unit} disabled={busy} allowEmpty onChange={value=>setUnit(value as PriceUnit|'')}/>
    </div>
    {invalid&&<ErrorBox message={t('请填写完整的区间、币种和计价单位，下限需小于或等于上限。','Complete the range, currency and unit. The minimum must not exceed the maximum.')}/>}
    <ErrorBox message={error}/>
    <SaveClearButtons pending={pending} saveDisabled={invalid||absent&&!initial} onClear={()=>onSave(null,'clear')} clearLabel={t('清空','Clear')}/>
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
