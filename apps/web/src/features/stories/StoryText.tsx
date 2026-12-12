import { useMemo } from 'react';
import { storyNeedsTranslation, textNeedsTranslation, type Locale, type Post, type PostCommentTranslation, type StoryTranslation } from '@yotrip/contracts';
import { useApp } from '../../context';
import { api } from '../../api';
import { useLoad } from '../../hooks';
import { SourceChanged, sameText, useTranslation } from '../translation/useTranslation';
import { postPath } from './story-path';

export function StoryText({post}:{post:Post}) {
  const {translation:{locale}}=useApp();
  const preparedLocale=locale==='zh'||locale==='en'?locale:undefined;
  const copy=preparedLocale?post.translations?.[preparedLocale]:undefined;
  if (!copy && preparedLocale && post.id.startsWith('city-journal-')) return <SeededStoryText post={post} locale={preparedLocale}/>;
  return <StoryContent post={post} prepared={copy}/>;
}

type Copy=Pick<Post,'title'|'body'>;
function SeededStoryText({post,locale}:{post:Post;locale:Locale}) {
  const local=useLoad(async()=>{
    const {preparedStory}=await import('./preparedStory');
    return preparedStory(post,locale);
  },[post.id,post.cityId,post.title,post.body,locale]);
  return <StoryContent post={post} prepared={local.data??undefined} checking={local.loading}/>;
}

function StoryContent({post,prepared,checking=false}:{post:Post;prepared?:Copy;checking?:boolean}) {
  const {translation:{locale}}=useApp();
  const {id,title,body}=post;
  const needsTranslation=useMemo(()=>storyNeedsTranslation({title,body},locale),[title,body,locale]);
  const translation=useTranslation(locale,[id,title,body], async signal=>{
    const path=postPath(id);
    if (locale==='zh'||locale==='en'){
      const fresh=await api<Post>(path,{signal});
      if (fresh.title!==title || fresh.body!==body) throw new SourceChanged();
      return fresh.translations?.[locale];
    }
    const result=await api<StoryTranslation>(path+'/translation',{method:'POST',body:JSON.stringify({locale}),signal});
    if (result.source.title!==title || result.source.body!==body) throw new SourceChanged();
    return result;
  },copy=>sameText(copy.title,title) && sameText(copy.body,body),needsTranslation?prepared:{title,body});
  const text=translation.value??post;
  const lang=translation.value?locale:undefined;
  return <>
    <h2 lang={lang}>{text.title}</h2>
    {!checking && translation.button && <div className="story-translation">{translation.button}</div>}
    {translation.error}
    <p className="story-body preserve-lines" lang={lang}>{text.body}</p>
  </>;
}

export function CommentText({postId,id,body}:{postId:string;id:string;body:string}) {
  const {translation:{locale}}=useApp();
  const needsTranslation=useMemo(()=>textNeedsTranslation(body,locale),[body,locale]);
  const translation=useTranslation(locale,[postId,id,body],async signal=>{
    const path=`${postPath(postId)}/comments/${encodeURIComponent(id)}/translation`;
    const result=await api<PostCommentTranslation>(path,{method:'POST',body:JSON.stringify({locale}),signal});
    if (result.source!==body) throw new SourceChanged();
    return result.body;
  },value=>sameText(value,body),needsTranslation?undefined:body);
  return <>
    <p className="preserve-lines" lang={translation.value?locale:undefined}>{translation.value??body}</p>
    {translation.button && <div className="story-translation comment-translation">{translation.button}</div>}
    {translation.error}
  </>;
}
