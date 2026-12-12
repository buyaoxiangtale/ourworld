import {useState} from 'react';
import {api,send} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad} from '../../hooks';
import {formatDate,type Translate} from '../../i18n';
import {Button,ErrorBox,Loading,Modal} from '../../ui';
import './safety.css';

export const categories={
 child_safety:['未成年人安全','Child safety'],threat:['人身威胁','Threats'],privacy:['隐私或私密影像','Privacy or intimate images'],
 fraud:['诈骗或虚假服务','Scams or fake services'],harassment:['骚扰或仇恨','Harassment or hate'],sexual:['色情内容','Sexual content'],
 copyright:['侵权','Copyright infringement'],spam:['垃圾广告','Spam'],other:['其他','Other'],
} satisfies Record<string,[string,string]>;
const labels:Record<string,[string,string]>={
 ...categories,post:['手记','Story'],user:['用户','User'],message:['消息','Message'],comment:['评论或回复','Comment or reply'],
 package:['服务套餐','Experience'],profile:['个人资料','Profile'],layout:['个人主页','Public profile'],media:['媒体','Media'],
 post_hide:['手记下架','Story hidden'],comment_hide:['评论下架','Comment hidden'],package_hide:['套餐下架','Experience hidden'],
 region:['地区限制','Regional restriction'],policy:['社区规范','Community rules'],public:['图片','Photo'],credential:['资质照片','Credential photo'],
 'story-video':['视频','Video'],pending:['待审核','Pending'],approved:['已通过','Approved'],appealed:['申诉中','Appeal pending'],
 rejected:['未通过','Rejected'],upheld:['维持原决定','Decision upheld'],open:['待处理','Open'],resolved:['已处理','Resolved'],
 dismiss:['不成立','Dismissed'],resolve:['已处理','Resolved'],hide:['已隐藏','Hidden'],suspend:['已停用','Suspended'],
};
export function safetyLabel(key:string,t:Translate){return Object.hasOwn(labels,key)?t(...labels[key]):key;}

type Case={id:string;kind:string;targetId?:string;category:string;status:string;decision?:string;reason?:string;sample?:string;storySubmission?:boolean;updatedAt:string};
export function SafetyDialog({onClose}:{onClose:()=>void}){
 const {t,locale,user}=useApp();
 const feed=useLoad(()=>api<{items:Case[];reports:Case[]}>('/safety'),[user?.id]);
 const [selected,select]=useState('');
 const [reason,setReason]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const submit=async()=>{
  if(!reason.trim()||busy)return;
  setBusy(true);setError('');
  try{await send('/safety/'+encodeURIComponent(selected)+'/appeal',{reason});select('');feed.reload();}
  catch(e){setError(errorMessage(e));}finally{setBusy(false);}
 };
 const render=(item:Case,report=false)=><article key={item.id}>
  <strong>{safetyLabel(item.kind,t)} · {safetyLabel(item.decision||item.status,t)}</strong>
  <small>{safetyLabel(item.category,t)} · {formatDate(item.updatedAt,locale)} · #{item.id.slice(0,8)}</small>
  {item.targetId&&<small>{item.targetId}</small>}
  {item.sample&&<p>{item.sample}</p>}
  {item.reason&&<p>{item.reason}</p>}
  {item.status==='approved'&&!item.storySubmission&&item.sample&&<p>{t('审核已通过，请重新提交原文。','Approved. Submit the original text again.')}</p>}
  {!report&&item.status==='rejected'&&(selected===item.id?
   <form className="form-stack" onSubmit={e=>{e.preventDefault();void submit();}}>
    <label>{t('申诉理由','Appeal reason')}<textarea rows={3} required maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <ErrorBox message={error}/><Button type="submit" busy={busy} disabled={!reason.trim()}>{t('提交申诉','Submit appeal')}</Button>
   </form>:<Button kind="secondary" disabled={busy} onClick={()=>{select(item.id);setReason('');setError('');}}>{t('申诉','Appeal')}</Button>)}
 </article>;
 return <Modal title={t('安全与申诉','Safety and appeals')} onClose={onClose} keyboardForm back>
  <section className="safety-history">
   <p>{t('禁止诈骗、威胁、骚扰、侵权、性剥削和公开他人隐私。请勿发送证件号码或转账验证码。','No scams, threats, harassment, infringement, sexual exploitation or privacy violations. Never send ID numbers or payment codes.')}</p>
   <Button kind="ghost" onClick={feed.reload} disabled={busy||feed.loading}>{t('刷新','Refresh')}</Button>
   {feed.loading&&<Loading/>}<ErrorBox message={feed.error} retry={feed.reload}/>
   {feed.data&&<>
    <h3>{t('我的审核','My reviews')}</h3>
    {feed.data.items.length?feed.data.items.map(item=>render(item)):<p>{t('暂无记录','No records yet')}</p>}
    <h3>{t('我的举报','My reports')}</h3>
    {feed.data.reports.length?feed.data.reports.map(item=>render(item,true)):<p>{t('暂无记录','No records yet')}</p>}
   </>}
  </section>
 </Modal>;
}
