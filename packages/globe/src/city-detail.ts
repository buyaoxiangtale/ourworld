import {BufferAttribute,BufferGeometry,DoubleSide,DynamicDrawUsage,Group,LineBasicMaterial,LineSegments,Mesh,MeshBasicMaterial,Sphere,Vector3} from 'three';
import {theme} from './theme';
import {createCityTileDecoder} from './city-tile-decoder';
import {createCityTileCache} from './city-tile-cache';
import type {CityLabel,DetailLayer,TileCoordinates,TileData} from './city-tile';
export type {CityLabel} from './city-tile';

type Pose={lat:number;lng:number;altitude:number};
type Tile=TileCoordinates&{key:string};
const cityDetailRange=.34;
const tileJson='https://tiles.openfreemap.org/backup_planet';
const radians=Math.PI/180;

function labelOpacity(kind:CityLabel['kind'],altitude:number,physicalAltitude:number){
 const limits={country:[.34,.27],capital:[.325,.22],city:[.235,.135],regional:[.165,.09],water:[.095,.052],peak:[.085,.045],district:[.055,.028],route:[.04,.022],park:[.034,.019]} as const;
 const [start,end]=limits[kind];
 const scale=kind==='water'||kind==='peak'||kind==='district'||kind==='route'||kind==='park'?physicalAltitude:altitude;
 return fade(scale,start,end)*(kind==='country'?1-fade(altitude,.15,.075):1);
}

function fade(altitude:number,start:number,end:number){
 const progress=Math.min(1,Math.max(0,(start-altitude)/(start-end)));
 return progress*progress*(3-2*progress);
}

export function createCityDetail(radius:number,detailScale:number,onLabels:(labels:CityLabel[],loaded:boolean)=>void){
 const decodeTile=createCityTileDecoder();
 const storedTiles=createCityTileCache();
 const group=new Group();
 const paint={
  highways:new LineBasicMaterial({color:theme.mapHighway,transparent:true,depthWrite:false}),
  arterials:new LineBasicMaterial({color:theme.mapArterial,transparent:true,depthWrite:false}),
  secondaryRoads:new LineBasicMaterial({color:theme.mapSecondary,transparent:true,depthWrite:false}),
  rivers:new LineBasicMaterial({color:theme.mapRiver,transparent:true,depthWrite:false}),
  boundaries:new LineBasicMaterial({color:theme.mapAdminLine,transparent:true,depthWrite:false}),
  water:new MeshBasicMaterial({color:theme.mapLake,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
  urban:new MeshBasicMaterial({color:theme.mapUrban,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
  parks:new MeshBasicMaterial({color:theme.mapPark,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
 };
 const layers=(Object.keys(paint) as DetailLayer[]).map(key=>{
  const geometry=new BufferGeometry();
  geometry.boundingSphere=new Sphere(new Vector3(),radius);
  const fill=key==='parks'||key==='water'||key==='urban';
  const shape=fill?new Mesh(geometry,paint[key]):new LineSegments(geometry,paint[key]);
  shape.name=key;
  shape.renderOrder=key==='urban'?1:fill?2:3;
  shape.visible=false;
  group.add(shape);
  return {key,shape,buffer:undefined as BufferAttribute|undefined};
 });
 const cache=new Map<string,TileData>();
 const pending=new Map<string,AbortController>();
 const retryAfter=new Map<string,number>();
 let template:Promise<string>|undefined;
 let templateRetryAfter=0;
 let view:{key:string;tiles:Tile[];keys:Set<string>;pose:Pose}|undefined;
 let debounce:number|undefined;
 let paintFrame:number|undefined;
 let paintTimer:number|undefined;
 let nextPaint=0;
 let interacting=false;
 let displayed='';
 let displayedZoom:number|undefined;
 let displayedLabels:CityLabel[]=[];
 let drawn=false;
 const tileTemplate=()=>{
  if(Date.now()<templateRetryAfter)return Promise.reject(new Error('Map source unavailable'));
  template??=fetch(tileJson,{signal:AbortSignal.timeout?.(5000)}).then(async response=>{
   if(!response.ok)throw new Error('Map source unavailable');
   const source=await response.json() as {tiles:string[]};
   if(!source.tiles[0]?.startsWith('https://tiles.openfreemap.org/'))throw new Error('Map source unavailable');
   return source.tiles[0];
  }).catch(error=>{template=undefined;templateRetryAfter=Date.now()+5000;throw error;});
  return template;
 };
 const fetchTile=async(tile:Tile,signal:AbortSignal)=>{
  const cached=await storedTiles.read(tile.key);
  if(signal.aborted)throw new DOMException('Tile request aborted','AbortError');
  if(cached){
   try{return await decodeTile(cached,tile,radius);}catch{ /* Refresh an unreadable tile. */ }
  }
  const url=(await tileTemplate()).replace('{z}',String(tile.z)).replace('{x}',String(tile.x)).replace('{y}',String(tile.y));
  const timeout=AbortSignal.timeout?.(5000);
  const requestSignal=timeout&&AbortSignal.any?AbortSignal.any([signal,timeout]):signal;
  const response=await fetch(url,{signal:requestSignal});
  if(!response.ok)throw new Error('Map tile unavailable');
  const bytes=await response.arrayBuffer();
  if(signal.aborted)throw new DOMException('Tile request aborted','AbortError');
  const data=await decodeTile(bytes,tile,radius);
  void storedTiles.write(tile.key,bytes);
  return data;
 };
 const draw=(tiles:TileData[],pose:Pose)=>{
  for(const layer of layers){
   const {key,shape}=layer;
   const length=tiles.reduce((total,tile)=>total+tile.geometry[key].length,0);
   shape.visible=length>0;
   shape.geometry.setDrawRange(0,length/3);
   if(!length)continue;
   if(!layer.buffer||layer.buffer.array.length<length){
    const geometry=new BufferGeometry();
    geometry.boundingSphere=shape.geometry.boundingSphere;
    geometry.setDrawRange(0,length/3);
    const capacity=3*2**Math.ceil(Math.log2(length/3));
    layer.buffer=new BufferAttribute(new Float32Array(capacity),3).setUsage(DynamicDrawUsage);
    geometry.setAttribute('position',layer.buffer);
    shape.geometry.dispose();
    shape.geometry=geometry;
   }
   const positions=layer.buffer.array;
   let offset=0;
   for(const tile of tiles){
    positions.set(tile.geometry[key],offset);
    offset+=tile.geometry[key].length;
   }
   layer.buffer.clearUpdateRanges();
   layer.buffer.addUpdateRange(0,length);
   layer.buffer.needsUpdate=true;
  }
  const distance=(label:CityLabel)=>Math.hypot(label.lat-pose.lat,((label.lng-pose.lng+540)%360)-180);
  const labels=tiles.flatMap(tile=>tile.labels).sort((a,b)=>a.rank-b.rank||distance(a)-distance(b));
  const unique=new Map<string,CityLabel>();
  for(const label of labels){
    const key=`${label.kind}:${label.zh}`;
    if(!unique.has(key))unique.set(key,label);
  }
  displayedLabels=[...unique.values()];
  drawn=true;
  onLabels(displayedLabels,true);
 };
 const schedulePaint=()=>{
  if(paintFrame!==undefined||paintTimer!==undefined)return;
  // Keep existing GPU buffers and labels in place during continuous motion.
  if(interacting&&drawn)return;
  if(nextPaint>performance.now()){
   paintTimer=window.setTimeout(()=>{paintTimer=undefined;schedulePaint();},nextPaint-performance.now());
   return;
  }
  paintFrame=requestAnimationFrame(()=>{
   paintFrame=undefined;
   if(!view||interacting&&drawn)return;
   const ready=view.tiles.filter(tile=>cache.has(tile.key));
   if(!ready.length)return;
   const center=view.tiles[0];
   // Keep the coarser view while the central tile at a new level is loading.
   if(displayedZoom!==undefined&&center.z!==displayedZoom){
    if(!cache.has(center.key)&&!retryAfter.has(center.key))return;
    if(ready.length<Math.min(3,view.tiles.length)&&view.tiles.some(tile=>!cache.has(tile.key)&&!retryAfter.has(tile.key)))return;
   }
   const signature=ready.map(tile=>tile.key).join(',');
   if(signature===displayed){
    if(!drawn){drawn=true;onLabels(displayedLabels,true);}
    return;
   }
   displayed=signature;
   displayedZoom=center.z;
   nextPaint=performance.now()+120;
   draw(ready.map(tile=>cache.get(tile.key)!),view.pose);
  });
 };
 const dispatch=()=>{
  if(!view||debounce!==undefined)return;
  const now=Date.now();
  const prefetching=interacting&&drawn;
  for(const tile of prefetching?view.tiles.slice(0,1):view.tiles){
   if(pending.size>=(prefetching?1:3))break;
   if(cache.has(tile.key)||pending.has(tile.key)||(retryAfter.get(tile.key)??0)>now)continue;
   const controller=new AbortController();
   pending.set(tile.key,controller);
   void fetchTile(tile,controller.signal).then(data=>{
    if(controller.signal.aborted)return;
    cache.set(tile.key,data);
    retryAfter.delete(tile.key);
    if(cache.size>36){
     const oldest=[...cache.keys()].find(key=>!view?.keys.has(key));
     if(oldest)cache.delete(oldest);
    }
    if(view?.keys.has(tile.key))schedulePaint();
   }).catch(()=>{
    if(!controller.signal.aborted){retryAfter.set(tile.key,Date.now()+5000);schedulePaint();}
   }).finally(()=>{
    if(pending.get(tile.key)===controller)pending.delete(tile.key);
    dispatch();
   });
  }
 };
 const update=(pose:Pose,active:boolean,gestureActive:boolean)=>{
  const settled=interacting&&!gestureActive;
  interacting=gestureActive;
  const altitude=pose.altitude/detailScale;
  group.visible=altitude<cityDetailRange;
  paint.highways.opacity=.66*fade(altitude,.19,.085);
  paint.arterials.opacity=.50*fade(pose.altitude,.086,.043);
  paint.secondaryRoads.opacity=.35*fade(pose.altitude,.047,.025);
  paint.rivers.opacity=.56*fade(altitude,.32,.14);
  paint.boundaries.opacity=.72*fade(altitude,.215,.11);
  paint.water.opacity=.97*fade(altitude,.33,.18);
  paint.urban.opacity=.75*fade(pose.altitude,.097,.049);
  paint.parks.opacity=.31*fade(altitude,.063,.032);
  for(const layer of Object.values(paint))layer.visible=layer.opacity>0;
  if(!active||!group.visible){
   if(view){
    view=undefined;
    window.clearTimeout(debounce);
    debounce=undefined;
    for(const request of pending.values())request.abort();
    pending.clear();
   }
   if(drawn&&!group.visible){drawn=false;onLabels([],false);}
   return;
  }
  // Fetch enough surrounding tiles to keep roads on the sphere while it is dragged.
  // The finest level follows the actual field of view, independent of the
  // earlier mobile reveal thresholds used by the regional levels.
  const z=pose.altitude<.028?10:altitude<.033?9:altitude<.06?8:altitude<.12?7:altitude<.21?6:5;
  const size=2**z;
  const yCenter=(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,pose.lat))*radians))/Math.PI)/2*size;
  const xCenter=(((pose.lng+180)/360)%1+1)%1*size;
  const row=Math.floor(yCenter);
  const column=Math.floor(xCenter);
  // Allow an extra row above and below when the closer tile scale covers
  // less latitude than the vertical camera footprint.
  const tileLatitudeSpan=360*Math.cos(pose.lat*radians)/size;
  const expandedRows=z===6&&pose.altitude>.24||z>=8&&pose.altitude*29>tileLatitudeSpan;
  const rowRadius=expandedRows?2:1;
  const key=`${z}/${column}/${row}/${rowRadius}`;
  if(key===view?.key){
   if(settled){window.clearTimeout(debounce);debounce=undefined;schedulePaint();}
   if(!interacting)dispatch();
   return;
  }
  const tiles:Tile[]=[];
  const rows=rowRadius===2?[-2,-1,0,1,2]:[-1,0,1];
  const offsets=rows.flatMap(dy=>[-1,0,1].map(dx=>({dx,dy,
   distance:Math.hypot(column+dx+.5-xCenter,row+dy+.5-yCenter)})));
  for(const {dx,dy} of offsets.sort((a,b)=>a.distance-b.distance)){
   const y=row+dy,x=(column+dx+size)%size;
   if(y>=0&&y<size)tiles.push({x,y,z,key:`${z}/${x}/${y}`});
  }
  const keys=new Set(tiles.map(tile=>tile.key));
  for(const key of keys){
   const data=cache.get(key);
   if(data){cache.delete(key);cache.set(key,data);}
  }
  const continuing=!!view;
  view={key,tiles,keys,pose};
  for(const [tileKey,request] of pending){
   if(!keys.has(tileKey)){request.abort();pending.delete(tileKey);}
  }
  for(const tileKey of retryAfter.keys())if(!keys.has(tileKey))retryAfter.delete(tileKey);
  schedulePaint();
  window.clearTimeout(debounce);
  debounce=undefined;
  if(!continuing){dispatch();return;}
  debounce=window.setTimeout(()=>{debounce=undefined;dispatch();},interacting?120:65);
 };
 group.name='city-detail';
 return {group,update,labelOpacity:(kind:CityLabel['kind'],altitude:number)=>labelOpacity(kind,altitude/detailScale,altitude),
  prepare:()=>{void tileTemplate().catch(()=>{});}};
}
