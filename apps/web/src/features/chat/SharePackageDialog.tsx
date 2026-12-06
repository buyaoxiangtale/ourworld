import {MapPin,Send} from 'lucide-react';
import type {ServicePackage} from '@yotrip/contracts';
import {useApp} from '../../context';
import {Cover,ErrorBox,Loading,Modal} from '../../ui';
import {servicePackageCities,servicePackagePrice} from '../profile/ProfileServicePackages';
import {usePackageCityNames,usePublishedPackages} from './chat-packages';
import './share-package-dialog.css';

export function SharePackageDialog({userId,onClose,onSend}:{
 userId:string;
 onClose:()=>void;
 onSend:(item:ServicePackage)=>void;
}){
 const {t,locale}=useApp();
 const packages=usePublishedPackages(userId);
 const cityNames=usePackageCityNames(packages.data?.some(item=>item.cityIds.length>0)??false,locale);
 return <Modal title={t('分享服务套餐','Share an experience')} onClose={onClose} className="share-package-dialog">
  <ErrorBox message={packages.error} retry={packages.reload}/>
  {packages.loading?<Loading/>:packages.data?.length?<ul className="share-package-list">
   {packages.data.map(item=>{
    const cities=servicePackageCities(item.cityIds,cityNames,t);
    const sendLabel=t(`发送套餐「${item.title}」`,`Send experience: ${item.title}`);
    return <li key={item.id}>
     <button type="button" className="share-package-row" onClick={()=>onSend(item)} title={sendLabel}>
      <span className="share-package-cover" aria-hidden="true"><Cover src={item.image} alt=""/></span>
      <span className="share-package-copy">
       <strong className="share-package-title">{item.title}</strong>
       <span className="share-package-price">{servicePackagePrice(item,locale)}</span>
       {cities&&<span className="share-package-cities"><MapPin size={13} aria-hidden="true"/><span>{cities}</span></span>}
      </span>
      <span className="share-package-send" aria-hidden="true"><Send size={17}/></span>
     </button>
    </li>;
   })}
  </ul>:!packages.error&&packages.data&&<p className="share-package-empty">{t('暂无可分享的服务套餐','No experiences to share yet')}</p>}
 </Modal>;
}
