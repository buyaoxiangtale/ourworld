import {useState} from 'react';
import {ReportDialog} from '../moderation/ReportDialog';
import {placeText} from '@yotrip/contracts';
import {ChevronDown,MapPin,Pencil} from 'lucide-react';
import type {Place,ServicePackage} from '@yotrip/contracts';
import {useApp} from '../../context';
import {unitLabels,type Translate} from '../../i18n';
import {Cover} from '../../ui';

export function servicePackagePrice(item:ServicePackage,t:Translate){
 const labels=unitLabels[item.unit as keyof typeof unitLabels];
 const unit=labels?t(...labels):item.unit;
 return `${item.currency} ${item.price} / ${unit}`;
}

export function servicePackageCities(cityIds:string[],names:ReadonlyMap<string,string>,t:Translate){
 const cities=cityIds.map(id=>names.get(id)).filter(Boolean);
 const count=cityIds.length;
 return cities.length===count?cities.join(' · '):t('{0} 座城市',count===1?'1 city':'{0} cities',count);
}

export function ProfileServicePackages({packages,places,userId,headingId,onEdit}:{
 packages:ServicePackage[];
 places:Place[];
 userId:string;
 headingId:string;
 onEdit?:(trigger:HTMLButtonElement)=>void;
}){
 const {t,locale,safetyEnabled,user}=useApp();
 const [report,setReport]=useState('');
 const published=packages.filter(item=>item.userId===userId&&item.status==='published');
 if(!published.length&&!onEdit)return null;
 const cityNames=new Map(places.filter(place=>place.kind==='city').map(place=>[place.id,placeText(place.name,locale)]));
 return <section className="owner-section public-service-packages" aria-labelledby={headingId}>
  <div className="owner-section-heading profile-packages-heading">
   <h2 id={headingId}>{t('服务套餐','Experiences')}</h2>
   {onEdit&&<button type="button" className="profile-packages-edit" aria-haspopup="dialog" aria-label={t('编辑服务套餐','Edit experiences')}
    onClick={event=>onEdit(event.currentTarget)}><Pencil size={16} aria-hidden="true"/>{t('编辑','Edit')}</button>}
  </div>
  {published.length>0?<ul className="public-service-package-list">
   {published.map(item=>{
    const cityText=servicePackageCities(item.cityIds,cityNames,t);
    return <li key={item.id}>
     <details className="public-service-package" name={headingId}>
      <summary tabIndex={0}>
       {item.image&&<Cover src={item.image} alt=""/>}
       <span className="public-service-package-copy">
        <strong className="public-service-package-title">{item.title}</strong>
        <span className="public-service-package-price">{servicePackagePrice(item,t)}</span>
        {cityText&&<span className="public-service-package-cities"><MapPin size={13} aria-hidden="true"/>{cityText}</span>}
       </span>
       <ChevronDown className="public-service-package-chevron" size={17} aria-hidden="true"/>
      </summary>
      <p className="public-service-package-description">{item.description}</p>
      {safetyEnabled&&user?.id!==userId&&<button type="button" className="button ghost" onClick={()=>setReport(item.id)}>{t('举报','Report')}</button>}
     </details>
    </li>;
   })}
  </ul>:<p className="profile-packages-empty">{t('暂无公开套餐','No published experiences yet')}</p>}
  {report&&<ReportDialog targetType="package" targetId={report} onClose={()=>setReport('')}/>}
 </section>;
}
