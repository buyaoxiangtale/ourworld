import { useCallback, useEffect, useRef, useState } from 'react';
import {ApiError} from './api';
import {readLocale,translator} from './i18n';
import type { RealtimeEvent } from '@yotrip/contracts';
export function useLoad<T>(loader:()=>Promise<T>,deps:unknown[]=[]){
  const ref=useRef(loader);ref.current=loader;const [serial,setSerial]=useState(0);const [data,setData]=useState<T>();const [failure,setFailure]=useState<{cause:unknown}>();const [loading,setLoading]=useState(true);
  useEffect(()=>{let alive=true;setLoading(true);setFailure(undefined);ref.current().then(v=>{if(alive)setData(v);}).catch(e=>{if(alive)setFailure({cause:e});}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[...deps,serial]);
  const reload=useCallback(()=>setSerial(n=>n+1),[]);return {data,error:failure?errorMessage(failure.cause):'',loading,reload,setData};
}
export function newClientRequestId(){
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export function useCreationRequests(){
 const pending=useRef(new Map<string,string>());
 return {
  idFor(payload:object){
   const key=JSON.stringify(payload);
   const existing=pending.current.get(key);
   if(existing)return existing;
   const id=newClientRequestId();
   pending.current.set(key,id);
   return id;
  },
  complete(payload:object){pending.current.delete(JSON.stringify(payload));},
 };
}
export function useRealtime(listener:(event:RealtimeEvent)=>void){const ref=useRef(listener);ref.current=listener;useEffect(()=>{const callback=(e:Event)=>ref.current((e as CustomEvent<RealtimeEvent>).detail);window.addEventListener('yotrip:realtime',callback);return()=>window.removeEventListener('yotrip:realtime',callback);},[]);}
export function errorMessage(e:unknown){
  const locale=readLocale(),t=translator(locale);
  const code=e&&typeof e==='object'&&'code' in e?String(e.code):'';
  const labels:Record<string,string>={MODEL_NOT_CONFIGURED:'主页排版模型尚未配置。你仍可手动搭建和保存主页。',MODEL_TIMEOUT:'排版生成超时。当前草稿已保留，可以重试。',MODEL_ERROR:'模型服务暂时未能完成排版，请稍后重试。',REVISION_CONFLICT:'草稿已发生变化。请保留当前修改，重新载入或生成新的方案。',INVALID_CREDENTIALS:'邮箱或密码不正确。',FEED_EXPIRED:'这一轮相遇已过期，请重新开始。',FEED_FILTER_CONFLICT:'城市范围已变化，请开始新一轮。',INVALID_REFERENCE:'部分内容引用已失效，请重新选择自己的照片或资料。'};
  const message=e instanceof Error?e.message:String(e);
  if(e instanceof DOMException&&e.name==='TimeoutError')return t('请求超时，请重试。','The request timed out. Please retry.');
  if(e instanceof TypeError&&/fetch|network|load failed/i.test(message))return t('网络连接失败，请重试。','Could not connect. Please retry.');
  if(!(e instanceof ApiError))return message;
  if(locale==='zh'&&Object.hasOwn(labels,code))return labels[code];
  switch(code){
   case 'AGE_RESTRICTED':return t('须年满 18 周岁才能使用此账号。','You must be at least 18 to use this account.');
   case 'INVALID_BIRTH_DATE':return t('请输入有效的出生日期。','Enter a valid date of birth.');
   case 'BIRTH_DATE_REQUIRED':return t('请先确认出生日期。','Confirm your date of birth first.');
   case 'BIRTH_DATE_SET':return t('出生日期已填写，请刷新页面。','Birth date already saved. Refresh the page.');
   case 'REVIEW_PENDING':return t('内容暂未发布。请在设置的「安全与申诉」查看审核进度，通过后重新提交。','Held for review. Check Safety and appeals in Settings before resubmitting.');
   case 'REVIEW_REJECTED':return t('内容未通过，请在设置的「安全与申诉」查看原因。','Rejected. See Safety and appeals in Settings.');
   case 'INVALID_UPLOAD':return t('请使用本人上传到 YoTrip 的图片。','Use your own YoTrip uploads.');
   case 'CHANGE_NAME':return t('请更换昵称。','Choose another display name.');
   case 'INDEPENDENT_REVIEW':return t('请由另一位管理员复核。','A different moderator must review this case.');

   case 'INVALID_EMAIL_CODE':return t('验证码错误、已过期或已使用。请检查或重新获取。','The code is incorrect, expired or used. Check it or request another.');
   case 'EMAIL_EXISTS':return t('该邮箱已注册。','This email is already registered.');
   case 'EMAIL_NOT_VERIFIED':return t('请先验证邮箱。','Verify your email first.');
   case 'FILE_REQUIRED':return t('请先选择文件。','Select a file first.');
   case 'INVALID_FILE':return t('无法使用该文件，请换一个文件。','This file could not be used. Select another one.');
   case 'INVALID_CITY':
   case 'INVALID_CITIES':return t('所选城市无效，请重新选择。','Select a valid city.');
   case 'SESSION_CHANGED':
   case 'REFRESH_FAILED':
   case 'UNAUTHORIZED':return t('登录状态已失效，请重新登录。','Your session has expired. Sign in again.');
   case 'INVALID_GROUP_SIZE':return t('请选择 2 至 19 位联系人。','Select 2 to 19 contacts.');
   case 'INVALID_GROUP_CONTACTS':return t('部分联系人已不可用，请重新选择。','Some contacts are unavailable. Choose again.');
   case 'GROUP_BLOCKED':return t('所选成员中存在拉黑关系，请调整选择。','Some selected members cannot join the same group. Change your selection.');
   case 'GROUP_TEXT_ONLY':return t('群聊目前仅支持文字消息。','Group chats currently support text only.');
   case 'CREATION_REQUEST_CONFLICT':return t('这次提交的编号已用于其他内容，请重新打开表单。','This request ID was already used for different content. Reopen the form.');
   case 'MESSAGE_ID_CONFLICT':return t('消息编号被重复用于不同内容，请重新发送。','This message ID was reused with different content. Send a new message.');
   case 'INVALID_REPORT_ACTION':return t('该举报不支持此处理方式。','This action is not available for the reported target.');
   case 'REPORT_ALREADY_RESOLVED':return t('这条举报已由管理员处理。','An administrator has already handled this report.');
   case 'RATE_LIMITED':return t('操作太频繁，请稍后重试。','Too many requests. Please try again later.');
  }
  if(locale==='en'&&!/\p{Script=Han}/u.test(message)&&e.status<500)return message;
  if(e.status===403)return t('你没有权限进行这项操作。','You do not have permission to do this.');
  if(e.status===404)return t('找不到所需内容。','The requested content could not be found.');
  if(e.status===400||e.status===422)return t('提交的内容有误，请检查后重试。','Check the submitted information and try again.');
  return t('操作未能完成，请稍后重试。','Something went wrong. Please try again later.');
}
