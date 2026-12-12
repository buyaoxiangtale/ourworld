import { useEffect, useRef, useState } from 'react';
import { Languages } from 'lucide-react';
import { TranslationError, type TranslationIssue, type TranslationLocale } from '@yotrip/contracts';
import { ApiError } from '../../api';
import { useApp } from '../../context';
const translateLabel:Record<TranslationLocale,string>={
 zh:'翻译成中文','zh-TW':'翻譯成繁體中文',en:'Translate to English',es:'Traducir al español',fr:'Traduire en français',de:'Auf Deutsch übersetzen',
};

export class SourceChanged extends Error {}
type Issue = TranslationIssue | 'pending' | 'changed';
type Result<T> = {key:string; value?:T; show?:boolean; same?:boolean; busy?:boolean; issue?:Issue};
const apiIssues:Partial<Record<string,Issue>> = {
  RATE_LIMITED:'quota', TRANSLATION_QUOTA:'quota', TRANSLATION_TIMEOUT:'timeout', TRANSLATION_NETWORK:'network',
};

export function sameText(left:string, right:string) {
  const normalize=(text:string)=>text.trim().replace(/\r\n?/g,'\n').normalize();
  return normalize(left)===normalize(right);
}

export function useTranslation<T>(locale:TranslationLocale, identity:unknown[], load:(signal:AbortSignal)=>Promise<T | undefined>, same:(value:T)=>boolean, prepared?:T) {
  const {t} = useApp();
  const key = JSON.stringify([locale,...identity]);
  const [result, setResult] = useState<Result<T>>();
  const current = result?.key === key ? result : undefined;
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => {active.current?.abort(); active.current=null;}, [key]);

  async function toggle() {
    if (current?.value !== undefined) {setResult({...current, show:!current.show}); return;}
    if (active.current) return;
    const controller = new AbortController();
    active.current=controller;
    const timeout = window.setTimeout(()=>controller.abort(),90000);
    setResult({key,busy:true});
    try {
      const value=prepared ?? await load(controller.signal);
      if (active.current !== controller) return;
      if (controller.signal.aborted) throw new TranslationError('timeout');
      if (value === undefined) setResult({key,issue:'pending'});
      else if (same(value)) setResult({key,same:true});
      else setResult({key,value,show:true});
    } catch (error) {
      if (active.current === controller) {
        const issue=controller.signal.aborted?'timeout':error instanceof SourceChanged?'changed':
          error instanceof ApiError?apiIssues[error.code]??'service':error instanceof TranslationError?error.issue:'service';
        setResult({key,issue});
      }
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) active.current=null;
    }
  }
  const messages:Record<Issue,string> = {
    pending:t('译文正在准备，请稍后再试。','Your translation is being prepared. Please try again shortly.'),
    changed:t('原文已更新，请重新打开查看。','The original has changed. Reopen it to see the latest version.'),
    network:t('连接不上翻译服务，请检查网络后重试。','Could not reach the translation service. Check your connection and try again.'),
    timeout:t('翻译超时，请重试。','Translation timed out. Please try again.'),
    quota:t('在线翻译已达到服务限额，请稍后再试。','The translation service has reached its limit. Please try again later.'),
    service:t('暂时无法读取译文，请稍后再试。','Translation is unavailable. Please try again later.'),
  };
  if (prepared!==undefined?same(prepared):current?.same) return {button:null,value:undefined,error:null};
  const label=current?.busy?t('翻译中…','Translating…'):
    current?.show?t('查看原文','Show original'):current?.issue?t('重新翻译','Retry translation'):translateLabel[locale];
  const button=<button className="profile-translate" type="button" disabled={current?.busy} aria-pressed={!!current?.show} onClick={()=>void toggle()}>
    <Languages size={15} aria-hidden="true"/>{label}
  </button>;
  return {value:current?.show?current.value:undefined,button,error:current?.issue?<small role="status" className="translation-error">{messages[current.issue]}</small>:null};
}
