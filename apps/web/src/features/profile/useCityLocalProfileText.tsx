import { translateText, type ProfileBlock, type User } from '@yotrip/contracts';
import { api } from '../../api';
import { useApp } from '../../context';
import { SourceChanged, sameText, useTranslation } from '../translation/useTranslation';
import {cityLocalProfileLanguage, cityLocalProfileText} from './city-local-profile';

export function useCityLocalProfileText(user:User, sourceBlocks:ProfileBlock[] = []) {
  const {locale}=useApp();
  const originalLanguage=cityLocalProfileLanguage(user);
  const original=cityLocalProfileText(user.bio,sourceBlocks,originalLanguage);
  const localizedBlocks=originalLanguage && original.hasTranslation?cityLocalProfileText(user.bio,sourceBlocks,locale).blocks:original.blocks;
  const promptsChange=localizedBlocks!==original.blocks && JSON.stringify(localizedBlocks)!==JSON.stringify(original.blocks);
  const control=useTranslation([user.id,original.bio],async signal=>{
    // Chat summaries can predate the latest publication or omit its translations.
    const fresh=(await api<{user:User}>('/users/'+encodeURIComponent(user.id),{signal})).user;
    if (cityLocalProfileText(fresh.bio,[],originalLanguage).bio !== original.bio) throw new SourceChanged();
    if (fresh.bioTranslations !== undefined) return fresh.bioTranslations[locale];
    return translateText(original.bio,locale,signal);
  },value=>sameText(value,original.bio) && !promptsChange,user.bioTranslations?.[locale]);
  const translated=control.value!==undefined;
  const textLanguage=translated?locale:originalLanguage;
  const translation=control.button && originalLanguage!==locale && (original.bio || original.hasTranslation)
    ? <span className="profile-translation-action">{control.button}{control.error}</span>:null;
  return {bio:control.value??original.bio,blocks:translated?localizedBlocks:original.blocks,
    textLanguage,translation,isDemo:originalLanguage!==undefined};
}
