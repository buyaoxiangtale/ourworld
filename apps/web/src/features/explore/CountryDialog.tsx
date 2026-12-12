import {contentLocale,placeText} from '@yotrip/contracts';
import {ArrowRight} from 'lucide-react';
import type {Place} from '@yotrip/contracts';
import {useApp} from '../../context';
import {errorMessage} from '../../hooks';
import {Button,Cover,ErrorBox,Modal} from '../../ui';
import {PlaceDetailsLoading} from './PlaceDetailsLoading';
import type {CountryDetail} from './useCountryDetails';

export function CountryDialog({country,detail,hidden,onRetry,onClose,onBrowse}:{country:Place;detail?:CountryDetail;hidden:boolean;onRetry:()=>void;onClose:()=>void;onBrowse:(country:Place)=>void}){
 const {locale,t}=useApp();
 const current=detail?.status==='ready'?detail.place:country;
 return <Modal title={placeText(current.name,locale)} hidden={hidden} className="country-info-modal" onClose={onClose} modal={false}
  heading={<div className="country-detail-heading"><h2>{placeText(current.name,locale)}</h2>{!hidden&&!detail&&<PlaceDetailsLoading kind="country"/>}</div>}
  footer={<Button onClick={()=>onBrowse(current)}>{t('浏览城市','Browse cities')}<ArrowRight size={19}/></Button>}>
  {current.image&&<div className="country-dialog-cover">
   {detail&&<Cover src={current.image} alt={current.imageCredit?.title[contentLocale(locale)]??placeText(current.name,locale)}/>}
  </div>}
  <div className="place-detail-description country-dialog-description">{current.description[contentLocale(locale)]?current.description[contentLocale(locale)].split(/\n\s*\n/).map((paragraph,index)=><p key={index}>{paragraph}</p>):<p>{t('详细介绍正在整理中。','More information is being prepared.')}</p>}</div>
  {detail?.status==='error'&&<ErrorBox message={errorMessage(detail.cause)} retry={onRetry}/>}
 </Modal>;
}
