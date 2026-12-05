import type {ReactNode} from 'react';
import {useDialogFocus} from '../../useDialogFocus';
import {ProfileEditorBackdrop} from '../../ui';

export function ProfileCardSheet({title,className='',busy=false,onClose,children}:{title:string;className?:string;busy?:boolean;onClose:()=>void;children:ReactNode}){
 const close=()=>{if(!busy)onClose();};const focus=useDialogFocus(close);
 return <ProfileEditorBackdrop onClose={close}>
  <section ref={focus} className={`profile-card-sheet ${className}`} role="dialog" aria-modal="true" aria-label={title}>{children}</section>
 </ProfileEditorBackdrop>;
}
