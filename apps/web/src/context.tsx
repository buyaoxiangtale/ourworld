import { createContext, useContext, type RefObject } from 'react';
import type { TranslationLocale, User } from '@yotrip/contracts';
import type { Translate } from './i18n';
export type ToastKind='success'|'error';
export interface AppState {birthDateEnabled:boolean;safetyEnabled:boolean;appFrame:RefObject<HTMLDivElement|null>;appViewport:RefObject<HTMLElement|null>;user:User|null;locale:TranslationLocale;t:Translate;setLocale:(locale:TranslationLocale)=>void;toast:(message:string,kind?:ToastKind,durationMs?:number)=>void;openAuth:()=>void;requireAuth:(action?:()=>void)=>boolean;openProfile:(id:string)=>void;refreshUser:()=>Promise<void>;conversationAdded:(conversationId:string,peerId?:string)=>void;
}
export const AppContext=createContext<AppState>(null!);
export const useApp=()=>useContext(AppContext);
