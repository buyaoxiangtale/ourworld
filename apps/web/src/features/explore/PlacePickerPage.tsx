import type {ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,Check,MapPin,Search,X,type LucideIcon} from 'lucide-react';
import {useApp} from '../../context';
import {IconButton,ProfileEditorBackdrop} from '../../ui';
import {useDialogFocus} from '../../useDialogFocus';

export function PlacePickerPage({title,description,onClose,centered=false,modal=centered,active=true,busy=false,
 search,children}:{
 title:string;description?:string;onClose:()=>void;centered?:boolean;modal?:boolean;active?:boolean;busy?:boolean;
 search:{label:string;placeholder:string;value:string;onChange:(query:string)=>void;maxLength?:number};children:ReactNode;
}){
 const {t,appViewport}=useApp();
 const focus=useDialogFocus(onClose,active,modal);
 const dialog=<section ref={focus} className={`service-cities-page${centered?' profile-editor-picker':modal?'':' city-picker-page'}`}
  hidden={!active} role="dialog" aria-modal={modal} aria-label={title}>
  <header className="service-cities-header">
   <IconButton label={t('返回','Back')} disabled={busy} onClick={onClose}><ArrowLeft size={22}/></IconButton>
   <div><h2>{title}</h2>{description&&<span>{description}</span>}</div>
  </header>
  <div className="service-cities-search">
   <Search size={19} aria-hidden="true"/><input type="search" aria-label={search.label} placeholder={search.placeholder}
    maxLength={search.maxLength} value={search.value} disabled={busy} onChange={event=>search.onChange(event.target.value)}/>
   {search.value&&<IconButton label={t('清空搜索','Clear search')} disabled={busy} onClick={()=>search.onChange('')}><X size={17}/></IconButton>}
  </div>
  {children}
 </section>;
 return centered?(active?<ProfileEditorBackdrop onClose={onClose}>{dialog}</ProfileEditorBackdrop>:null):createPortal(dialog,appViewport.current??document.body);
}

export function PlacePickerRow({label,description,icon:Icon=MapPin,selected,multiple=false,disabled,onClick}:{
 label:string;description?:string;icon?:LucideIcon;selected:boolean;multiple?:boolean;disabled?:boolean;onClick:()=>void;
}){
 return <button type="button" className="service-city-row" role={multiple?'checkbox':undefined}
  aria-checked={multiple?selected:undefined} aria-pressed={multiple?undefined:selected}
  aria-label={`${label}${description?` · ${description}`:''}`} disabled={disabled} onClick={onClick}>
  <span className="service-city-mark" aria-hidden="true"><Icon size={19}/></span>
  <span className="service-city-copy"><strong>{label}</strong>{description&&<small>{description}</small>}</span>
  <span className={`service-city-check ${selected?'is-selected':''}`} aria-hidden="true">{selected&&<Check size={16}/>}</span>
 </button>;
}
