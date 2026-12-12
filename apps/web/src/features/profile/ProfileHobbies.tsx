import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,Check,ChevronDown,ImagePlus,Plus,RefreshCw,Search,Trash2,X} from 'lucide-react';
import {MAX_PROFILE_HOBBIES,type ProfileDraft,type ProfileLayout,type User} from '@yotrip/contracts';
import {API_BASE,api,getSession,send,setSession,upload} from '../../api';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {findHobby,groupSelectedHobbies,hobbyCategoryId,hobbyLabel,HOBBY_GROUPS,HOBBY_INTRO_LIMIT,HOBBY_PHOTO_LIMIT,isSelectableHobby,normalizeHobby,readHobbyDetails,updateHobbies} from './profile-hobbies';
import {Button,Cover,EarthSpinner,Empty,ErrorBox,IconButton} from '../../ui';
import {useDialogFocus} from '../../useDialogFocus';

const editorTabs=['interests','details'] as const;
type EditorTab=(typeof editorTabs)[number];

export function ProfileHobbiesPage({onClose,onDone,initialUser,layout}:{onClose:()=>void;onDone:()=>void;initialUser?:User;layout?:ProfileLayout|null}){
 const {t,user,refreshUser,appFrame}=useApp();const id=useId();
 const [initial]=useState(()=>[...new Map(((initialUser||user)?.tags||[]).map(value=>[findHobby(value)?.id||normalizeHobby(value),value])).values()]);
 const [selected,setSelected]=useState(initial);const [query,setQuery]=useState('');const [expanded,setExpanded]=useState<string[]>([]);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const [tab,setTab]=useState<EditorTab>('interests');
 const [category,setCategory]=useState('');
 const tabList=useRef<HTMLDivElement>(null);
 const scrollBody=useRef<HTMLDivElement>(null);
 const [originalDetails]=useState(()=>readHobbyDetails(layout));
 const [photoChanges,setPhotoChanges]=useState<ReadonlyMap<string,string[]>>(new Map());
 const [introChanges,setIntroChanges]=useState<ReadonlyMap<string,string>>(new Map());
 const [detailCategoryId,setDetailCategoryId]=useState('');
 const [uploading,setUploading]=useState(false);
 const photoInput=useRef<HTMLInputElement>(null);
 const selectedCategories=groupSelectedHobbies(selected);
 const currentCategory=selectedCategories.find(group=>group.id===detailCategoryId)??selectedCategories[0];
 const currentCategoryId=currentCategory?.id??'';
 const currentPhotos=photoChanges.get(currentCategoryId)??originalDetails.photos.get(currentCategoryId)??[];
 const currentIntro=introChanges.get(currentCategoryId)??originalDetails.intros.get(currentCategoryId)??'';
 const replaceIndex=useRef<number|null>(null);
 const waiting=busy||uploading;
 const [groups]=useState(()=>HOBBY_GROUPS.map(group=>({...group,items:group.items.map(item=>({
  ...item,value:initial.find(value=>findHobby(value)?.id===item.id)||item.zh,
 }))})));
 const [legacy]=useState(()=>initial.filter(value=>!isSelectableHobby(value)));
 useEffect(()=>{scrollBody.current?.scrollTo({top:0});},[query,category,tab]);
 const close=()=>{if(!waiting)onClose();};
 const focus=useDialogFocus(close);
 const terms=normalizeHobby(query).split(' ').filter(Boolean);
 const matchesQuery=(value:string)=>{
  const text=normalizeHobby(value);
  return terms.every(term=>text.includes(term));
 };
 const filtered=groups.filter(group=>!category||group.id===category).map(group=>({...group,items:group.items.filter(item=>
  matchesQuery([t(item.zh,item.en),t(group.zh,group.en),item.zh,item.en,item.value,item.emoji,...item.aliases,group.zh,group.en].join(' ')),
 )})).filter(group=>group.items.length);
 const matchingLegacy=legacy.filter(matchesQuery);
 const selectionTags=[...selected,...matchingLegacy.filter(value=>!selected.includes(value))];
 const toggle=(value:string)=>{
  if(selected.includes(value))setSelected(items=>items.filter(item=>item!==value));
  else if(selected.length<MAX_PROFILE_HOBBIES){
   setSelected(items=>[...items,value]);
   setDetailCategoryId(hobbyCategoryId(value));
  }
 };
 const setPhotos=(key:string,ids:string[])=>setPhotoChanges(changes=>new Map(changes).set(key,ids));
 const choosePhotos=(index:number|null)=>{
  const input=photoInput.current;
  if(!input)return;
  replaceIndex.current=index;
  input.multiple=index===null;
  input.click();
 };
 const uploadPhotos=async(files:File[])=>{
  if(!currentCategoryId||waiting)return;
  const index=replaceIndex.current;
  const batch=files.slice(0,index===null?Math.max(0,HOBBY_PHOTO_LIMIT-currentPhotos.length):1);
  if(!batch.length)return;
  const next=[...currentPhotos];
  setUploading(true);setError('');
  try{
   for(const file of batch){
    const media=await upload(file);
    if(index===null)next.push(media.id);
    else next[index]=media.id;
   }
  }catch(error){setError(errorMessage(error));}
  finally{
   if(next.some((id,i)=>id!==currentPhotos[i]))setPhotos(currentCategoryId,[...new Set(next)]);
   setUploading(false);
  }
 };
 const save=async()=>{
  if(waiting||selected.length>MAX_PROFILE_HOBBIES)return;setBusy(true);setError('');
  try{
   const updated=await send<User>('/me',{tags:selected},'PATCH');
   setSession({...getSession()!,user:updated});
   if(photoChanges.size||introChanges.size){
    const draft=await api<ProfileDraft>('/profile/draft');
    const saved=await send<ProfileDraft>('/profile/draft',{
     revision:draft.revision,layout:updateHobbies(draft.layout,photoChanges,introChanges)
    },'PUT');
    await send('/profile/publish',{revision:saved.revision});
   }
   await refreshUser();onDone();
  }catch(error){setError(errorMessage(error));}finally{setBusy(false);}
 };
 return createPortal(<section ref={focus} className="profile-edit-page profile-hobbies-page keyboard-form" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
  <header className="profile-edit-header">
   <div className="profile-edit-heading">
    <IconButton type="button" label={t('返回','Back')} disabled={waiting} onClick={close}><ArrowLeft size={22}/></IconButton>
    <h2 id={`${id}-title`}>{t('我的爱好','My hobbies')}</h2>
   </div>
  <div className="profile-hobby-tabs" ref={tabList} role="tablist" aria-label={t('编辑爱好','Edit hobbies')}
   onKeyDown={event=>{
    if(waiting||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=event.key==='Home'?'interests':event.key==='End'?'details':tab==='interests'?'details':'interests';
    setTab(next);
    tabList.current?.querySelector<HTMLButtonElement>(`[data-hobby-tab="${next}"]`)?.focus({preventScroll:true});
   }}>
   {editorTabs.map(value=><button key={value} id={`${id}-${value}`} type="button" data-hobby-tab={value} role="tab"
    aria-selected={tab===value} aria-controls={`${id}-${value}-panel`} tabIndex={tab===value?0:-1}
    disabled={waiting} onClick={()=>setTab(value)}>{value==='interests'?t('选择爱好','Choose interests'):t('照片与介绍','Photos & notes')}</button>)}
  </div>
  </header>
  <div className="profile-edit-scroll" ref={scrollBody}>
  <ErrorBox message={error||(selected.length>MAX_PROFILE_HOBBIES?t(
   '最多选择 {0} 个爱好，请调整后保存。','Choose up to {0} hobbies before saving.',MAX_PROFILE_HOBBIES,
  ):'')}/>
  <div role="tabpanel" id={`${id}-interests-panel`} aria-labelledby={`${id}-interests`} hidden={tab!=='interests'}>
   <div className="profile-hobby-filter">
    <div className="profile-hobbies-search">
     <Search size={19} aria-hidden="true"/>
     <input type="search" aria-label={t('搜索爱好','Search hobbies')} placeholder={t('搜索爱好','Search hobbies')}
      value={query} disabled={busy} onChange={event=>setQuery(event.target.value)}/>
     {query&&<IconButton type="button" label={t('清空搜索','Clear search')} disabled={busy} onClick={()=>setQuery('')}><X size={17}/></IconButton>}
    </div>
    <select aria-label={t('爱好分类','Interest category')} value={category} disabled={waiting} onChange={event=>setCategory(event.target.value)}>
     <option value="">{t('全部分类','All categories')}</option>
     {groups.map(group=><option value={group.id} key={group.id}>{t(group.zh,group.en)}</option>)}
    </select>
   </div>
   <section className="profile-hobby-selection" aria-labelledby={`${id}-selected`}>
    <div className="profile-hobby-selection-heading">
     <h3 id={`${id}-selected`}>{t('已选爱好','Selected interests')}</h3>
     <span className="profile-hobbies-count" aria-live="polite" aria-label={t('已选爱好数量','Selected hobby count')}>{selected.length}/{MAX_PROFILE_HOBBIES}</span>
    </div>
    {!!selectionTags.length&&<ul className="profile-hobby-selected-tags">{selectionTags.map(value=>{
     const label=hobbyLabel(value,t);
     const checked=selected.includes(value);
     return <li key={value}><button type="button" data-restorable={!checked||undefined}
      aria-label={checked?t('移除爱好 {0}','Remove interest {0}',label):t('恢复爱好 {0}','Restore interest {0}',label)}
      disabled={waiting||!checked&&selected.length>=MAX_PROFILE_HOBBIES} onClick={()=>toggle(value)}>
      <span>{label}</span>{checked?<X size={14} aria-hidden="true"/>:<Plus size={14} aria-hidden="true"/>}
     </button></li>;
    })}</ul>}
   </section>
   {filtered.length?filtered.map(group=>{
    const isExpanded=expanded.includes(group.id),all=!!query.trim()||isExpanded;
    const visible=all?group.items:group.items.filter((item,index)=>index<group.preview||selected.includes(item.value));
    return <section className="profile-hobby-category" key={group.id} aria-labelledby={`${id}-${group.id}`}>
     <h3 id={`${id}-${group.id}`}>{t(group.zh,group.en)}</h3>
     <div id={`${id}-${group.id}-options`} className="profile-hobby-pills">{visible.map(item=>{
      const checked=selected.includes(item.value);
      return <button type="button" role="checkbox" aria-label={t(item.zh,item.en)} aria-checked={checked} key={item.id}
       disabled={waiting||!checked&&selected.length>=MAX_PROFILE_HOBBIES} onClick={()=>toggle(item.value)}>
       <span aria-hidden="true">{item.emoji}</span><span>{t(item.zh,item.en)}</span>{checked&&<Check size={13} aria-hidden="true"/>}
      </button>;
     })}</div>
     {!query.trim()&&(isExpanded||group.items.length>visible.length)&&<button type="button" className="profile-hobby-more"
      aria-label={(isExpanded?t('收起','Show less'):t('显示更多','Show more'))+' '+t(group.zh,group.en)}
      aria-expanded={isExpanded} aria-controls={`${id}-${group.id}-options`} disabled={waiting}
      onClick={()=>setExpanded(items=>isExpanded?items.filter(item=>item!==group.id):[...items,group.id])}>
      {isExpanded?t('收起','Show less'):t('显示更多','Show more')}<ChevronDown size={16} aria-hidden="true"/>
     </button>}
    </section>;
   }):!matchingLegacy.length&&<Empty title={t('未找到爱好','No hobbies found')} description={t('试试其他关键词或分类。','Try another keyword or category.')}/>}
  </div>
  <div role="tabpanel" id={`${id}-details-panel`} aria-labelledby={`${id}-details`} hidden={tab!=='details'}>
   {currentCategory?<div className="profile-hobby-image-editor">
    <label className="profile-hobby-field">
     <span>{t('选择爱好大类','Choose a hobby category')}</span>
     <select value={currentCategoryId} disabled={waiting} onChange={event=>setDetailCategoryId(event.target.value)}>
      {selectedCategories.map(group=><option key={group.id} value={group.id}>{t(group.zh,group.en)}</option>)}
     </select>
    </label>
    <div className="profile-hobby-image-header">
     <h3 className="profile-hobby-image-heading">{t('爱好图片','Hobby photos')}</h3>
     <span className="profile-hobby-image-count">{currentPhotos.length>HOBBY_PHOTO_LIMIT?
      t('{0} 张','{0} photos',currentPhotos.length):`${currentPhotos.length}/${HOBBY_PHOTO_LIMIT}`}</span>
    </div>
    <ul className="profile-hobby-image-list">{currentPhotos.map((mediaId,index)=><li key={mediaId}>
     <Cover src={`${API_BASE}/media/${encodeURIComponent(mediaId)}`} alt={t('第 {0} 张爱好图片','Hobby photo {0}',index+1)}/>
     <div className="profile-hobby-image-actions">
      <IconButton type="button" label={t('更换图片','Replace photo')} disabled={waiting} onClick={()=>choosePhotos(index)}><RefreshCw size={15} aria-hidden="true"/></IconButton>
      <IconButton type="button" className="profile-hobby-image-remove" label={t('移除图片','Remove photo')} disabled={waiting}
       onClick={()=>setPhotos(currentCategoryId,currentPhotos.filter((_,i)=>i!==index))}><Trash2 size={15} aria-hidden="true"/></IconButton>
     </div>
    </li>)}
    {currentPhotos.length<HOBBY_PHOTO_LIMIT&&<li><button type="button" className="profile-hobby-image-upload" disabled={waiting} onClick={()=>choosePhotos(null)}>
     {uploading?<EarthSpinner small/>:<ImagePlus size={19} aria-hidden="true"/>}
     {uploading?t('正在上传…','Uploading…'):t('添加图片','Add photos')}
    </button></li>}</ul>
    <input ref={photoInput} type="file" accept="image/*" multiple hidden disabled={waiting}
     onChange={event=>{
      const files=Array.from(event.target.files??[]);
      event.target.value='';
      if(files.length)void uploadPhotos(files);
     }}/>
    <label className="profile-hobby-intro-field">
     <span>{t('{0}介绍（选填）','{0} introduction (optional)',t(currentCategory.zh,currentCategory.en))}</span>
     <textarea value={currentIntro} maxLength={HOBBY_INTRO_LIMIT} rows={3} disabled={waiting}
      onChange={event=>{
       const intro=event.target.value;
       setIntroChanges(changes=>new Map(changes).set(currentCategoryId,intro));
      }}/>
    </label>
   </div>:<Empty title={t('先选择一个爱好','Choose an interest first')}
    action={<Button kind="secondary" type="button" onClick={()=>setTab('interests')}>{t('选择爱好','Choose interests')}</Button>}/>}
  </div>
  </div>
  <footer className="profile-edit-footer">
   <Button type="button" busy={busy} disabled={waiting||selected.length>MAX_PROFILE_HOBBIES} onClick={()=>void save()}>{t('保存爱好','Save hobbies')}</Button>
  </footer>
 </section>,appFrame.current??document.body);
}
