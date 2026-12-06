import {ChevronDown,MapPin} from 'lucide-react';
import type {Locale,Place,ServicePackage} from '@yotrip/contracts';
import {useApp} from '../../context';
import {unitLabels,type Translate} from '../../i18n';
import {Cover} from '../../ui';

export function servicePackagePrice(item:ServicePackage,locale:Locale){
 const unit=unitLabels[item.unit as keyof typeof unitLabels]?.[locale==='zh'?0:1]??item.unit;
 return `${item.currency} ${item.price} / ${unit}`;
}

export function servicePackageCities(cityIds:string[],names:ReadonlyMap<string,string>,t:Translate){
 const cities=cityIds.map(id=>names.get(id)).filter(Boolean);
 const count=cityIds.length;
 return cities.length===count?cities.join(' · '):t(`${count} 座城市`,count===1?'1 city':`${count} cities`);
}

export function ProfileServicePackages({packages,places,userId,headingId}:{
 packages:ServicePackage[];
 places:Place[];
 userId:string;
 headingId:string;
}){
 const {t,locale}=useApp();
 const published=packages.filter(item=>item.userId===userId&&item.status==='published');
 if(!published.length)return null;
 const cityNames=new Map(places.filter(place=>place.kind==='city').map(place=>[place.id,place.name[locale]]));
 return <section className="owner-section public-service-packages" aria-labelledby={headingId}>
  <div className="owner-section-heading"><h2 id={headingId}>{t('服务套餐','Experiences')}</h2></div>
  <ul className="public-service-package-list">
   {published.map(item=>{
    const cityText=servicePackageCities(item.cityIds,cityNames,t);
    return <li key={item.id}>
     <details className="public-service-package" name={headingId}>
      <summary tabIndex={0}>
       {item.image&&<Cover src={item.image} alt=""/>}
       <span className="public-service-package-copy">
        <strong className="public-service-package-title">{item.title}</strong>
        <span className="public-service-package-price">{servicePackagePrice(item,locale)}</span>
        {cityText&&<span className="public-service-package-cities"><MapPin size={13} aria-hidden="true"/>{cityText}</span>}
       </span>
       <ChevronDown className="public-service-package-chevron" size={17} aria-hidden="true"/>
      </summary>
      <p className="public-service-package-description">{item.description}</p>
     </details>
    </li>;
   })}
  </ul>
 </section>;
}
