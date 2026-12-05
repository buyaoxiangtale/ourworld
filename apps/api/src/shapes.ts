import {publicMediaUrl} from './config.js';
import type {Place} from '@yotrip/contracts';
import { demoDisplayCopy } from './demo-copy.js';
import type { Row } from './db.js';
import {portraitFile,upgradeSeedPhoto,photographicDescription,countryDetailPhoto,catalogueCityImage} from './photography.js';
export function canOfferServices(row:Row):boolean {
 return row.provider_status==='approved'&&['guide','agency','demo'].includes(row.account_type);
}
export function user(row:Row,privateFields=false,ownProfile=false):any {
 const showService=canOfferServices(row);
 return {
  id:row.id,...(privateFields?{email:row.email}:{}),...demoDisplayCopy(row as {id:string;name:string;bio:string}),
  ...(row.bio_background?{bioBackground:{...row.bio_background,image:publicMediaUrl(row.bio_background.fileId)}}:{}),
  avatar:portraitFile(row.id)?upgradeSeedPhoto(row.avatar,{kind:'avatar',id:row.id}):row.avatar,
  signature:row.signature??'',verified:row.verified,providerStatus:row.provider_status,role:row.role,accountType:row.account_type||'individual',
  ...(row.gender?{gender:row.gender}:{}),
  ...(row.age!=null||privateFields||ownProfile?{age:row.age??null}:{}),
  guideVerified:row.account_type==='guide'&&row.provider_status==='approved',
  ...(row.school?{school:row.school}:{}),...(row.education_level?{educationLevel:row.education_level}:{}),
  tags:row.tags||[],socialLinks:row.social_links||[],cityIds:row.city_ids||[],
  ...(row.languages?.length?{languages:row.languages}:{}),
  ...(row.rating!=null&&(showService||privateFields||ownProfile||row.account_type!=='agency')?{rating:row.rating}:{}),
  ...(showService?{
   quote:row.quote||'',...(row.price_range?{priceRange:row.price_range}:{}),
   ...(row.experience_years!=null?{experienceYears:row.experience_years}:{}),
  }:{}),
 };
}
export function place(row:Row):any {
 const target=row.kind==='country'?{kind:'country' as const,id:row.id.replace(/^country-/,'')}:row.kind==='city'?{kind:'city' as const,id:row.id.replace(/^city-/,'')}:undefined;
 const upgraded=upgradeSeedPhoto(row.image||'',target);
 const image=row.kind==='city'?catalogueCityImage(row.id,upgraded):upgraded;
 return {id:row.id,kind:row.kind,parentId:row.parent_id||undefined,country:row.country,name:row.name,lat:row.lat,lng:row.lng,description:image!==row.image?photographicDescription(row.description):row.description,image,aliases:row.aliases};
}
export function placeDetails(row:Row):Place {
 const details:Place=place(row);
 const cover=details.kind==='country'?countryDetailPhoto(details.id,details.image):undefined;
 return cover?{...details,...cover}:details;
}
export function servicePackage(row:Row):any { return {id:row.id,userId:row.user_id,title:row.title,description:row.description,cityIds:row.city_ids,price:row.price,currency:row.currency,unit:row.unit,image:/^package-(demo-|load-)/.test(row.id)?upgradeSeedPhoto(row.image||''):row.image,status:row.status}; }
export function trip(row:Row):any { return {id:row.id,proposalVersion:row.proposal_version,conversationId:row.conversation_id,creatorId:row.creator_id,peerId:row.peer_id,cityId:row.city_id,title:row.title,endAt:row.end_at.toISOString(),status:row.status,frozen:row.frozen,confirmations:row.confirmations,openedBy:row.opened_by||undefined}; }
export function job(row:Row):any { return {id:row.id,status:row.status,baseRevision:row.base_revision,...(row.layout?{layout:row.layout}:{}),...(row.error?{error:row.error}:{})}; }
export function cursor(value:unknown):string|undefined { return typeof value==='string'&&value.length<=300?value:undefined; }
