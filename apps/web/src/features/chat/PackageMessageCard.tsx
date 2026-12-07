import {ChevronRight,LayoutGrid,MapPin} from 'lucide-react';
import type {ServicePackage} from '@yotrip/contracts';
import {useApp} from '../../context';
import {Cover,Loading,Modal} from '../../ui';
import {servicePackageCities,servicePackagePrice} from '../profile/ProfileServicePackages';
import './package-message.css';

export function PackageMessageCard({item,fallbackTitle,cityNames,onOpen}:{
 item?:ServicePackage;
 fallbackTitle:string;
 cityNames:ReadonlyMap<string,string>;
 onOpen:(trigger:HTMLButtonElement)=>void;
}){
 const {t,locale}=useApp();
 const cities=item?servicePackageCities(item.cityIds,cityNames,t):'';
 return <button className="package-message-card" type="button" aria-haspopup="dialog" onClick={event=>onOpen(event.currentTarget)}>
  <span className="package-message-label">
   <LayoutGrid size={15} aria-hidden="true"/>{t('服务套餐','Experience')}<ChevronRight className="package-message-chevron" size={16} aria-hidden="true"/>
  </span>
  <span className="package-message-summary">
   <span className="package-message-cover" aria-hidden="true"><Cover src={item?.image} alt=""/></span>
   <span className="package-message-copy">
    <strong className="package-message-title">{item?.title||fallbackTitle}</strong>
    {item&&<span className="package-message-price">{servicePackagePrice(item,locale)}</span>}
    {cities&&<span className="package-message-cities"><MapPin size={13} aria-hidden="true"/><span>{cities}</span></span>}
   </span>
  </span>
 </button>;
}

export function PackageMessageDetails({item,fallbackTitle,cityNames,loading,onClose}:{
 item?:ServicePackage;
 fallbackTitle:string;
 cityNames:ReadonlyMap<string,string>;
 loading:boolean;
 onClose:()=>void;
}){
 const {t,locale}=useApp();
 const cities=item?servicePackageCities(item.cityIds,cityNames,t):'';
 return <Modal title={t('服务套餐详情','Experience details')} onClose={onClose} className="package-message-details">
  <div className="package-message-details-content">
   {item?.image&&<Cover src={item.image} alt="" loading="eager"/>}
   <h3>{item?.title||fallbackTitle}</h3>
   {item?<>
    <dl className="package-message-details-facts">
     <div><dt>{t('服务价格','Price')}</dt><dd className="package-message-price">{servicePackagePrice(item,locale)}</dd></div>
     {cities&&<div><dt>{t('服务城市','Service cities')}</dt><dd>{cities}</dd></div>}
    </dl>
    {item.description&&<div className="package-message-details-description">
     <h4>{t('服务内容','What’s included')}</h4><p>{item.description}</p>
    </div>}
   </>:loading?<Loading label={t('正在加载套餐','Loading experience')}/>:<p>{t('套餐详情暂不可查看。','Experience details are unavailable.')}</p>}
  </div>
 </Modal>;
}
