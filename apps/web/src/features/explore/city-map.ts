import type {Place} from '@ourworld/contracts';
import type {Feature,MultiPolygon,Polygon} from 'geojson';
import boundaryIndex from './city-boundary-index.json';

type Coordinate=[number,number];
type BoundarySource={source:string;year:string;license:string;licenseUrl:string;sourceUrl:string};
export type CityArea={
 feature:Feature<Polygon|MultiPolygon,BoundarySource>;
 bounds:[Coordinate,Coordinate];
};

// Bounds enclose all rings, including outlying islands. Camera bounds below may omit distant islands.
const boundaries=new Map(Object.entries(boundaryIndex));
const areaRequests=new Map<string,Promise<CityArea|undefined>>();

export function loadCityArea(city:Place):Promise<CityArea|undefined>{
 const entry=boundaries.get(city.id);
 if(!entry)return Promise.resolve(undefined);
 const cached=areaRequests.get(city.id);
 if(cached)return cached;
 const request=fetchCityArea(city,entry.slug).then(area=>{
  if(!area)areaRequests.delete(city.id);
  return area;
 });
 areaRequests.set(city.id,request);
 return request;
}

async function fetchCityArea(city:Place,slug:string):Promise<CityArea|undefined>{
 try{
  const response=await fetch(`/city-boundaries/${slug}.geojson`,{signal:AbortSignal.timeout(2500)});
  if(response.ok){
   const feature=await response.json() as CityArea['feature'];
   if(feature.geometry?.type==='Polygon'||feature.geometry?.type==='MultiPolygon')
    return {feature,bounds:areaBounds(feature.geometry,city)};
  }
 }catch{
  // The city can still be located when the boundary asset is unavailable.
 }
}

function ringContains(ring:number[][],lng:number,lat:number){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [x1,y1]=ring[j], [x2,y2]=ring[i];
  if((y1>lat)!==(y2>lat)&&lng<x1+(x2-x1)*(lat-y1)/(y2-y1))inside=!inside;
 }
 return inside;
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
  const {geometry}=area.feature;
  const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
  if(polygons.some(([outer,...holes])=>ringContains(outer,lng,lat)&&!holes.some(hole=>ringContains(hole,lng,lat))))
   return {place:candidates[index],area};
 }
}

function areaBounds(geometry:Polygon|MultiPolygon,city:Place):CityArea['bounds']{
 const parts=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
 // Remote islands (e.g. Tokyo's oceanic islands) remain on the map without
 // determining the opening zoom for the city centre.
 const nearby=parts.filter(([ring])=>ring.some(([lng,lat])=>Math.abs(lng-city.lng)<.45&&Math.abs(lat-city.lat)<.45));
 const points=(nearby.length?nearby:parts).flatMap(([ring])=>ring);
 let west=city.lng,east=city.lng;
 let south=city.lat,north=city.lat;
 for(const [lng,lat] of points){
  west=Math.min(west,lng);east=Math.max(east,lng);
  south=Math.min(south,lat);north=Math.max(north,lat);
 }
 return [[west,south],[east,north]];
}
