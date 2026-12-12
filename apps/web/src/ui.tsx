import {useApp} from './context';
import {useDialogFocus} from './useDialogFocus';
import {createPortal} from 'react-dom';
import { X, ArrowLeft, AlertCircle, Image as ImageIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type HTMLAttributes, type ImgHTMLAttributes } from 'react';
function useDialogPointer(onClose:()=>void):HTMLAttributes<HTMLDivElement>{
 const pressed=useRef<EventTarget|null>(null);
 return {
  onPointerDownCapture:event=>{pressed.current=event.target;},
  onPointerCancelCapture:()=>{pressed.current=null;},
  // A touch on the globe can open a sheet before its compatibility click arrives.
  // Ignore that click throughout the new overlay, including its close controls.
  // Keyboard and assistive-technology clicks have detail 0 and remain available.
  onClickCapture:event=>{if(event.detail>0&&!pressed.current){event.preventDefault();event.stopPropagation();}},
  onClick:event=>{const started=pressed.current;pressed.current=null;if(event.target===event.currentTarget&&(event.detail===0||started===event.currentTarget))onClose();}
 };
}
export function Button({children,kind='primary',busy=false,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{kind?:'primary'|'secondary'|'ghost'|'danger';busy?:boolean}){return <button {...props} className={`button ${kind} ${props.className||''}`} disabled={props.disabled||busy}>{busy&&<EarthSpinner small/>}{children}</button>;}
export type SaveClearAction='save'|'clear';
export function SaveClearButtons({pending,saveDisabled,onSave,onClear,clearLabel}:{
 pending:SaveClearAction|null;saveDisabled?:boolean;onSave?:()=>void;onClear:()=>void;clearLabel?:string;
}){
 const {t}=useApp();
 return <div className="form-columns">
  <Button type={onSave?'button':'submit'} busy={pending==='save'} disabled={!!pending||saveDisabled} onClick={onSave}>
   {t('保存','Save')}
  </Button>
  <Button type="button" kind="secondary" busy={pending==='clear'} disabled={!!pending} onClick={onClear}>
   {clearLabel??t('清空资料','Clear details')}
  </Button>
 </div>;
}
export function SaveCancelButtons({busy,saveDisabled,onCancel}:{
 busy:boolean;saveDisabled?:boolean;onCancel:()=>void;
}){
 const {t}=useApp();
 return <div className="form-columns">
  <Button type="submit" busy={busy} disabled={saveDisabled}>{t('保存','Save')}</Button>
  <Button type="button" kind="secondary" disabled={busy} onClick={onCancel}>{t('取消','Cancel')}</Button>
 </div>;
}
export function IconButton({children,label,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string}){return <button {...props} className={`icon-button ${props.className||''}`} aria-label={label} title={label}>{children}</button>;}
export function ProfileEditorBackdrop({children,onClose}:{children:ReactNode;onClose:()=>void}){
 const {appFrame}=useApp();
 const pointer=useDialogPointer(onClose);
 return createPortal(<div className="profile-editor-backdrop keyboard-form" {...pointer}>{children}</div>,appFrame.current??document.body);
}
export function Modal({title,heading,headerAction,children,onClose,wide=false,back=false,inert=false,hidden=false,keyboardForm=false,profileEditor=false,className='',footer,modal=true}:{title:string;heading?:ReactNode;headerAction?:ReactNode;children:ReactNode;onClose:()=>void;wide?:boolean;back?:boolean;inert?:boolean;hidden?:boolean;keyboardForm?:boolean;profileEditor?:boolean;className?:string;footer?:ReactNode;modal?:boolean}){
 const {t,appFrame}=useApp();const focus=useDialogFocus(onClose,!hidden,modal),pointer=useDialogPointer(onClose);
 const frame=<div className={`modal-backdrop${keyboardForm||profileEditor?' keyboard-form':''}${profileEditor?' profile-editor-backdrop':''}`} hidden={hidden} inert={inert} {...pointer}><section ref={focus} className={`modal ${wide?'wide':''} ${className}`} role="dialog" aria-modal={modal} aria-label={title}>
  <header className="modal-header">
   {back&&<IconButton label={t('返回','Back')} onClick={onClose}><ArrowLeft size={21}/></IconButton>}
   {heading??<h2>{title}</h2>}
   {headerAction??(!back&&<IconButton label={t('关闭','Close')} onClick={onClose}><X size={21}/></IconButton>)}
  </header>
  <div className="modal-body">{children}</div>{footer&&<footer className="modal-footer">{footer}</footer>}
 </section></div>;
 return profileEditor?createPortal(frame,appFrame.current??document.body):frame;
}
export function Sheet({children,onClose,label,className='',active=true,modal=true}:{children:ReactNode;onClose:()=>void;label:string;className?:string;active?:boolean;modal?:boolean}){const {t}=useApp();const focus=useDialogFocus(onClose,active,modal),pointer=useDialogPointer(onClose);return <div className="sheet-backdrop" {...pointer}><section ref={focus} className={`bottom-sheet ${className}`} role="dialog" aria-modal={modal} aria-label={label}><button className="sheet-handle" onClick={onClose} aria-label={t('收起','Dismiss')}/><div className="sheet-body">{children}</div></section></div>;}
export function ErrorBox({message,retry}:{message:string;retry?:()=>void}){const {t}=useApp();if(!message)return null;return <div className="error-box" role="alert"><AlertCircle size={18}/><span>{message}</span>{retry&&<button type="button" onClick={retry}>{t('重试','Retry')}</button>}</div>;}
export function EarthSpinner({small=false}:{small?:boolean}){return <span className={small?'earth-spinner small':'earth-spinner'} aria-hidden="true"/>;}
// Keep in sync with the static splash in starlight.css.
const loadingDelay=800;
export function Loading({active=true,className='loading',label,showLabel=false,small=false,fromNavigationStart=false}:{
 active?:boolean;className?:string;label?:string;showLabel?:boolean;small?:boolean;fromNavigationStart?:boolean;
}={}){
 const {t}=useApp();
 const [visible,setVisible]=useState(()=>fromNavigationStart&&performance.now()>=loadingDelay);
 useEffect(()=>{
  if(!active){setVisible(false);return;}
  const remaining=fromNavigationStart?loadingDelay-performance.now():loadingDelay;
  if(remaining<=0){setVisible(true);return;}
  const timer=window.setTimeout(()=>setVisible(true),remaining);
  return ()=>window.clearTimeout(timer);
 },[active,fromNavigationStart]);
 if(!active||!visible)return null;
 const message=label??t('加载中','Loading');
 return <div className={className} role="status" aria-label={showLabel?undefined:message}>
  <EarthSpinner small={small}/>{showLabel&&<span>{message}</span>}
 </div>;
}
export function Empty({title,description,action}:{title:string;description?:string;action?:ReactNode}){return <div className="empty"><span className="empty-orbit">✦</span><h3>{title}</h3>{description&&<p>{description}</p>}{action}</div>;}
export function PageHeader({title,eyebrow,subtitle,back,actions}:{title:string;eyebrow?:string;subtitle?:ReactNode;back?:()=>void;actions?:ReactNode}){const {t}=useApp();return <header className="page-header"><div className="header-main">{back&&<IconButton label={t('返回','Back')} onClick={back}><ArrowLeft size={21}/></IconButton>}<div>{eyebrow&&<span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{subtitle}</div></div><div className="header-actions">{actions}</div></header>;}
export function Avatar({src,name,size='medium'}:{src?:string;name:string;size?:'small'|'medium'|'large'}){const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[src]);return src&&!failed?<img className={`avatar ${size}`} src={src} alt={name} onError={()=>setFailed(true)}/>:<span className={`avatar placeholder ${size}`} aria-label={name}>{name.slice(0,1)}</span>;}
export function Cover({src,thumbnail,alt,className='',loading='lazy',fetchPriority,onLoad}:{src?:string;thumbnail?:string;alt:string;className?:string}&Pick<ImgHTMLAttributes<HTMLImageElement>,'loading'|'fetchPriority'|'onLoad'>){
 const [failed,setFailed]=useState<'thumbnail'|'image'|null>(null);
 useEffect(()=>setFailed(null),[src,thumbnail]);
 const preview=failed!=='thumbnail'?thumbnail:undefined;
 return src&&failed!=='image'?<img className={`cover ${className}`} src={preview||src} alt={alt} loading={loading} fetchPriority={fetchPriority}
  decoding={thumbnail?'async':undefined} onLoad={onLoad} onError={()=>setFailed(preview?'thumbnail':'image')}/>
  :<div className={`cover no-image ${className}`} role="img" aria-label={alt}><ImageIcon size={30}/></div>;
}
