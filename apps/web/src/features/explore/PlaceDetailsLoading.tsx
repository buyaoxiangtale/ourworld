import {useApp} from '../../context';
import {Loading} from '../../ui';

export function PlaceDetailsLoading({kind}:{kind:'country'|'city'}){
 const {t}=useApp();
 return <Loading className="place-details-loading" label={kind==='country'?t('正在加载国家详情…','Loading country details…'):t('正在加载城市详情…','Loading city details…')} showLabel small/>;
}
