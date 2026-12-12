import {placeText} from '@yotrip/contracts';
import {ArrowRight,BookOpen} from 'lucide-react';
import {VideoThumbnail} from '../stories/StoryMedia';
import type {Place,Post,ProfileStoryStats} from '@yotrip/contracts';
import {api} from '../../api';
import {useApp} from '../../context';
import {useLoad} from '../../hooks';
import {formatDate} from '../../i18n';
import {Button,Cover} from '../../ui';

export function ProfileJourneyStats({stats,footprintCount}:{stats?:ProfileStoryStats;footprintCount?:number}){
 const {t,locale:language}=useApp();
 const count=(value:number|undefined)=>value===undefined?'—':value.toLocaleString(language);
 return <dl className="profile-journey-stats" aria-label={t('旅行记录','Travel activity')}>
  <div><dt>{t('城市足迹',footprintCount===undefined?'Cities in stories':'Cities visited')}</dt><dd>{count(footprintCount??stats?.cityCount)}</dd></div>
  <div><dt>{t('篇手记','Stories')}</dt><dd>{count(stats?.storyCount)}</dd></div>
 </dl>;
}

export function LatestProfileStory({post,places,headingId='owner-latest-story-title',onOpen,onBrowse,onWrite,permalink=false}:{
 post?:Post;
 places:Place[];
 headingId?:string;
 onOpen:(trigger:HTMLElement,post:Post)=>void;
 onBrowse?:(trigger:HTMLButtonElement)=>void;
 onWrite?:(button:HTMLButtonElement)=>void;
 permalink?:boolean;
}){
 const {t,locale}=useApp();
 const cityId=post?.cityId;
 const localCity=places.find(place=>place.id===cityId);
 const {data:loadedCity}=useLoad(()=>cityId&&!localCity?api<Place>('/places/'+encodeURIComponent(cityId)):Promise.resolve(undefined),[cityId,!!localCity]);
 const city=localCity??(loadedCity?.id===cityId?loadedCity:undefined);
 const date=post?.createdAt?formatDate(post.createdAt,locale):'';
 const metadata=[placeText(city?.name,locale),date].filter(Boolean).join(' · ');
 if(!post&&!onWrite)return null;
 const card=post&&<>
   {!post.mediaHeld&&post.images[0]?<Cover className="profile-latest-story-image" src={post.images[0]} thumbnail={post.imagePreviews?.cover} alt=""/>:
    !post.mediaHeld&&post.video?<VideoThumbnail key={post.video.url} src={post.video.url} className="profile-latest-story-image"/>:
    <span className="profile-latest-story-image profile-latest-story-placeholder"><BookOpen size={24} aria-hidden="true"/></span>}
   <span className="profile-latest-story-copy"><strong>{post.title?.trim()||post.body?.trim()||t('手记','Story')}</strong>{metadata&&<small>{metadata}</small>}</span>
   <ArrowRight size={17} aria-hidden="true"/>
 </>;
 return <section className="owner-section profile-latest-story" aria-labelledby={headingId}>
  <div className="owner-section-heading">
   <h2 id={headingId}>{t('最新手记','Latest story')}</h2>
   {post&&onBrowse&&<Button type="button" kind="ghost" className="profile-latest-story-browse" aria-haspopup="dialog"
    onClick={event=>onBrowse(event.currentTarget)}>{t('查看全部手记','View all stories')}<ArrowRight size={15} aria-hidden="true"/></Button>}
  </div>
  {post?(permalink
   ?<a className="profile-latest-story-card" aria-haspopup="dialog" href={`/?story=${encodeURIComponent(post.id)}`} onClick={event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    onOpen(event.currentTarget,post);
   }}>{card}</a>
   :<button type="button" className="profile-latest-story-card" aria-haspopup="dialog" onClick={event=>onOpen(event.currentTarget,post)}>{card}</button>)
  :onWrite&&<div className="profile-latest-story-empty">
   <span>{t('还没有发布手记','No published stories yet')}</span>
   <Button type="button" className="profile-latest-story-publish" aria-haspopup="dialog" onClick={event=>onWrite(event.currentTarget)}>
    {t('去发布','Write a story')}<ArrowRight size={15} aria-hidden="true"/>
   </Button>
  </div>}
 </section>;
}
