import {placeText} from '@yotrip/contracts';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,Check,ChevronRight,ImagePlus,MapPin,PenLine,X} from 'lucide-react';
import type {Place,Post} from '@yotrip/contracts';
import {api,send,upload} from '../../api';
import {useApp} from '../../context';
import {errorMessage,useCreationRequests,useLoad} from '../../hooks';
import {Button,Cover,ErrorBox,IconButton,Modal} from '../../ui';
import {SlidePresence} from '../../SlidePresence';
import {CityPicker} from '../explore/CityPicker';
import {postPath} from './story-path';
import {readVideoCover} from './video-cover';
import {storyWritingFields,useStoryKeyboard} from './useStoryKeyboard';

const photoLimit=9;

function MediaArtwork({kind}:{kind:'photos'|'video'}){
 return <svg className="story-media-art" aria-hidden="true" viewBox="0 0 44 44" fill="currentColor">
  {kind==='photos'?<>
   <rect x="3" y="7" width="32" height="29" rx="5" transform="rotate(-12 19 21)" opacity=".4"/>
   <g transform="rotate(6 25 24)">
    <rect x="9" y="10" width="32" height="29" rx="5" stroke="var(--ow-surface)" strokeWidth="1.4"/>
    <circle cx="32" cy="18" r="3" fill="var(--ow-space)" opacity=".8"/>
    <path d="M13 31l7-9a2 2 0 0 1 3 0l6 7 3-3a2 2 0 0 1 3 0l2 3v4a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2z" fill="var(--ow-space)" opacity=".8"/>
   </g>
  </>:<>
   <g transform="rotate(-12 5 16)">
    <path d="M5 16v-4a3 3 0 0 1 3-3h28a3 3 0 0 1 3 3v4z"/>
    <path d="M10 9l5 7m5-7 5 7m5-7 5 7" stroke="var(--ow-space)" strokeWidth="3" opacity=".75"/>
   </g>
   <path d="M5 18h34v15a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5z"/>
   <path d="M19 23a1 1 0 0 1 1.5-.9l8 5a1 1 0 0 1 0 1.8l-8 5A1 1 0 0 1 19 33z" fill="var(--ow-space)" opacity=".85"/>
  </>}
 </svg>;
}

function AttachedVideo({src}:{src:string}){
 const {t}=useApp();
 const [seconds,setSeconds]=useState(0);
 const [cover,setCover]=useState<string>();
 useEffect(()=>readVideoCover(src,setCover,setSeconds),[src]);
 return <>
  <div className="story-photo-thumb" aria-hidden="true">
   {cover?<img className="cover" src={cover} alt=""/>:<MediaArtwork kind="video"/>}
  </div>
  <div><span>{t('已添加视频','Video attached')}</span>
   <small>MP4{seconds>0&&` · ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`}</small>
  </div>
 </>;
}

export function StoryComposer({city,post,onClose,onDone,inProfile=false,active=true}:{city?:Place;post?:Post;onClose:()=>void;onDone:(saved:Post)=>void;inProfile?:boolean;active?:boolean}){
 const {t,locale,appViewport,toast}=useApp();
 const composerLayer=useRef<HTMLDivElement>(null),publishDock=useRef<HTMLDivElement>(null);
 const {keyboardOpen,onFinishTyping}=useStoryKeyboard(active,{composerLayer});
 useLayoutEffect(()=>{
  const layer=composerLayer.current,footer=publishDock.current?.parentElement;
  if(!layer||!footer)return;
  const measure=()=>layer.style.setProperty('--story-publish-height',`${footer.getBoundingClientRect().height}px`);
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(footer,{box:'border-box'});
  return ()=>observer.disconnect();
 },[active]);
 const [writingField,setWritingField]=useState<'title'|'body'>('title');
 const writing=useRef<HTMLDivElement>(null);
 const webkitTouch=navigator.maxTouchPoints>0&&CSS.supports('-webkit-touch-callout','none');
 const fieldId=useId(),cityFieldId=`${fieldId}-city`;
 const [choosingCity,setChoosingCity]=useState(false);
 const [pickedCity,setPickedCity]=useState<Place>();
 const fixedCity=post?undefined:city;
 const savedCity=useLoad(async()=>post?.cityId?api<Place>(`/places/${encodeURIComponent(post.cityId)}`):undefined,[post?.cityId]);
 const currentCity=pickedCity??fixedCity??savedCity.data;
 const cityId=currentCity?.id??'';
 const cityValue=placeText(currentCity?.name,locale)??(post&&savedCity.loading?t('正在加载城市…','Loading city…'):t('选择城市','Choose city'));
 const [title,setTitle]=useState(post?.title??''),[body,setBody]=useState(post?.body??'');
 const [images,setImages]=useState<string[]>(post?.images??[]);
 const [video,setVideo]=useState(post?.video);
 const {data:health}=useLoad(()=>api<{storyVideoMaxBytes?:number;storyReview?:boolean}>('/health'),[]);
 const videoLimit=health?.storyVideoMaxBytes;
 const videoLimitLabel=videoLimit?`${videoLimit/(1024*1024)} MB`:'';
 const [busy,setBusy]=useState(false),[uploadKind,setUploadKind]=useState<'photos'|'video'|null>(null),[error,setError]=useState('');
 const uploading=uploadKind!==null;
 const [confirmDiscard,setConfirmDiscard]=useState(false);
 const originalImages=post?.images??[];
 const imagesChanged=images.length!==originalImages.length||images.some((src,index)=>src!==originalImages[index]);
 const videoChanged=video?.id!==post?.video?.id;
 const dirty=title!==(post?.title??'')||body!==(post?.body??'')||imagesChanged||videoChanged||
  (!!pickedCity&&pickedCity.id!==(post?.cityId??city?.id));
 const requestClose=()=>{
  if(busy)return;
  if(dirty||uploading)setConfirmDiscard(true);
  else onClose();
 };
 const fileInput=useRef<HTMLInputElement>(null);
 const videoInput=useRef<HTMLInputElement>(null),videoPreview=useRef<string|null>(null);
 const localPhotos=useRef(new Map<string,string>());
 const uploadBatch=useRef<AbortController|null>(null);
 useEffect(()=>()=>{
  uploadBatch.current?.abort();
  localPhotos.current.forEach(src=>URL.revokeObjectURL(src));
  if(videoPreview.current)URL.revokeObjectURL(videoPreview.current);
 },[]);
 const photoStrip=useRef<HTMLDivElement>(null);
 const cover=images[0],previousCover=useRef(cover);
 useLayoutEffect(()=>{
  if(uploading||previousCover.current===cover)return;
  previousCover.current=cover;
  photoStrip.current?.scrollTo({left:0});
 },[cover,uploading]);
 const requests=useCreationRequests(),submitting=useRef(false);
 const submit=async()=>{
  if(!cityId||!title.trim()||!body.trim()||submitting.current||uploading)return;
  submitting.current=true;setBusy(true);setError('');
  const data={cityId,title:title.trim(),body:body.trim(),images,...(video&&{videoFileId:video.id})};
  try{
   const changed=post?{
    ...(cityId!==post.cityId?{cityId}:{}),
    ...(title.trim()!==post.title?{title}:{}),
    ...(body.trim()!==post.body?{body}:{}),
    ...(imagesChanged?{images}:{}),
    ...(videoChanged?{videoFileId:video?.id??null}:{}),
   }:null;
   if(post&&changed&&Object.keys(changed).length===0){onClose();return;}
   const saved=await send<Post|{reviewId:string;reviewStatus:string}>(post?postPath(post.id):'/posts',changed??{...data,requestId:requests.idFor(data)},post?'PATCH':'POST');
   if(!post)requests.complete(data);
   if('reviewStatus' in saved){
    onClose();
    toast(saved.reviewStatus==='pending'?t('手记已提交审核，通过后自动发布。','Story submitted. It will be published once approved.'):
     t('请在「安全与申诉」中查看审核结果。','Check Safety and appeals for the review status.'));
    return;
   }
   onDone(saved);
  }catch(e){setError(errorMessage(e));}
  finally{submitting.current=false;setBusy(false);}
 };
 const addPhotos=async(e:React.ChangeEvent<HTMLInputElement>)=>{
  const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';
  if(!files.length||uploadBatch.current||submitting.current||video)return;
  if(files.length+images.length>photoLimit){setError(t('最多添加 9 张照片。','You can add up to 9 photos.'));return;}
  const batch=new AbortController();
  uploadBatch.current=batch;
  setUploadKind('photos');setError('');
  try{
   const failures:string[]=[];
   for(const file of files){
    if(batch.signal.aborted)return;
    try{const {url,reviewPending}=await upload(file,'public',batch.signal);
     if(!batch.signal.aborted){
      if(reviewPending)localPhotos.current.set(url,URL.createObjectURL(file));
      setImages(current=>[...current,url]);
     }}
    catch(cause){failures.push(`${file.name} · ${errorMessage(cause)}`);}
   }
   if(!batch.signal.aborted)setError(failures.join('\n'));
  }
  finally{uploadBatch.current=null;if(!batch.signal.aborted)setUploadKind(null);}
 };
 const addVideo=async(e:React.ChangeEvent<HTMLInputElement>)=>{
  const file=e.currentTarget.files?.[0];e.currentTarget.value='';
  if(!file||!videoLimit||uploadBatch.current||submitting.current||video||images.length)return;
  if(file.type!=='video/mp4'&&!file.name.toLowerCase().endsWith('.mp4')){
   setError(t('请选择 MP4 视频。','Choose an MP4 video.'));return;
  }
  if(!file.size||file.size>videoLimit){setError(t('视频大小须在 {0} 以内。','Choose a video up to {0}.',videoLimitLabel));return;}
  const source=file.type==='video/mp4'?file:new File([file],file.name,{type:'video/mp4'});
  const batch=new AbortController();
  uploadBatch.current=batch;
  setUploadKind('video');setError('');
  try{
   const uploaded=await upload(source,'story-video',batch.signal);
   if(!batch.signal.aborted){videoPreview.current=URL.createObjectURL(source);setVideo(uploaded);}
  }catch(cause){if(!batch.signal.aborted)setError(errorMessage(cause));}
  finally{uploadBatch.current=null;if(!batch.signal.aborted)setUploadKind(null);}
 };
 const removeVideo=()=>{
  if(videoPreview.current){URL.revokeObjectURL(videoPreview.current);videoPreview.current=null;}
  setVideo(undefined);
 };
 const cityControl=<div className="story-city-field">
  <span className="story-city-icon"><MapPin size={17} aria-hidden="true"/></span>
  <div><span id={cityFieldId}>{post?t('手记城市','Story city'):t('关于哪个城市','Story location')}</span>
   {fixedCity?<strong className="story-city-value">{cityValue}</strong>:<button type="button" className="story-city-value"
    aria-haspopup="dialog" aria-labelledby={`${cityFieldId} ${cityFieldId}-value`} disabled={busy} onClick={()=>setChoosingCity(true)}>
    <span id={`${cityFieldId}-value`}>{cityValue}</span><ChevronRight size={15} aria-hidden="true"/>
   </button>}
  </div>
 </div>;
 const finishTyping=()=>{
  const field=document.activeElement;
  if(field instanceof HTMLElement&&writing.current?.contains(field))field.blur();
  onFinishTyping.current?.();
 };
 const emptyMedia=!images.length&&!video;
 const photoAction=uploadKind==='photos'?t('上传中…','Uploading…'):t('添加照片','Add photos');
 const choosePhotos=()=>{finishTyping();fileInput.current?.click();};
 const attachments=<section className={`story-editor-photos${emptyMedia?' is-empty':''}`} aria-busy={uploading}
  aria-label={video||videoLimit?t('手记附件','Story media'):t('手记照片','Story photos')}>
  {emptyMedia?<div className="story-attachment-choices">
   <button type="button" className="story-media-choice story-add-photo" disabled={busy||uploading} onClick={choosePhotos}>
    <MediaArtwork kind="photos"/>
    <span>{photoAction}<small>{t('最多 {0} 张','Up to {0} photos',photoLimit)}</small></span>
   </button>
   {!!videoLimit&&<button type="button" className="story-media-choice story-add-video" disabled={busy||uploading}
    onClick={()=>{finishTyping();videoInput.current?.click();}}>
    <MediaArtwork kind="video"/>
    <span>{uploadKind==='video'?t('上传中…','Uploading…'):t('添加视频','Add video')}
     <small>MP4 · ≤ {videoLimitLabel}</small></span>
   </button>}
  </div>:video?<div className="story-editor-video">
   <AttachedVideo key={video.id} src={videoPreview.current??video.url}/>
   <IconButton type="button" label={t('移除视频','Remove video')} disabled={busy} onClick={removeVideo}><X size={18}/></IconButton>
  </div>:<>
   <div className="story-editor-photo-heading"><span>{t('手记照片','Story photos')}</span><span>{images.length} / {photoLimit}</span></div>
   <div className="story-photo-strip" ref={photoStrip}>
    {images.map((src,index)=><div key={`${src}:${index}`} className="story-photo-thumb">
     <Cover src={localPhotos.current.get(src)??src} alt={t('照片 {0}','Photo {0}',index+1)}/>
     <button className="story-remove-photo" type="button" disabled={busy||uploading} aria-label={t('移除照片 {0}','Remove photo {0}',index+1)} onClick={()=>setImages(current=>current.filter((_,i)=>i!==index))}><X size={15}/></button>
     {index===0?<span className="story-cover-label">{t('封面','Cover')}</span>:<button type="button" className="story-set-cover" disabled={busy||uploading} aria-label={t('将照片 {0} 设为封面','Use photo {0} as cover',index+1)} onClick={()=>setImages(current=>[current[index],...current.filter((_,i)=>i!==index)])}>{t('设为封面','Set cover')}</button>}
    </div>)}
    {images.length<photoLimit&&<button type="button" className="story-add-photo" disabled={busy||uploading} onClick={choosePhotos}>
     <ImagePlus size={19} aria-hidden="true"/>{photoAction}
    </button>}
   </div>
  </>}
   {health?.storyReview?<small className="story-review-note">{post?
    t('修改通过审核后才会替换原手记。','Changes will replace the original story only after approval.'):
    t('整篇手记审核通过后才会发布。','Your entire story must be approved before publication.')}</small>:
    (images.some(src=>localPhotos.current.has(src))||video&&'reviewPending' in video&&video.reviewPending===true)&&
    <small>{t('媒体通过审核后，其他人才能看到这篇手记。','Others can see this story after its media is approved.')}</small>}
   <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={busy||uploading||!!video||images.length>=photoLimit} onChange={addPhotos}/>
   {!!videoLimit&&<input ref={videoInput} type="file" accept="video/mp4,.mp4" hidden disabled={busy||uploading||!!video||images.length>0} onChange={addVideo}/>}
 </section>;
 const footer=<div className="story-publish-dock" ref={publishDock} inert={keyboardOpen}>
  <div className="story-publish-actions">{cityControl}<Button type="button" busy={busy} disabled={uploading||!cityId||!title.trim()||!body.trim()} onClick={()=>void submit()}>
   {health?.storyReview?t('提交审核','Submit for review'):post?t('保存修改','Save changes'):t('发布手记','Publish')}<ArrowRight size={16} aria-hidden="true"/>
  </Button></div>
 </div>;
 const editorTitle=post?t('编辑手记','Edit story'):t('写手记','Write a story');
 const focusWritingField=(event:React.MouseEvent<HTMLDivElement>)=>{
  const next=event.target;
  // Native taps must open the keyboard, including when a dismissed keyboard
  // leaves the field focused. Only assist handoffs within an open keyboard.
  if(!webkitTouch||!keyboardOpen||event.button!==0||next===document.activeElement)return;
  if(!(next instanceof HTMLInputElement||next instanceof HTMLTextAreaElement)||!next.matches(storyWritingFields))return;
  next.focus({preventScroll:true});
 };
 if(!active)return null;
 const editor=<div ref={composerLayer} className={`story-window story-composer-layer${inProfile?' profile-story-window':''}`} data-writing={keyboardOpen||undefined}>
 <div className="story-composer-viewport"><Modal title={editorTitle} modal={inProfile}
  heading={<h2 className="story-writing-heading"><span><PenLine size={16} aria-hidden="true"/></span>{editorTitle}</h2>}
  headerAction={keyboardOpen?<button type="button" className="story-finish-typing" aria-label={t('收起键盘','Dismiss keyboard')}
   onMouseDown={e=>e.preventDefault()} onClick={finishTyping}><Check size={15} aria-hidden="true"/>{t('完成','Done')}</button>:undefined} onClose={requestClose} inert={confirmDiscard||choosingCity} className="story-composer-modal" footer={footer}>
  <div className={`story-editor${post?' is-editing':''}`}>
   {!post&&attachments}
   <div className="story-writing" ref={writing} onMouseDown={focusWritingField}>
    {post&&<label className="story-edit-field-label" htmlFor={`${fieldId}-title`}>{t('标题','Title')}</label>}
    <div className="story-writing-title">
     <input id={`${fieldId}-title`} className="story-title-input" aria-label={t('标题','Title')} onFocus={()=>setWritingField('title')} placeholder={t('给手记起个标题','Give your story a title')}
      value={title} onChange={e=>setTitle(e.target.value)} maxLength={160} disabled={busy} required/>
     {/* A native mirror keeps WebKit's title baseline during focus. */}
     <input className="story-writing-preview" readOnly inert aria-hidden="true"/>
    </div>
    {post&&<label className="story-edit-field-label story-edit-body-label" htmlFor={`${fieldId}-body`}>{t('正文','Story')}</label>}
    <div className="story-writing-body">
     <textarea id={`${fieldId}-body`} aria-label={t('正文','Story')} onFocus={()=>setWritingField('body')}
      placeholder={t('写下旅途中想记住的事…','What do you want to remember about this trip?')}
      value={body} onChange={e=>setBody(e.target.value)} rows={6} maxLength={15000} disabled={busy} required/>
     <div className="story-writing-preview" aria-hidden="true"/>
    </div>
    <div className="story-writing-count" aria-hidden={!keyboardOpen}><span>{writingField==='title'?t('标题','Title'):t('正文','Story')}</span>
     {writingField==='title'?title.length:body.length} / {writingField==='title'?'160':'15,000'}</div>
   </div>
   {post&&attachments}
   <ErrorBox message={error||(!currentCity?savedCity.error:'')} retry={error?undefined:savedCity.reload}/>
  </div>
 </Modal>
 {confirmDiscard&&<Modal title={t('放弃未保存的更改？','Discard unsaved changes?')} onClose={()=>setConfirmDiscard(false)}>
  <div className="story-discard-actions">
   <Button onClick={()=>setConfirmDiscard(false)}>{t('继续编辑','Keep editing')}</Button>
   <Button kind="danger" onClick={onClose}>{post?t('放弃更改','Discard changes'):t('放弃草稿','Discard draft')}</Button>
  </div>
 </Modal>}
 <SlidePresence>{choosingCity&&<CityPicker modal={inProfile} mode="single" initialCityId={cityId||post?.cityId||''}
  onClose={()=>setChoosingCity(false)} onConfirm={place=>{setPickedCity(place);setChoosingCity(false);}}/>}</SlidePresence></div></div>;
 return inProfile?editor:createPortal(editor,appViewport.current??document.body);
}
