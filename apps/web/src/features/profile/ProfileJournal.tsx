import {ArrowRight,BookOpen} from 'lucide-react';
import type {Place,Post,ProfileStoryStats} from '@yotrip/contracts';
import {api} from '../../api';
import {useApp} from '../../context';
import {useLoad} from '../../hooks';
import {formatDate} from '../../i18n';
import {Button,Cover} from '../../ui';

export function ProfileJourneyStats({stats,rating}:{stats?:ProfileStoryStats;rating?:number}){
 const {t,locale}=useApp();
 const language=locale==='zh'?'zh-CN':'en';
 const count=(value:number|undefined)=>value===undefined?'—':value.toLocaleString(language);
 const score=rating===undefined?'—':rating.toLocaleString(language,{minimumFractionDigits:1,maximumFractionDigits:1});
 return <dl className="profile-journey-stats" aria-label={t('旅行记录','Travel activity')}>
  <div><dt>{t('城市足迹','Cities in stories')}</dt><dd>{count(stats?.cityCount)}</dd></div>
  <div><dt>{t('篇手记','Stories')}</dt><dd>{count(stats?.storyCount)}</dd></div>
  <div><dt>{t('旅人评分','Traveller rating')}</dt><dd aria-label={rating===undefined?t('暂无评分','No rating yet'):undefined}>{score}</dd></div>
 </dl>;
}

export function LatestProfileStory({post,places,onOpen,onWrite}:{post?:Post;places:Place[];onOpen:(button:HTMLButtonElement,post:Post)=>void;onWrite:(button:HTMLButtonElement)=>void}){
 const {t,locale}=useApp();
 const cityId=post?.cityId;
 const localCity=places.find(place=>place.id===cityId);
 const {data:loadedCity}=useLoad(()=>cityId&&!localCity?api<Place>('/places/'+encodeURIComponent(cityId)):Promise.resolve(undefined),[cityId,!!localCity]);
 const city=localCity??(loadedCity?.id===cityId?loadedCity:undefined);
 const date=post?.createdAt?formatDate(post.createdAt,locale):'';
 const metadata=[city?.name[locale],date].filter(Boolean).join(' · ');
 return <section className="owner-section profile-latest-story" aria-labelledby="owner-latest-story-title">
  <div className="owner-section-heading"><h2 id="owner-latest-story-title">{t('最新手记','Latest story')}</h2></div>
  {post?.title?<button type="button" className="profile-latest-story-card" aria-haspopup="dialog" onClick={event=>onOpen(event.currentTarget,post)}>
   {post.images[0]?<Cover className="profile-latest-story-image" src={post.images[0]} alt=""/>:
    <span className="profile-latest-story-image profile-latest-story-placeholder"><BookOpen size={24} aria-hidden="true"/></span>}
   <span className="profile-latest-story-copy"><strong>{post.title}</strong>{metadata&&<small>{metadata}</small>}</span>
   <ArrowRight size={17} aria-hidden="true"/>
  </button>:<div className="profile-latest-story-empty">
   <span>{t('还没有发布手记','No published stories yet')}</span>
   <Button type="button" className="profile-latest-story-publish" aria-haspopup="dialog" onClick={event=>onWrite(event.currentTarget)}>
    {t('去发布','Write a story')}<ArrowRight size={15} aria-hidden="true"/>
   </Button>
  </div>}
 </section>;
}
