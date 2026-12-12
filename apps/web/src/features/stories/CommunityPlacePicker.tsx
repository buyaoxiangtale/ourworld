import {placeText} from '@yotrip/contracts';
import { useState } from 'react';
import { Globe, MapPin } from 'lucide-react';
import type { Place } from '@yotrip/contracts';
import { useApp } from '../../context';
import { useLoad } from '../../hooks';
import { countryName } from '../../i18n';
import { Empty, ErrorBox, Loading } from '../../ui';
import { PlacePickerPage, PlacePickerRow } from '../explore/PlacePickerPage';
import { loadPlaceCatalogue } from '../explore/place-catalogue';

const normalize = (value: string) =>
 value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

export function CommunityPlacePicker({ selected, onClose, onChoose }: {
 selected: Place | null;
 onClose: () => void;
 onChoose: (place: Place | null) => void;
}) {
 const { locale, t } = useApp();
 const [query, setQuery] = useState('');
 const catalogue = useLoad(async () => {
  const [countries, cities] = await Promise.all([loadPlaceCatalogue('country'), loadPlaceCatalogue('city')]);
  return { countries, cities };
 });
 const countries = catalogue.data?.countries ?? [];
 const words = normalize(query).split(/\s+/).filter(Boolean);
 const matches = (place: Place) => {
  const text = normalize([
   placeText(place.name,locale), countryName(place,countries,locale), place.name.zh, place.name.en, ...(place.aliases ?? []),
   countryName(place, countries, 'zh'), place.country,
  ].join(' '));
  return words.every(word => text.includes(word));
 };
 const options = [
  { label: t('国家', 'Countries'), places: countries, Icon: Globe },
  { label: t('城市', 'Cities'), places: catalogue.data?.cities ?? [], Icon: MapPin },
 ].map(group => ({
  ...group,
  places: group.places.filter(matches).sort((a, b) => placeText(a.name,locale).localeCompare(placeText(b.name,locale), locale)),
 }));
 const resultCount = options.reduce((count, group) => count + group.places.length, 0);
 const searchLabel = t('搜索国家或城市', 'Search for a country or city');

 return (
  <PlacePickerPage title={t('筛选社区地点', 'Filter community by place')} onClose={onClose}
   search={{label:searchLabel,placeholder:searchLabel,value:query,onChange:setQuery,maxLength:100}}>
   {catalogue.data && <div className="service-cities-count"><span>{words.length
    ? t('找到 {0} 个地点','{0} places found',resultCount)
    : t('全部 {0} 个地点','{0} places in the catalogue',resultCount)}</span></div>}
   <ErrorBox message={catalogue.error} retry={catalogue.reload}/>
   <div className="service-cities-list" tabIndex={0}>
    <PlacePickerRow label={t('全部地点', 'All places')} icon={Globe} selected={!selected} onClick={() => onChoose(null)}/>
    {catalogue.loading && <Loading/>}
    {options.map(({ label, places, Icon }) => places.length > 0 &&
     <section className="community-place-group" key={label} aria-label={label}>
      <h3>{label}</h3>
      {places.map(place => <PlacePickerRow key={place.id} label={placeText(place.name,locale)}
       description={place.kind === 'city' ? countryName(place, countries, locale) : undefined}
       icon={Icon} selected={place.id === selected?.id} onClick={() => onChoose(place)}/>)}
     </section>
    )}
    {!catalogue.loading && !catalogue.error && !resultCount &&
     <Empty title={t('没有找到相关地点', 'No matching places')}/>}
   </div>
  </PlacePickerPage>
 );
}
