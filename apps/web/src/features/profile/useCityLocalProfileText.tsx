import {useState} from 'react';
import {Languages} from 'lucide-react';
import type {Locale, ProfileBlock, User} from '@yotrip/contracts';
import {useApp} from '../../context';
import {cityLocalProfileLanguage, cityLocalProfileText} from './city-local-profile';

export function useCityLocalProfileText(user: User, sourceBlocks: ProfileBlock[] = []) {
 const {locale,t}=useApp();
 const originalLanguage=cityLocalProfileLanguage(user);
 const [translatedTo,setTranslatedTo]=useState<Locale|null>(null);
 const translated=!!originalLanguage && originalLanguage!==locale && translatedTo===locale;
 const textLanguage=translated?locale:originalLanguage;
 const {bio,blocks,hasTranslation}=cityLocalProfileText(user.bio,sourceBlocks,textLanguage);
 const translation=hasTranslation && originalLanguage!==locale && (
  <button className="profile-translate" type="button" onClick={()=>setTranslatedTo(translated?null:locale)}>
   <Languages size={15} aria-hidden="true"/>
   {translated?t('查看原文','Show original'):t('翻译成中文','Translate to English')}
  </button>
 );
 return {bio,blocks,textLanguage,translation};
}
