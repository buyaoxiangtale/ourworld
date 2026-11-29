import type {Place} from '@ourworld/contracts';
import type {Feature,MultiPolygon,Polygon} from 'geojson';
import boundaryIndex from './city-boundary-index.json';

type Coordinate=[number,number];
type BoundarySource={source:string;year:string;license:string;licenseUrl:string;sourceUrl:string};
export type CityArea={
 feature:Feature<Polygon|MultiPolygon,BoundarySource>;
 bounds:[Coordinate,Coordinate];
};

export async function loadCityArea(city:Place):Promise<CityArea|undefined>{
 const slug=boundaryIndex[city.id as keyof typeof boundaryIndex];
 const boundaryUrl=slug?`/city-boundaries/${slug}.geojson`:undefined;
 if(boundaryUrl){
  try{
   const response=await fetch(boundaryUrl,{signal:AbortSignal.timeout(2500)});
   if(response.ok){
    const feature=await response.json() as CityArea['feature'];
    if(feature.geometry?.type==='Polygon'||feature.geometry?.type==='MultiPolygon')
     return {feature,bounds:areaBounds(feature.geometry,city)};
   }
  }catch{
   // The city can still be located when the boundary asset is unavailable.
  }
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
