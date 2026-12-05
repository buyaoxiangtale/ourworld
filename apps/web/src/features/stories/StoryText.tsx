import { useMemo } from 'react';
import { storyNeedsTranslation, textNeedsTranslation, translateStory, type Post, translateText } from '@yotrip/contracts';
import { useApp } from '../../context';
import { api } from '../../api';
import { useLoad } from '../../hooks';
import { SourceChanged, sameText, useTranslation } from '../translation/useTranslation';

export function StoryText({post}:{post:Post}) {
  const {locale}=useApp();
  const copy=post.translations?.[locale];
  if (!copy && post.id.startsWith('city-journal-')) return <SeededStoryText post={post}/>;
  return <StoryContent post={post} prepared={copy}/>;
}

type Copy=Pick<Post,'title'|'body'>;
function SeededStoryText({post}:{post:Post}) {
  const {locale}=useApp();
  const local=useLoad(async()=>{
    const {preparedStory}=await import('./preparedStory');
    return preparedStory(post,locale);
  },[post.id,post.cityId,post.title,post.body,locale]);
  return <StoryContent post={post} prepared={local.data??undefined} checking={local.loading}/>;
}

function StoryContent({post,prepared,checking=false}:{post:Post;prepared?:Copy;checking?:boolean}) {
  const {locale}=useApp();
  const {id,title,body}=post;
  const needsTranslation=useMemo(()=>storyNeedsTranslation({title,body},locale),[title,body,locale]);
  const translation=useTranslation([id,title,body], async signal=>{
    if (post.translations !== undefined) {
      const fresh=await api<Post>('/posts/'+encodeURIComponent(id),{signal});
      if (fresh.title!==title || fresh.body!==body) throw new SourceChanged();
      return fresh.translations?.[locale];
    }
    // Older API instances do not include the persistent cache during rollout.
    return translateStory(post,locale,signal,id.startsWith('city-journal-'));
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

export function CommentText({id,body}:{id:string;body:string}) {
  const {locale}=useApp();
  const needsTranslation=useMemo(()=>textNeedsTranslation(body,locale),[body,locale]);
  const translation=useTranslation([id,body],signal=>translateText(body,locale,signal),value=>sameText(value,body),needsTranslation?undefined:body);
  return <>
    <p className="preserve-lines" lang={translation.value?locale:undefined}>{translation.value??body}</p>
    {translation.button && <div className="story-translation comment-translation">{translation.button}</div>}
    {translation.error}
  </>;
}
