import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {BufferGeometry,DoubleSide,Float32BufferAttribute,Group,LineBasicMaterial,LineSegments,Mesh,MeshBasicMaterial,ShapeUtils,Vector2} from 'three';
import type {Position} from 'geojson';
import {theme} from './theme';

type Pose={lat:number;lng:number;altitude:number};
type Tile={x:number;y:number;z:number;key:string};
export type CityLabel={lat:number;lng:number;zh:string;en:string;rank:number;kind:'city'|'district'|'park'};
const cityDetailRange=.28;
type DetailLayer='highways'|'arterials'|'secondaryRoads'|'rivers'|'parks';
type TileData={geometry:Record<DetailLayer,number[]>;labels:CityLabel[]};
const tileJson='https://tiles.openfreemap.org/backup_planet';
const radians=Math.PI/180;

export function labelOpacity(kind:CityLabel['kind'],altitude:number){
 const limits={city:[cityDetailRange,.15],district:[.085,.043],park:[.044,.023]} as const;
 const [start,end]=limits[kind];
 return fade(altitude,start,end);
}

function fade(altitude:number,start:number,end:number){
 const progress=Math.min(1,Math.max(0,(start-altitude)/(start-end)));
 return progress*progress*(3-2*progress);
}

export function createCityDetail(radius:number,onLabels:(labels:CityLabel[],loaded:boolean)=>void){
 const group=new Group();
 const paint={
  highways:new LineBasicMaterial({color:theme.mapHighway,transparent:true,depthWrite:false}),
  arterials:new LineBasicMaterial({color:theme.mapArterial,transparent:true,depthWrite:false}),
  secondaryRoads:new LineBasicMaterial({color:theme.mapSecondary,transparent:true,depthWrite:false}),
  rivers:new LineBasicMaterial({color:theme.mapRiver,transparent:true,depthWrite:false}),
  parks:new MeshBasicMaterial({color:theme.mapPark,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
 };
 const cache=new Map<string,TileData>();
 let template:Promise<string>|undefined;
 let requested='';
 let debounce:number|undefined;
 let request:AbortController|undefined;
 let drawn=false;
 const vertex=([lng,lat]:Position)=>[
  radius*Math.cos(lat*radians)*Math.sin(lng*radians),
  radius*Math.sin(lat*radians),
  radius*Math.cos(lat*radians)*Math.cos(lng*radians),
 ];
 const toSegments=(line:Position[],positions:number[])=>{
  for(let i=1;i<line.length;i++)positions.push(...vertex(line[i-1]),...vertex(line[i]));
 };
 const parkTriangles=(rings:Position[][],positions:number[])=>{
  const points=rings.map(ring=>ring.slice(0,-1).map(([lng,lat])=>new Vector2(lng,lat)));
  const [outer,...holes]=points;
  if(!outer||outer.length<3)return;
  const triangles=ShapeUtils.triangulateShape(outer,holes);
  const vertices=[outer,...holes].flat().map(({x,y})=>vertex([x,y]));
  for(const triangle of triangles)for(const index of triangle)positions.push(...vertices[index]);
 };
 const fetchTile=async(tile:Tile,signal:AbortSignal)=>{
  const cached=cache.get(tile.key);
  if(cached)return cached;
  template??=fetch(tileJson,{signal:AbortSignal.timeout?.(5000)}).then(async response=>{
   if(!response.ok)throw new Error('Map source unavailable');
   const source=await response.json() as {tiles:string[]};
   if(!source.tiles[0]?.startsWith('https://tiles.openfreemap.org/'))throw new Error('Map source unavailable');
   return source.tiles[0];
  }).catch(error=>{template=undefined;throw error;});
  const url=(await template).replace('{z}',String(tile.z)).replace('{x}',String(tile.x)).replace('{y}',String(tile.y));
  const timeout=AbortSignal.timeout?.(5000);
  const requestSignal=timeout&&AbortSignal.any?AbortSignal.any([signal,timeout]):signal;
  const response=await fetch(url,{signal:requestSignal});
  if(!response.ok)throw new Error('Map tile unavailable');
  const {layers}=new VectorTile(new PbfReader(await response.arrayBuffer()));
  const data:TileData={geometry:{highways:[],arterials:[],secondaryRoads:[],rivers:[],parks:[]},labels:[]};
  const addLabel=(properties:Record<string,unknown>,[lng,lat]:Position,kind:CityLabel['kind'])=>{
   const en=String(properties.name_en??properties['name:en']??properties['name:latin']??properties.name??'');
   const localized=properties.name_zh??properties['name:zh'];
   const zh=localized?String(localized).split('/')[0].trim():String(properties.name??en);
   if(en)data.labels.push({lng,lat,zh,en,kind,rank:Number(properties.rank)||20});
  };
  for(const [layer,select] of [
   [layers.transportation,(kind:string):DetailLayer|undefined=>{
    if(kind==='motorway'||kind==='trunk')return 'highways';
    if(tile.z>=7&&kind==='primary')return 'arterials';
    if(tile.z>=8&&kind==='secondary')return 'secondaryRoads';
   }],
   [layers.waterway,(kind:string):DetailLayer|undefined=>kind==='river'?'rivers':undefined],
  ] as const){
   for(let i=0;layer&&i<layer.length;i++){
    const feature=layer.feature(i);
    const layerName=select(String(feature.properties.class));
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
   if(geometry.type==='Polygon')parkTriangles(geometry.coordinates,data.geometry.parks);
   if(geometry.type==='MultiPolygon')for(const rings of geometry.coordinates)parkTriangles(rings,data.geometry.parks);
  }
  const places=layers.place;
  for(let i=0;places&&i<places.length;i++){
   const feature=places.feature(i);
   const type=String(feature.properties.class);
   const majorCity=type==='city'&&Number(feature.properties.rank??0)<=8;
   const kind=majorCity?'city':
    tile.z>=7&&['city','town','suburb','neighbourhood','quarter','borough'].includes(type)?'district':undefined;
   if(!kind)continue;
   const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
   if(geometry.type!=='Point')continue;
   addLabel(feature.properties,geometry.coordinates,kind);
  }
  cache.set(tile.key,data);
  if(cache.size>36)cache.delete(cache.keys().next().value!);
  return data;
 };
 const draw=(tiles:TileData[],pose:Pose)=>{
  for(const shape of group.children as (LineSegments|Mesh)[])shape.geometry.dispose();
  group.clear();
  for(const key of Object.keys(paint) as DetailLayer[]){
   const geometry=new BufferGeometry().setAttribute('position',new Float32BufferAttribute(tiles.flatMap(tile=>tile.geometry[key]),3));
   const shape=key==='parks'?new Mesh(geometry,paint.parks):new LineSegments(geometry,paint[key]);
   shape.name=key;
   shape.renderOrder=key==='parks'?2:3;
   group.add(shape);
  }
  const distance=(label:CityLabel)=>Math.hypot(label.lat-pose.lat,((label.lng-pose.lng+540)%360)-180);
  const labels=tiles.flatMap(tile=>tile.labels).sort((a,b)=>a.rank-b.rank||distance(a)-distance(b));
  const unique=new Map<string,CityLabel>();
  for(const kind of ['city','district','park'] as const){
   for(const label of labels.filter(label=>label.kind===kind)){
    const key=`${kind}:${label.zh}`;
    if(!unique.has(key))unique.set(key,label);
   }
  }
  drawn=true;
  onLabels([...unique.values()],tiles.length>0);
 };
 const update=(pose:Pose,active:boolean)=>{
  group.visible=pose.altitude<cityDetailRange;
  paint.highways.opacity=.74*fade(pose.altitude,.18,.091);
  paint.arterials.opacity=.5*fade(pose.altitude,.103,.052);
  paint.secondaryRoads.opacity=.32*fade(pose.altitude,.053,.022);
  paint.rivers.opacity=.55*fade(pose.altitude,.21,.105);
  paint.parks.opacity=.31*fade(pose.altitude,.063,.032);
  if(!active||!group.visible){
   window.clearTimeout(debounce);request?.abort();requested='';
   if(drawn&&!group.visible){drawn=false;onLabels([],false);}
   return;
  }
  // Fetch enough surrounding tiles to keep roads on the sphere while it is dragged.
  const z=pose.altitude<.033?9:pose.altitude<.06?8:pose.altitude<.12?7:6;
  const size=2**z;
  const row=Math.floor((1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,pose.lat))*radians))/Math.PI)/2*size);
  const column=Math.floor((pose.lng+180)/360*size);
  const tiles:Tile[]=[];
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   const y=row+dy,x=((column+dx)%size+size)%size;
   if(y>=0&&y<size)tiles.push({x,y,z,key:`${z}/${x}/${y}`});
  }
  const key=tiles.map(tile=>tile.key).join(',');
  if(key===requested)return;
  requested=key;
  window.clearTimeout(debounce);
  request?.abort();
  debounce=window.setTimeout(()=>{
   const controller=new AbortController();
   request=controller;
   const results:TileData[]=[];
   const load=async()=>{
    while(tiles.length&&!controller.signal.aborted){
     const tile=tiles.shift()!;
     try{results.push(await fetchTile(tile,controller.signal));}catch{ /* Keep other tiles visible. */ }
    }
   };
   void Promise.all([load(),load(),load()]).then(()=>{
    if(controller.signal.aborted||requested!==key)return;
    if(results.length)draw(results,pose);
    else{draw([],pose);requested='';}
   });
  },140);
 };
 group.name='city-detail';
 return {group,update,labelOpacity};
}
