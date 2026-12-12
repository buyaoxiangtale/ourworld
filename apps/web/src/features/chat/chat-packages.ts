import {placeText} from '@yotrip/contracts';
import type {TranslationLocale,Message,ServicePackage} from '@yotrip/contracts';
import {api} from '../../api';
import {loadPlaceCatalogue} from '../explore/place-catalogue';
import {useLoad} from '../../hooks';

export function usePublishedPackages(userId?:string,latestShareId?:string){
 return useLoad(async()=>{
  if(!userId)return [];
  const response=await api<{items:ServicePackage[]}>(`/packages?userId=${encodeURIComponent(userId)}`);
  return response.items.filter(item=>item.userId===userId&&item.status==='published');
 },[userId,latestShareId]);
}

export function usePackageCityNames(hasCities:boolean,locale:TranslationLocale){
 const catalogue=useLoad(()=>hasCities?loadPlaceCatalogue('city'):Promise.resolve([]),[hasCities]);
 return new Map(catalogue.data?.map(city=>[city.id,placeText(city.name,locale)]));
}

export function sharedPackageId(message:Message){
 const id=message.data?.packageId;
 return message.type==='package'&&typeof id==='string'&&id?id:undefined;
}

export function useChatPackageDetails(messages:Message[],locale:TranslationLocale,userId?:string,peerId?:string){
 const latestShares=new Map<string,string>();
 for(const message of messages){
  if(sharedPackageId(message))latestShares.set(message.senderId,message.clientMessageId);
 }
 const sent=userId?latestShares.get(userId):undefined;
 const received=peerId?latestShares.get(peerId):undefined;
 const sentPackages=usePublishedPackages(sent?userId:undefined,sent);
 const receivedPackages=usePublishedPackages(received?peerId:undefined,received);
 const packages=[...(sentPackages.data??[]),...(receivedPackages.data??[])];
 const byId=new Map(packages.map(item=>[item.id,item]));
 const cityNames=usePackageCityNames(packages.some(item=>item.cityIds.length>0),locale);
 const isLoading=(senderId:string)=>senderId===userId?sentPackages.loading:senderId===peerId&&receivedPackages.loading;
 return {byId,cityNames,isLoading};
}
