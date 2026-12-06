import {LayoutGrid,MapPin} from 'lucide-react';
import type {ServicePackage} from '@yotrip/contracts';
import {useApp} from '../../context';
import {Cover} from '../../ui';
import {servicePackageCities,servicePackagePrice} from '../profile/ProfileServicePackages';
import './package-message.css';

export function PackageMessageCard({item,fallbackTitle,cityNames}:{
 item?:ServicePackage;
 fallbackTitle:string;
 cityNames:ReadonlyMap<string,string>;
}){
 const {t,locale}=useApp();
 const cities=item?servicePackageCities(item.cityIds,cityNames,t):'';
 return <div className="package-message-card">
  <div className="package-message-label"><LayoutGrid size={15} aria-hidden="true"/>{t('服务套餐','Experience')}</div>
  <div className="package-message-summary">
   <span className="package-message-cover" aria-hidden="true"><Cover src={item?.image} alt=""/></span>
   <div className="package-message-copy">
    <strong className="package-message-title">{item?.title||fallbackTitle}</strong>
    {item&&<span className="package-message-price">{servicePackagePrice(item,locale)}</span>}
    {cities&&<span className="package-message-cities"><MapPin size={13} aria-hidden="true"/><span>{cities}</span></span>}
   </div>
  </div>
 </div>;
}
