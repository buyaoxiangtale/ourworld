import {cityContains,type Place} from '@yotrip/contracts';
import type {Feature,MultiPolygon,Polygon} from 'geojson';
import boundaryIndex from './city-boundary-index.json';

type Coordinate=[number,number];
type BoundarySource={source:string;year:string;license:string;licenseUrl:string;sourceUrl:string};
export type CityArea={
 feature:Feature<Polygon|MultiPolygon,BoundarySource>;
};

// Bounds enclose all rings, including outlying islands. Camera bounds below may omit distant islands.
const boundaries=new Map(Object.entries(boundaryIndex));

// The flight must not wait for the GeoJSON download or refit when it arrives.
export function cityCameraBounds(city:Place):[Coordinate,Coordinate]|undefined{
 const entry=boundaries.get(city.id);
 if(!entry)return;
 const [west,south,east,north]='camera' in entry?entry.camera:[entry.west,entry.south,entry.east,entry.north];
 return [[west,south],[east,north]];
}
const areaRequests=new Map<string,Promise<CityArea|undefined>>();

export function loadCityArea(city:Place):Promise<CityArea|undefined>{
 const entry=boundaries.get(city.id);
 if(!entry)return Promise.resolve(undefined);
 const cached=areaRequests.get(city.id);
 if(cached)return cached;
 const request=fetchCityArea(entry.slug).then(area=>{
  if(!area)areaRequests.delete(city.id);
  return area;
 });
 areaRequests.set(city.id,request);
 return request;
}

async function fetchCityArea(slug:string):Promise<CityArea|undefined>{
 try{
  const response=await fetch(`/city-boundaries/${slug}.geojson`,{signal:AbortSignal.timeout(2500)});
  if(response.ok){
   const feature=await response.json() as CityArea['feature'];
   if(feature.geometry?.type==='Polygon'||feature.geometry?.type==='MultiPolygon')
    return {feature};
  }
 }catch{
  // The city can still be located when the boundary asset is unavailable.
 }
}

export async function findCityAt(places:Place[],lng:number,lat:number){
 const candidates=places.filter(place=>{
  if(place.kind!=='city')return false;
  const entry=boundaries.get(place.id);
  if(!entry)return false;
  const {west,south,east,north}=entry;
  return lng>=west&&lng<=east&&lat>=south&&lat<=north;
 }).sort((a,b)=>Math.hypot(a.lng-lng,a.lat-lat)-Math.hypot(b.lng-lng,b.lat-lat));
 const areas=await Promise.all(candidates.map(loadCityArea));
 for(const [index,area] of areas.entries()){
  if(!area)continue;
  if(cityContains(area.feature.geometry,lng,lat))
   return {place:candidates[index],area};
 }
}
