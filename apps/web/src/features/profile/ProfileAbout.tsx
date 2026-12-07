import {useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref} from 'react';
import {Check, Image, ImagePlus, Pencil, Trash2} from 'lucide-react';
import type {BioBackground, ProfileDraft, ProfileLayout} from '@yotrip/contracts';
import {api, send, upload} from '../../api';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {Button, ErrorBox, IconButton} from '../../ui';
import {LifePuzzleBoard} from './LifePuzzleBoard';
import type {PhotoAlbum} from './PuzzlePhotoViewer';
import {centeredCrop, makePuzzlePiece, readLifePuzzle, writeLifePuzzle, type PuzzlePiece} from './life-puzzle';

export function BioBackgroundImage({background,thumbnail,lazy}: {background: BioBackground;thumbnail?:string;lazy?:boolean}) {
 const [failedThumbnail,setFailedThumbnail]=useState<string>();
 const preview=thumbnail!==failedThumbnail?thumbnail:undefined;
 return <img className="profile-bio-background" src={preview||background.image} alt="" style={{opacity:background.opacity/100}}
  loading={lazy?'lazy':undefined} decoding={lazy?'async':undefined} onError={preview?()=>setFailedThumbnail(preview):undefined}/>;
}

export interface ProfileAboutEditor {
 finish: () => Promise<boolean>;
}

export function ProfileAbout({bio, bioBackground, layout, photoPreviews, lazyPhotos, headingId, heading, language, ref, onEditBio, onPreview, onBusyChange, onPublished}: {
 bio: string;
 bioBackground?: BioBackground;
 layout: ProfileLayout | null;
 photoPreviews?: Record<string,string>;
 lazyPhotos?: boolean;
 headingId: string;
 heading: string;
 language?: string;
 ref?: Ref<ProfileAboutEditor>;
 onEditBio?: () => void;
 onPreview?: (index:number,trigger:SVGPathElement,album:PhotoAlbum)=>void;
 onBusyChange?: (busy: boolean) => void;
 onPublished?: () => void;
}) {
 const {t} = useApp();
 const [editing, setEditing] = useState(false);
 const [selected, setSelected] = useState(0);
 const [working, setWorking] = useState<PuzzlePiece[] | null>(null);
 const [dirty, setDirty] = useState(false);
 const [loading, setLoading] = useState(false);
 const [uploading, setUploading] = useState(false);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 const draft = useRef<ProfileDraft | null>(null);
 const draftRequest = useRef<Promise<ProfileDraft> | null>(null);
 const editor = useRef<HTMLDivElement>(null);
 const puzzleScroll = useRef<HTMLDivElement>(null);
 const puzzleGallery = useRef<HTMLDivElement>(null);
 const revealNextColumn = useRef(false);
 const input = useRef<HTMLInputElement>(null);
 const target = useRef<number | null>(null);
 const pieces = (onEditBio && working) || readLifePuzzle(layout);
 const piece = pieces[selected];
 const busy = loading || uploading || saving;

 useEffect(() => {
  if (!editing) setWorking(null);
 }, [layout]);
 useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

 useEffect(() => {
  if (!revealNextColumn.current) return;
  revealNextColumn.current = false;
  const column = puzzleGallery.current;
  if (column) puzzleScroll.current?.scrollTo({
   left: column.clientWidth,
   behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
 }, [pieces.length]);

 useLayoutEffect(() => {
  if (!editing) return;
  const controls = editor.current;
  const preview = puzzleScroll.current;
  const scroller = controls?.closest<HTMLElement>('.tab-panel');
  if (!controls || !preview || !scroller) return;
  const viewport = scroller.getBoundingClientRect();
  const nextTop = preview.getBoundingClientRect().top - viewport.top - 6;
  const nextBottom = controls.getBoundingClientRect().bottom - viewport.bottom + 6;
  // Move only on entry. Keep the preview visible while the user adjusts a slider.
  const shift = Math.min(nextTop, Math.max(0, nextBottom));
  if (shift) scroller.scrollBy({top: shift, behavior: 'instant'});
 }, [editing]);

 const loadDraft = () => {
  draft.current = null;
  setLoading(true);
  setError('');
  const request = api<ProfileDraft>('/profile/draft');
  draftRequest.current = request;
  void request.then(value => {
   draft.current = value;
   const next = readLifePuzzle(value.layout);
   setWorking(next);
   setSelected(index => Math.min(index, next.length));
  }).catch(e => setError(errorMessage(e))).finally(()=>setLoading(false));
 };
 const select = (index: number) => {
  if (uploading || saving) return;
  setSelected(index);
  if (!editing) {
   setEditing(true);
   loadDraft();
  }
  if (index === pieces.length) {
   target.current = null;
   input.current?.click();
  }
 };
 const pick = () => {
  target.current = piece ? selected : null;
  input.current?.click();
 };
 const change = (next: PuzzlePiece[]) => {
  setWorking(next);
  setDirty(true);
  setError('');
 };
 const uploadPhoto = async (file: File) => {
  setUploading(true);
  setError('');
  try {
   const base = working ?? readLifePuzzle((await draftRequest.current)?.layout ?? layout);
   const at = target.current ?? base.length;
   const {url} = await upload(file);
   const next = [...base];
   next[at] = next[at] ? {...next[at], ...centeredCrop, photo: url, showOnCard:undefined} : makePuzzlePiece(url);
   if (base.length === 1 && at === base.length) revealNextColumn.current = true;
   change(next);
   setSelected(at);
  } catch (e) {
   setError(errorMessage(e));
  } finally {
   setUploading(false);
  }
 };
 const adjust = (fields: Partial<PuzzlePiece>) => {
  if (!piece || busy || !draft.current) return;
  setWorking(current => (current ?? pieces).map((item,index)=>index===selected?{...item,...fields}:item));
  setDirty(true);setError('');
 };
 const remove = () => {
  const next = pieces.filter((_,index)=>index!==selected);
  change(next);
  setSelected(Math.min(selected,next.length));
 };
 const toggleCardPhoto = () => {
  if(!piece||busy||!draft.current)return;
  change(pieces.map((item,index)=>({...item,showOnCard:index===selected&&!piece.showOnCard?true:undefined})));
 };
 const save = async (done = false) => {
  const previous = draft.current;
  if (busy) return false;
  if (!dirty) {
   if (done) {setEditing(false);setWorking(null);setError('');}
   return true;
  }
  if (!previous) return false;
  const next = writeLifePuzzle(previous.layout,pieces);
  if (!next) {
   setError(t('拼图已超出主页容量，请删减照片后重试。','The puzzle exceeds the profile capacity. Remove some photos and try again.'));
   return false;
  }
  setSaving(true);setError('');
  try {
   const saved = await send<ProfileDraft>('/profile/draft',{revision:previous.revision,layout:next},'PUT');
   draft.current = saved;
   await send('/profile/publish',{revision:saved.revision});
   setDirty(false);
   if (done) setEditing(false);
   onPublished?.();
   return true;
  } catch (e) {
   setError(errorMessage(e));
   return false;
  } finally {
   setSaving(false);
  }
 };
 useEffect(() => {
  if (!editing || !dirty || busy || error) return;
  const timer = window.setTimeout(()=>void save(),650);
  return ()=>window.clearTimeout(timer);
 }, [editing,dirty,busy,error,working]);

 useImperativeHandle(ref, () => ({
  finish: async () => {
   if (!editing) return true;
   const saved = await save(true);
   if (!saved) editor.current?.focus();
   return saved;
  },
 }));

 const showBio = Boolean(onEditBio || bio.trim() || bioBackground);
 const showPuzzle = Boolean(onEditBio || pieces.length);
 if (!showBio && !showPuzzle) return null;

 return <section className="owner-section owner-about" aria-labelledby={headingId}>
  <header className="owner-section-heading">
   <h2 id={headingId}>{heading}</h2>
  </header>
  <div className="life-puzzle-layout" data-columns={showBio && showPuzzle ? 2 : 1} ref={puzzleScroll} role="group"
   aria-labelledby={headingId} tabIndex={pieces.length+Number(Boolean(onEditBio))>2 ? 0 : undefined}>
   {showBio&&<article className={`life-puzzle-bio${bioBackground?' has-bio-background':''}`}>
    {bioBackground&&<BioBackgroundImage background={bioBackground} thumbnail={photoPreviews?.[bioBackground.image]} lazy={lazyPhotos}/>}
    <div className="life-puzzle-bio-heading">
     <h3>{t('简介','Bio')}</h3>
     {onEditBio&&<IconButton label={t('编辑个人简介','Edit bio')} onClick={onEditBio}><Pencil size={16}/></IconButton>}
    </div>
    {(bio.trim()||onEditBio)&&<p lang={language} tabIndex={0}>{bio.trim() || t('介绍一下自己','Share a little about yourself')}</p>}
   </article>}
   {showPuzzle&&<div className="life-puzzle-gallery" ref={puzzleGallery}>
    <LifePuzzleBoard pieces={pieces} photoPreviews={photoPreviews} lazyPhotos={lazyPhotos} selected={editing ? selected : undefined} select={onEditBio ? select : undefined}
     preview={onPreview&&((index,trigger)=>onPreview(index,trigger,{
      photos:pieces.map(({photo})=>({src:photo})),
     }))}
     adjust={editing ? adjust : undefined} scrollContainer={puzzleScroll}/>
   </div>}
  </div>
  {onEditBio&&<input ref={input} className="life-puzzle-file" type="file" accept="image/*" hidden aria-label={t('选择拼图照片','Choose a puzzle photo')}
   onChange={event=>{
    const file=event.target.files?.[0];event.target.value='';
    if(file)void uploadPhoto(file);
   }}/>}
  {editing && <div className="life-puzzle-editor" ref={editor} tabIndex={-1}>
   <header><strong>{t(`第 ${Math.floor(selected / 2)+1} 列 · 第 ${selected % 2+1} 块`,`Column ${Math.floor(selected / 2)+1} · Piece ${selected % 2+1}`)}</strong>
    <span role="status">{loading?t('正在读取…','Loading…'):uploading?t('正在上传…','Uploading…'):saving?t('正在保存…','Saving…'):''}</span>
    <Button type="button" kind="secondary" className="life-puzzle-edit" busy={saving} disabled={loading||uploading} onClick={()=>void save(true)}>{t('完成编辑','Done')}</Button>
   </header>
   <fieldset className="life-puzzle-controls" disabled={busy||!piece}>
    <label>{t('缩放','Zoom')}<input type="range" min="100" max="300" value={Math.round((piece?.zoom??1)*100)}
     onChange={event=>adjust({zoom:Number(event.target.value)/100})}/><output>{Math.round((piece?.zoom??1)*100)}%</output></label>
    <label>{t('水平位置','Horizontal position')}<input type="range" min="-100" max="100" value={Math.round(piece?.panX??0)}
     onChange={event=>adjust({panX:Number(event.target.value)})}/></label>
    <label>{t('垂直位置','Vertical position')}<input type="range" min="-100" max="100" value={Math.round(piece?.panY??0)}
     onChange={event=>adjust({panY:Number(event.target.value)})}/></label>
   </fieldset>
   <div className="life-puzzle-actions">
    <Button type="button" kind="secondary" disabled={busy||!draft.current} onClick={pick}><ImagePlus size={16}/>{piece?t('替换照片','Replace photo'):t('上传照片','Upload photo')}</Button>
    {piece&&<Button type="button" kind="secondary" className="life-puzzle-card-photo" disabled={busy||!draft.current}
     aria-pressed={!!piece.showOnCard} onClick={toggleCardPhoto}>
     {piece.showOnCard?<Check size={16} aria-hidden="true"/>:<Image size={16} aria-hidden="true"/>}
     {piece.showOnCard?t('已设为卡片展示图','Card photo selected'):t('设为卡片展示图','Use as card photo')}
    </Button>}
    {piece && <Button type="button" kind="ghost" disabled={busy||!draft.current} onClick={remove}><Trash2 size={16}/>{t('删除这张照片','Remove photo')}</Button>}
   </div>
   <ErrorBox message={error} retry={!draft.current?loadDraft:dirty?()=>void save():undefined}/>
  </div>}
 </section>;
}
