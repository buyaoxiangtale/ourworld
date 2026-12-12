import { createContext, useContext, type RefObject } from 'react';
import type { Locale, TranslationLocale, User } from '@yotrip/contracts';
import type { Translate, TranslationPreference } from './i18n';
export type ToastKind='success'|'error';
export interface AppState {appFrame:RefObject<HTMLDivElement|null>;appViewport:RefObject<HTMLElement|null>;user:User|null;locale:Locale;t:Translate;setLocale:(locale:Locale)=>void;toast:(message:string,kind?:ToastKind,durationMs?:number)=>void;openAuth:()=>void;requireAuth:(action?:()=>void)=>boolean;openProfile:(id:string)=>void;refreshUser:()=>Promise<void>;conversationAdded:(conversationId:string,peerId?:string)=>void;
 translation:{locale:TranslationLocale;preference:TranslationPreference;available:TranslationLocale[];setPreference:(preference:TranslationPreference)=>void};
}
export const AppContext=createContext<AppState>(null!);
export const useApp=()=>useContext(AppContext);
