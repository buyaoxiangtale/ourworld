import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {ShapeUtils,Vector2} from 'three';
import type {Position} from 'geojson';

export type TileCoordinates={x:number;y:number;z:number};
export type CityLabel={lat:number;lng:number;zh:string;en:string;rank:number;kind:'country'|'capital'|'city'|'regional'|'district'|'park'};
const detailLayers=['highways','arterials','secondaryRoads','rivers','boundaries','lakes','parks'] as const;
export type DetailLayer=typeof detailLayers[number];
export type TileData={geometry:Record<DetailLayer,Float32Array>;labels:CityLabel[]};
export type DecodeRequest={id:number;bytes:ArrayBuffer;tile:TileCoordinates;radius:number};
export type DecodeResult={id:number;data?:TileData};

const radians=Math.PI/180;

export function decodeCityTile(bytes:ArrayBuffer,tile:TileCoordinates,radius:number):TileData{
 const minStep=360/(2**tile.z*768);
 const vertex=([lng,lat]:Position)=>[
  radius*Math.cos(lat*radians)*Math.sin(lng*radians),
  radius*Math.sin(lat*radians),
  radius*Math.cos(lat*radians)*Math.cos(lng*radians),
 ];
 const toSegments=(line:Position[],positions:number[])=>{
  if(line.length<2)return;
  let previous=line[0], last=vertex(previous);
  const latitudeScale=Math.cos(previous[1]*radians);
  const minDistanceSquared=(minStep*latitudeScale)**2;
  for(let i=1;i<line.length;i++){
   const point=line[i];
   // Keep subpixel vertices out of the GPU buffer, while preserving endpoints.
   const dx=(point[0]-previous[0])*latitudeScale,dy=point[1]-previous[1];
   if(i<line.length-1&&dx*dx+dy*dy<minDistanceSquared)continue;
   const next=vertex(point);
   positions.push(...last,...next);
   previous=point;last=next;
  }
 };
 const polygonTriangles=(rings:Position[][],positions:number[])=>{
  const points=rings.map(ring=>ring.slice(0,-1).map(([lng,lat])=>new Vector2(lng,lat)));
  const [outer,...holes]=points;
  if(!outer||outer.length<3)return;
  const triangles=ShapeUtils.triangulateShape(outer,holes);
  const vertices=[outer,...holes].flat().map(({x,y})=>vertex([x,y]));
  for(const triangle of triangles)for(const index of triangle)positions.push(...vertices[index]);
 };
  const {layers}=new VectorTile(new PbfReader(bytes));
 const data:{geometry:Record<DetailLayer,number[]>;labels:CityLabel[]}={geometry:{highways:[],arterials:[],secondaryRoads:[],rivers:[],boundaries:[],lakes:[],parks:[]},labels:[]};
  const addLabel=(properties:Record<string,unknown>,[lng,lat]:Position,kind:CityLabel['kind'])=>{
   const en=String(properties.name_en??properties['name:en']??properties['name:latin']??properties.name??'');
   const localized=properties.name_zh??properties['name:zh'];
   const zh=localized?String(localized).split('/')[0].trim():String(properties.name??en);
   if(en)data.labels.push({lng,lat,zh,en,kind,rank:Number(properties.rank??5)});
  };
  for(const [layer,select] of [
   [layers.transportation,(kind:string):DetailLayer|undefined=>{
    if(kind==='motorway'||tile.z>=7&&kind==='trunk')return 'highways';
    if(tile.z>=7&&kind==='primary')return 'arterials';
    if(tile.z>=8&&kind==='secondary')return 'secondaryRoads';
   }],
   [layers.waterway,(kind:string):DetailLayer|undefined=>kind==='river'?'rivers':undefined],
   [layers.boundary,(_:string,properties:Record<string,unknown>):DetailLayer|undefined=>{
    const level=Number(properties.admin_level);
    if((level===4||level===6&&tile.z>=8)&&!Number(properties.maritime)&&!Number(properties.disputed))return 'boundaries';
   }],
  ] as const){
   for(let i=0;layer&&i<layer.length;i++){
    const feature=layer.feature(i);
    const layerName=select(String(feature.properties.class),feature.properties);
    if(feature.type!==2||!layerName)continue;
    const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
    if(geometry.type==='LineString')toSegments(geometry.coordinates,data.geometry[layerName]);
    if(geometry.type==='MultiLineString')for(const line of geometry.coordinates)toSegments(line,data.geometry[layerName]);
   }
  }
  const parks=tile.z>=8?layers.park:undefined;
  for(let i=0;parks&&i<parks.length;i++){
   const feature=parks.feature(i);
   const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
   if(geometry.type==='Point')addLabel(feature.properties,geometry.coordinates,'park');
   if(geometry.type==='Polygon')polygonTriangles(geometry.coordinates,data.geometry.parks);
   if(geometry.type==='MultiPolygon')for(const rings of geometry.coordinates)polygonTriangles(rings,data.geometry.parks);
  }
  const water=layers.water;
  for(let i=0;water&&i<water.length;i++){
   const feature=water.feature(i);
   if(feature.type!==3||feature.properties.class!=='lake')continue;
   const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
   if(geometry.type==='Polygon')polygonTriangles(geometry.coordinates,data.geometry.lakes);
   if(geometry.type==='MultiPolygon')for(const rings of geometry.coordinates)polygonTriangles(rings,data.geometry.lakes);
  }
  const places=layers.place;
  for(let i=0;places&&i<places.length;i++){
   const feature=places.feature(i);
   const type=String(feature.properties.class);
   const rank=Number(feature.properties.rank??5);
   const kind=type==='city'&&Number(feature.properties.capital)===2?'capital':
    type==='city'&&rank<=8?(rank<=5?'city':'regional'):
    tile.z>=7&&['city','town','suburb','neighbourhood','quarter','borough'].includes(type)?'district':undefined;
   if(!kind)continue;
   const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
   if(geometry.type!=='Point')continue;
   addLabel(feature.properties,geometry.coordinates,kind);
  }
  const geometry={} as Record<DetailLayer,Float32Array>;
  for(const key of detailLayers)geometry[key]=Float32Array.from(data.geometry[key]);
  return {geometry,labels:data.labels};
}
