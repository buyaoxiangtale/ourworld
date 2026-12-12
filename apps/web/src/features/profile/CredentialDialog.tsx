import {useEffect,useRef,useState} from 'react';
import {UPLOAD_MAX_BYTES} from '@yotrip/contracts';
import {ImagePlus} from 'lucide-react';
import {api,send,upload} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useLoad} from '../../hooks';
import {Button,ErrorBox,Loading,Modal} from '../../ui';

type Kind='guide'|'agency';

function Photo({file}:{file:Blob}){
 const {t}=useApp();
 const [url,setUrl]=useState('');
 useEffect(()=>{
  const preview=URL.createObjectURL(file);
  setUrl(preview);
  return ()=>URL.revokeObjectURL(preview);
 },[file]);
 return url?<img className="credential-image" src={url} alt={t('资质证照片','Credential photo')}/>:null;
}

function SharedPhoto({id}:{id:string}){
 const image=useLoad(()=>api<Blob>('/media/'+encodeURIComponent(id),{responseType:'blob'}),[id]);
 if(image.loading)return <Loading/>;
 return image.data?<Photo file={image.data}/>:<ErrorBox message={image.error} retry={image.reload}/>;
}

export function CredentialDialog({kind,photoId,onClose,onSubmitted}:{
 kind:Kind;photoId?:string;onClose:()=>void;onSubmitted?:()=>void;
}){
 const {t,refreshUser,toast}=useApp();
 const [file,setFile]=useState<File>();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const editing=!!onSubmitted;
 const availability=useLoad(async()=>!editing||(await api<{credentialPhotos?:boolean}>('/health')).credentialPhotos===true,[editing]);
 const lock=useRef(false);
 const picker=useRef<HTMLInputElement>(null);
 const title=onSubmitted?(kind==='guide'?t('认证向导','Guide verification'):t('旅行社资质认证','Agency verification')):
  (kind==='guide'?t('向导资质证','Guide credential'):t('旅行社资质证','Agency credential'));
 const submit=async()=>{
  if(!file||!onSubmitted||!availability.data||lock.current)return;
  lock.current=true;
  setBusy(true);
  setError('');
  try{
   const {id,reviewPending}=await upload(file,'credential');
   await send('/verification',{kind,photoId:id,sharePhoto:true});
   void refreshUser().catch(()=>{});
   onSubmitted();
   toast(reviewPending?t('身份已更新，资质照片审核通过后展示。','Role updated. The credential photo will appear after review.'):t('认证已生效，资质照片已展示在主页','Your role and credential photo are now on your profile'));
  }catch(e){setError(errorMessage(e));}
  finally{lock.current=false;setBusy(false);}
 };
 return <Modal profileEditor title={title} onClose={()=>{if(!busy)onClose();}}>
  {onSubmitted&&!availability.data?(availability.loading?<Loading/>:availability.error?
   <ErrorBox message={availability.error} retry={availability.reload}/>:
   <p className="muted">{t('当前服务尚未开放照片认证，请稍后再试。','Photo credentials are not available on this server yet.')}</p>
  ):<div className="form-stack">
   <p className="muted">{onSubmitted?
    t('上传后立即认证，其他登录用户可以在主页查看照片。平台不核验证件，请先遮挡证件号码、住址等隐私信息。','Your role is active immediately. Signed-in users can see the photo on your profile. YoTrip does not verify it. Hide personal numbers and addresses before uploading.'):
    t('资质证照片由用户自行上传，平台未核验。','This photo was provided by the user and has not been verified by YoTrip.')}</p>
   {file?<Photo file={file}/>:photoId&&<SharedPhoto key={photoId} id={photoId}/>}
   {onSubmitted&&<>
    {location.protocol==='http:'&&<p className="notice">{t('当前使用 HTTP，照片传输未加密。','Photo uploads over HTTP are not encrypted.')}</p>}
    <input ref={picker} hidden type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
     aria-label={t('选择资质证照片','Choose credential photo')} onChange={event=>{
      const next=event.target.files?.[0];
      event.target.value='';
      if(!next)return;
      setFile(undefined);
      if(!['image/jpeg','image/png','image/webp'].includes(next.type)||!next.size||next.size>UPLOAD_MAX_BYTES){
       setError(t('请选择 10 MB 以内的 JPG、PNG 或 WebP 照片。','Choose a JPG, PNG or WebP photo up to 10 MB.'));
       return;
      }
      setError('');setFile(next);
     }}/>
    <button type="button" className="credential-picker" disabled={busy} onClick={()=>picker.current?.click()}>
     <ImagePlus size={22} aria-hidden="true"/>
     <span>{file||photoId?t('更换照片','Change photo'):t('选择一张资质证照片','Select one credential photo')}
      <small>JPG / PNG / WebP · ≤ 10 MB</small>
     </span>
    </button>
    <ErrorBox message={error}/>
    {file&&<Button type="button" busy={busy} onClick={()=>void submit()}>{t('上传并展示资质证','Upload and share credential')}</Button>}
   </>}
  </div>}
 </Modal>;
}
