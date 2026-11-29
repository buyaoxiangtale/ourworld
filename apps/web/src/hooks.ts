import { useCallback, useEffect, useRef, useState } from 'react';
import {ApiError} from './api';
import {readLocale,translator} from './i18n';
import type { RealtimeEvent } from '@ourworld/contracts';
export function useLoad<T>(loader:()=>Promise<T>,deps:unknown[]=[]){
  const ref=useRef(loader);ref.current=loader;const [serial,setSerial]=useState(0);const [data,setData]=useState<T>();const [failure,setFailure]=useState<{cause:unknown}>();const [loading,setLoading]=useState(true);
  useEffect(()=>{let alive=true;setLoading(true);setFailure(undefined);ref.current().then(v=>{if(alive)setData(v);}).catch(e=>{if(alive)setFailure({cause:e});}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[...deps,serial]);
  const reload=useCallback(()=>setSerial(n=>n+1),[]);return {data,error:failure?errorMessage(failure.cause):'',loading,reload,setData};
}
export function useRealtime(listener:(event:RealtimeEvent)=>void){const ref=useRef(listener);ref.current=listener;useEffect(()=>{const callback=(e:Event)=>ref.current((e as CustomEvent<RealtimeEvent>).detail);window.addEventListener('ourworld:realtime',callback);return()=>window.removeEventListener('ourworld:realtime',callback);},[]);}
export function errorMessage(e:unknown){
  const locale=readLocale(),t=translator(locale);
  const code=e&&typeof e==='object'&&'code' in e?String(e.code):'';
  const labels:Record<string,string>={MODEL_NOT_CONFIGURED:'主页排版模型尚未配置。你仍可手动搭建和保存主页。',MODEL_TIMEOUT:'排版生成超时。当前草稿已保留，可以重试。',MODEL_ERROR:'模型服务暂时未能完成排版，请稍后重试。',REVISION_CONFLICT:'草稿已发生变化。请保留当前修改，重新载入或生成新的方案。',TRIP_CHANGED:'行程结束时间已更新，请查看新时间后重新确认。',INVALID_CREDENTIALS:'邮箱或密码不正确。',INVALID_TOKEN:'链接无效或已过期，请重新获取。',FEED_EXPIRED:'这一轮相遇已过期，请重新开始。',FEED_FILTER_CONFLICT:'城市范围已变化，请开始新一轮。',INVALID_REFERENCE:'部分内容引用已失效，请重新选择自己的照片或资料。'};
  const message=e instanceof Error?e.message:String(e);
  if(e instanceof DOMException&&e.name==='TimeoutError')return t('请求超时，请重试。','The request timed out. Please retry.');
  if(e instanceof TypeError&&/fetch|network|load failed/i.test(message))return t('网络连接失败，请重试。','Could not connect. Please retry.');
  if(!(e instanceof ApiError))return message;
  if(locale==='zh'&&Object.hasOwn(labels,code))return labels[code];
  switch(code){
   case 'EMAIL_EXISTS':return t('该邮箱已注册。','This email is already registered.');
   case 'EMAIL_NOT_VERIFIED':return t('请先验证邮箱。','Verify your email first.');
   case 'FILE_REQUIRED':return t('请先选择文件。','Select a file first.');
   case 'INVALID_FILE':return t('无法使用该文件，请换一个文件。','This file could not be used. Select another one.');
   case 'INVALID_CITY':
   case 'INVALID_CITIES':return t('所选城市无效，请重新选择。','Select a valid city.');
   case 'SESSION_CHANGED':
   case 'REFRESH_FAILED':
   case 'UNAUTHORIZED':return t('登录状态已失效，请重新登录。','Your session has expired. Sign in again.');
   case 'RATE_LIMITED':return t('操作太频繁，请稍后重试。','Too many requests. Please try again later.');
  }
  if(locale==='en'&&!/\p{Script=Han}/u.test(message)&&e.status<500)return message;
  if(e.status===403)return t('你没有权限进行这项操作。','You do not have permission to do this.');
  if(e.status===404)return t('找不到所需内容。','The requested content could not be found.');
  if(e.status===400||e.status===422)return t('提交的内容有误，请检查后重试。','Check the submitted information and try again.');
  return t('操作未能完成，请稍后重试。','Something went wrong. Please try again later.');
}
