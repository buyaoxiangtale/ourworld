import type {Place} from '@ourworld/contracts';
import type {Feature,MultiPolygon,Polygon} from 'geojson';
import boundaryIndex from './city-boundary-index.json';

type Coordinate=[number,number];
type BoundarySource={source:string;year:string;license:string;licenseUrl:string;sourceUrl:string};
export type CityArea={
 feature:Feature<Polygon|MultiPolygon,BoundarySource|null>;
 bounds:[Coordinate,Coordinate];
 boundaryUrl?:string;
};

export async function loadCityArea(city:Place,destination:Place):Promise<CityArea>{
 const slug=boundaryIndex[city.id as keyof typeof boundaryIndex];
 const boundaryUrl=slug?`/city-boundaries/${slug}.geojson`:undefined;
 if(boundaryUrl){
  try{
   const response=await fetch(boundaryUrl,{signal:AbortSignal.timeout(2500)});
   if(response.ok){
    const feature=await response.json() as CityArea['feature'];
    if(feature.geometry?.type==='Polygon'||feature.geometry?.type==='MultiPolygon')
     return {feature,bounds:areaBounds(feature.geometry,city,destination),boundaryUrl};
   }
  }catch{
   // The city can still be located when the boundary asset is unavailable.
  }
 }
 const geometry=nearbyArea(city);
 return {feature:{type:'Feature',geometry,properties:null},bounds:areaBounds(geometry,city,destination)};
}

function nearbyArea(city:Place):Polygon{
 const rad=Math.PI/180;
 const lat=city.lat*rad;
 const angularDistance=12000/6371008.8;
 const ring=Array.from({length:48},(_,i)=>{
  const bearing=i*2*Math.PI/48;
  const latitude=Math.asin(Math.sin(lat)*Math.cos(angularDistance)+Math.cos(lat)*Math.sin(angularDistance)*Math.cos(bearing));
  const longitude=city.lng+Math.atan2(Math.sin(bearing)*Math.sin(angularDistance)*Math.cos(lat),Math.cos(angularDistance)-Math.sin(lat)*Math.sin(latitude))/rad;
  return [longitude,latitude/rad];
 });
 ring.push(ring[0]);
 return {type:'Polygon',coordinates:[ring]};
}

function areaBounds(geometry:Polygon|MultiPolygon,city:Place,destination:Place):CityArea['bounds']{
 const parts=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
 // Remote islands (e.g. Tokyo's oceanic islands) remain on the map without
 // determining the opening zoom for a landmark on the mainland.
 const nearby=parts.filter(([ring])=>ring.some(([lng,lat])=>Math.abs(lng-city.lng)<.45&&Math.abs(lat-city.lat)<.45));
 const points=(nearby.length?nearby:parts).flatMap(([ring])=>ring);
 let west=Math.min(city.lng,destination.lng),east=Math.max(city.lng,destination.lng);
 let south=Math.min(city.lat,destination.lat),north=Math.max(city.lat,destination.lat);
 for(const [lng,lat] of points){
  west=Math.min(west,lng);east=Math.max(east,lng);
  south=Math.min(south,lat);north=Math.max(north,lat);
 }
 return [[west,south],[east,north]];
}
