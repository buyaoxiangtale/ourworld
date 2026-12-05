import { translateText, type User } from '@yotrip/contracts';
import { api } from '../../api';
import { useApp } from '../../context';
import { SourceChanged, sameText, useTranslation } from '../translation/useTranslation';
import {cityLocalProfileBio, cityLocalProfileLanguage} from './city-local-profile';

export function useCityLocalProfileText(user:User) {
  const {locale}=useApp();
  const originalLanguage=cityLocalProfileLanguage(user);
  const original=cityLocalProfileBio(user.bio,originalLanguage);
  const control=useTranslation([user.id,original],async signal=>{
    // Chat summaries can predate the latest publication or omit its translations.
    const fresh=(await api<{user:User}>('/users/'+encodeURIComponent(user.id),{signal})).user;
    if (cityLocalProfileBio(fresh.bio,originalLanguage) !== original) throw new SourceChanged();
    if (fresh.bioTranslations !== undefined) return fresh.bioTranslations[locale];
    return translateText(original,locale,signal);
  },value=>sameText(value,original),user.bioTranslations?.[locale]);
  const textLanguage=control.value!==undefined?locale:originalLanguage;
  const translation=control.button && originalLanguage!==locale && original
    ? <span className="profile-translation-action">{control.button}{control.error}</span>:null;
  return {bio:control.value??original,textLanguage,translation,isDemo:originalLanguage!==undefined};
}
