import {Images,Pencil} from 'lucide-react';
import type {ProfileLayout} from '@yotrip/contracts';
import {API_BASE} from '../../api';
import {useApp} from '../../context';
import {Cover} from '../../ui';
import {groupSelectedHobbies,hobbyKey,hobbyLabel,readHobbyDetails} from './profile-hobbies';

export function ProfileHobbyCards({userId,tags,layout,onEdit,onPreview,headingId,heading}:{
 userId:string;
 tags:string[];
 layout?:ProfileLayout|null;
 onEdit?:(trigger:HTMLButtonElement)=>void;
 onPreview:(index:number,trigger:HTMLButtonElement,photos:string[],label:string,photoLabels:string[])=>void;
 headingId:string;
 heading:string;
}){
 const {t,locale}=useApp();
 const groups=groupSelectedHobbies(tags);
 const {photos:savedPhotos,intros}=readHobbyDetails(layout);
 return <>
  <div className="owner-section-heading profile-hobby-heading">
   <h2 id={headingId}>{heading}</h2>
   {onEdit&&<button type="button" className="profile-hobby-card-edit owner-interest-card" aria-haspopup="dialog"
    onClick={event=>onEdit(event.currentTarget)} aria-label={t('编辑爱好','Edit hobbies')}>
    <Pencil size={16} aria-hidden="true"/>{t('编辑','Edit')}
   </button>}
  </div>
  {groups.length>0?<div className="profile-hobby-cards">
   {groups.map(group=>{
    const photos=[...new Map(group.items.flatMap(({value})=>
     (savedPhotos.get(hobbyKey(value))??[]).map(id=>[id,hobbyLabel(value,locale,userId)] as const)
    ))];
    const intro=intros.get(group.id);
    const title=group[locale];
    const albumName=t(`${title}照片`,`${title} photos`);
    const open=(index:number,trigger:HTMLButtonElement)=>onPreview(index,trigger,
     photos.map(([id])=>`${API_BASE}/media/${encodeURIComponent(id)}`),albumName,photos.map(([,label])=>label));
    return <article className="profile-hobby-card" key={group.id} data-hobby-category={group.id} aria-label={title}>
     <span className="profile-hobby-category-mark" aria-hidden="true">{group.items[0].hobby?.emoji||'✨'}</span>
     <div className="profile-hobby-card-copy">
      <h3>{title}</h3>
      <ul className="profile-hobby-card-tags">{group.items.map(({value})=><li key={value}>{hobbyLabel(value,locale,userId)}</li>)}</ul>
      {intro&&<p className="profile-hobby-card-intro">{intro}</p>}
      {!!photos.length&&<div className="profile-hobby-card-photos">
       {photos.slice(0,3).map(([id,label],index)=>{
        const original=`${API_BASE}/media/${encodeURIComponent(id)}`;
        return <button key={id} type="button" aria-haspopup="dialog"
         aria-label={t(`查看${label}照片 ${index+1}`,`View ${label} photo ${index+1}`)} onClick={event=>open(index,event.currentTarget)}>
         <Cover src={original} thumbnail={original+'?preview=cover'} alt=""/>
        </button>;
       })}
       {photos.length>3&&<button type="button" className="profile-hobby-more-photos" aria-haspopup="dialog"
        aria-label={t(`查看全部 ${photos.length} 张${albumName}`,`View all ${photos.length} ${albumName}`)} onClick={event=>open(3,event.currentTarget)}>
        <Images size={15} aria-hidden="true"/><span>+{photos.length-3}</span>
       </button>}
      </div>}
     </div>
    </article>;
   })}
  </div>:<p className="profile-hobby-empty">{t('还没有添加爱好','No hobbies added yet')}</p>}
 </>;
}
