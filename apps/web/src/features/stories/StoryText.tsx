import { useMemo } from 'react';
import { detectAll } from 'tinyld/light';
import { translateStory, type Locale, type Post, translateText } from '@yotrip/contracts';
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
  const needsTranslation=useMemo(()=>textNeedsTranslation(`${title}\n${body}`,locale),[title,body,locale]);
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

function textNeedsTranslation(body:string, locale:Locale) {
  // Keep letters and accents for detection. Emoji can include variation
  // selectors and a keycap mark, even though they are not textual accents.
  const text=body.replace(/(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/[\p{Variation_Selector}\u20E3]/gu, '')
    .replace(/[^\p{L}\p{M}'’]+/gu, ' ').trim();
  const letters=text.replace(/[^\p{L}]/gu, '');
  if (!letters) return false;
  if (locale==='en' && !/^\p{Script=Latin}+$/u.test(letters)) return true;

  // Common short reactions can be too short for language detection.
  const englishReaction=/^(?:amazing|awesome|beautiful|cool|great|hello|nice|thanks|wonderful|wow|looks great|nice photo|so beautiful)$/i;
  if (locale==='en' && englishReaction.test(text)) return false;
  const [best, next]=detectAll(text);
  if (locale==='zh' && !best && /^\p{Script=Han}+$/u.test(letters)) return false;
  return best?.lang!==locale || best.accuracy<=(next?.accuracy??0)*1.2;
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
