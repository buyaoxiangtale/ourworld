import {BufferAttribute,BufferGeometry,DoubleSide,DynamicDrawUsage,Group,LineBasicMaterial,LineSegments,Mesh,MeshBasicMaterial,Sphere,Vector3} from 'three';
import {theme} from './theme';
import {tileViewport} from './tile-viewport';
import {createCityTileDecoder} from './city-tile-decoder';
import {createCityTileCache} from './city-tile-cache';
import type {CityLabel,DetailLayer,TileCoordinates,TileData} from './city-tile';
export type {CityLabel} from './city-tile';

type Pose={lat:number;lng:number;altitude:number};
type Tile=TileCoordinates&{key:string};
const cityDetailRange=.56;
const tileJson='https://tiles.openfreemap.org/backup_planet';
const maxDecodedBytes=24*1024*1024;
const retryDelays=[1500,4000];
const visibleTileRetryDelay=10_000;

function labelOpacity(kind:CityLabel['kind'],altitude:number,physicalAltitude:number){
 const limits={capital:[.54,.35],city:[.46,.27],regional:[.148,.077],water:[.098,.057],peak:[.077,.044],district:[.061,.029],route:[.041,.021],park:[.031,.019]} as const;
 const [start,end]=limits[kind];
 const scale=kind==='water'||kind==='peak'||kind==='district'||kind==='route'||kind==='park'?physicalAltitude:altitude;
 return fade(scale,start,end);
}

function fade(altitude:number,start:number,end:number){
 return smoothstep((start-altitude)/(start-end));
}

function smoothstep(value:number){
 const progress=Math.min(1,Math.max(0,value));
 return progress*progress*(3-2*progress);
}

export function createCityDetail(radius:number,detailScale:number,onLabels:(labels:CityLabel[],loaded:boolean)=>void){
 const decodeTile=createCityTileDecoder();
 const storedTiles=createCityTileCache(radius);
 const group=new Group();
 const zoomThresholds=[.21*detailScale,.12*detailScale,.06*detailScale,.033*detailScale,.028];
 const paint={
  highways:new LineBasicMaterial({color:theme.mapHighway,transparent:true,depthWrite:false}),
  trunks:new LineBasicMaterial({color:theme.mapHighway,transparent:true,depthWrite:false}),
  arterials:new LineBasicMaterial({color:theme.mapArterial,transparent:true,depthWrite:false}),
  secondaryRoads:new LineBasicMaterial({color:theme.mapSecondary,transparent:true,depthWrite:false}),
  rivers:new LineBasicMaterial({color:theme.mapRiver,transparent:true,depthWrite:false}),
  boundaries:new LineBasicMaterial({color:theme.mapAdminLine,transparent:true,depthWrite:false}),
  localBoundaries:new LineBasicMaterial({color:theme.mapAdminLine,transparent:true,depthWrite:false}),
  coastalWater:new MeshBasicMaterial({color:theme.mapLake,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
  water:new MeshBasicMaterial({color:theme.mapLake,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
  urban:new MeshBasicMaterial({color:theme.mapUrban,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
  parks:new MeshBasicMaterial({color:theme.mapPark,side:DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false}),
 };
 const layers=(Object.keys(paint) as DetailLayer[]).map(key=>{
  const geometry=new BufferGeometry();
  geometry.boundingSphere=new Sphere(new Vector3(),radius);
  const fill=key==='parks'||key==='water'||key==='coastalWater'||key==='urban';
  const shape=fill?new Mesh(geometry,paint[key]):new LineSegments(geometry,paint[key]);
  shape.name=key;
  shape.renderOrder=key==='urban'?1:fill?2:3;
  shape.visible=false;
  group.add(shape);
  return {key,shape,arrived:-Infinity,buffer:undefined as BufferAttribute|undefined,parts:[] as Float32Array[]};
 });
 const cache=new Map<string,{data:TileData;bytes:number}>();
 let cacheBytes=0;
 const pending=new Map<string,AbortController>();
 const retries=new Map<string,{attempts:number;at:number}>();
 let retryTimer:number|undefined;
 let template:Promise<string>|undefined;
 let templateRequest:AbortController|undefined;
 let templateRetryAfter=0;
 let view:{key:string;tiles:Tile[];keys:Set<string>;visible:Set<string>;pose:Pose;blendAfter?:number}|undefined;
 let debounce:number|undefined;
 let paintFrame:number|undefined;
 let paintTimer:number|undefined;
 let nextPaint=0;
 let interacting=false;
 let displayed='';
 let displayedZoom:number|undefined;
 let displayedKeys=new Set<string>();
 let displayedLabels:CityLabel[]=[];
 let drawn=false;
 let revealFrame:number|undefined;
 let currentPose:Pose|undefined;
 let previousLayers:typeof layers[number]['shape'][]=[];
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 const discardPrevious=()=>{
  for(const shape of previousLayers){
   group.remove(shape);
   shape.geometry.dispose();
   shape.material.dispose();
  }
  previousLayers=[];
 };
 const tileTemplate=()=>{
  if(!navigator.onLine||Date.now()<templateRetryAfter)return Promise.reject(new Error('Map source unavailable'));
  if(template)return template;
  const request=templateRequest=new AbortController();
  const timer=window.setTimeout(()=>request.abort(),5000);
  template=fetch(tileJson,{signal:request.signal}).then(async response=>{
   if(!response.ok)throw new Error('Map source unavailable');
   const source=await response.json() as {tiles:string[]};
   if(!source.tiles[0]?.startsWith('https://tiles.openfreemap.org/'))throw new Error('Map source unavailable');
   return source.tiles[0];
  }).catch(error=>{
   if(templateRequest===request){template=undefined;templateRetryAfter=Date.now()+5000;}
   throw error;
  }).finally(()=>{
   window.clearTimeout(timer);
   if(templateRequest===request)templateRequest=undefined;
  });
  return template;
 };
 const fetchTile=async(tile:Tile,signal:AbortSignal,priority:'high'|'low')=>{
  const cached=await storedTiles.read(tile.key);
  if(signal.aborted)throw new DOMException('Tile request aborted','AbortError');
  if(cached){
   if(cached.data)return cached.data;
   try{
    const data=await decodeTile(cached.bytes,tile,radius);
    void storedTiles.write(tile.key,cached.bytes,data,cached.savedAt);
    return data;
   }catch{ /* Refresh an unreadable tile. */ }
  }
  const url=(await tileTemplate()).replace('{z}',String(tile.z)).replace('{x}',String(tile.x)).replace('{y}',String(tile.y));
  if(signal.aborted)throw new DOMException('Tile request aborted','AbortError');
  if(!navigator.onLine)throw new Error('Map tile unavailable');
  const timeout=AbortSignal.timeout?.(5000);
  const requestSignal=timeout&&AbortSignal.any?AbortSignal.any([signal,timeout]):signal;
  const response=await fetch(url,{signal:requestSignal,priority});
  if(!response.ok)throw new Error('Map tile unavailable');
  const bytes=await response.arrayBuffer();
  if(signal.aborted)throw new DOMException('Tile request aborted','AbortError');
  const data=await decodeTile(bytes,tile,radius);
  void storedTiles.write(tile.key,bytes,data);
  return data;
 };
 const draw=(tiles:TileData[],pose:Pose,levelChanged:boolean)=>{
  if(levelChanged){
   discardPrevious();
   previousLayers=layers.flatMap(layer=>{
    const {shape}=layer;
    if(!shape.visible||reducedMotion.matches)return [];
    const previous=shape.clone();
    previous.material=shape.material.clone();
    group.add(previous);
    shape.geometry=new BufferGeometry();
    shape.geometry.boundingSphere=previous.geometry.boundingSphere;
    layer.buffer=undefined;
    return [previous];
   });
  }
  const now=performance.now();
  for(const layer of layers){
   const {key,shape}=layer;
   const parts=tiles.map(tile=>tile.geometry[key]).filter(vertices=>vertices.length>0);
   // Empty tiles and label-only updates should not rewrite unchanged GPU buffers.
   if(!levelChanged&&parts.length===layer.parts.length&&parts.every((part,index)=>part===layer.parts[index]))continue;
   layer.parts=parts;
   const length=parts.reduce((total,vertices)=>total+vertices.length,0);
   if(levelChanged||length&&!shape.visible)layer.arrived=now;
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
   for(const vertices of parts){
    positions.set(vertices,offset);
    offset+=vertices.length;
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
  updatePaint(pose,now);
  onLabels(displayedLabels,true);
 };
 const zoomingOut=()=>view&&displayedZoom!==undefined&&view.tiles[0].z<displayedZoom;
 const needsCoverage=()=>view&&(zoomingOut()||view.tiles[0].z===displayedZoom&&
  [...view.visible].some(key=>!displayedKeys.has(key)));
 const holdPaint=()=>interacting&&drawn&&!needsCoverage();
 const schedulePaint=()=>{
  if(paintFrame!==undefined||paintTimer!==undefined)return;
  // Keep already-covered views stable while letting newly visible tiles fill in.
  if(holdPaint())return;
  if(nextPaint>performance.now()){
   paintTimer=window.setTimeout(()=>{paintTimer=undefined;schedulePaint();},nextPaint-performance.now());
   return;
  }
  paintFrame=requestAnimationFrame(()=>{
   paintFrame=undefined;
   const current=view;
   if(!current||holdPaint())return;
   const ready=current.tiles.filter(tile=>cache.has(tile.key));
   if(!ready.length)return;
   const center=current.tiles[0];
   // Wait for initial attempts at the wider level before replacing the old view.
   // A persistently failing tile can still join after the rest of the view paints.
   if(drawn&&zoomingOut()&&
    [...current.visible].some(key=>!cache.has(key)&&(retries.get(key)?.attempts??0)<=retryDelays.length))return;
   // Keep the coarser view while the central tile at a new level is loading.
   if(displayedZoom!==undefined&&center.z!==displayedZoom){
    if(!cache.has(center.key)&&!retries.has(center.key))return;
    if(ready.length<Math.min(3,current.tiles.length)&&current.tiles.some(tile=>!cache.has(tile.key)&&!retries.has(tile.key))){
     const now=performance.now();
     current.blendAfter??=now+240;
     if(now<current.blendAfter){
      paintTimer=window.setTimeout(()=>{paintTimer=undefined;schedulePaint();},current.blendAfter-now);
      return;
     }
    }
   }
   const signature=ready.map(tile=>tile.key).join(',');
   if(signature===displayed){
    if(!drawn){drawn=true;onLabels(displayedLabels,true);}
    return;
   }
   const levelChanged=displayedZoom!==undefined&&displayedZoom!==center.z;
   displayed=signature;
   displayedZoom=center.z;
   displayedKeys=new Set(ready.map(tile=>tile.key));
   nextPaint=performance.now()+120;
   draw(ready.map(tile=>cache.get(tile.key)!.data),currentPose??current.pose,levelChanged);
  });
 };
 const cacheTile=(key:string,data:TileData)=>{
  const bytes=Object.values(data.geometry).reduce((sum,vertices)=>sum+vertices.byteLength,0);
  cache.set(key,{data,bytes});
  cacheBytes+=bytes;
  for(const [id,entry] of cache){
   if(cache.size<=36&&cacheBytes<=maxDecodedBytes)break;
   if(view?.keys.has(id))continue;
   cache.delete(id);
   cacheBytes-=entry.bytes;
  }
 };
 const dispatch=()=>{
  if(!view||debounce!==undefined)return;
  window.clearTimeout(retryTimer);
  retryTimer=undefined;
  const now=Date.now();
  const prefetching=holdPaint();
  const center=view.tiles[0];
  const centerRetry=retries.get(center.key)?.at;
  // A slow edge request should not occupy the slot needed to retry the center.
  const reserveCenter=centerRetry!==undefined&&Number.isFinite(centerRetry)&&centerRetry>now;
  const concurrency=prefetching?1:reserveCenter?2:3;
  let nextRetry=reserveCenter?centerRetry:Infinity;
  for(const tile of prefetching?view.tiles.slice(0,1):view.tiles){
   if(pending.size>=concurrency)break;
   if(cache.has(tile.key)||pending.has(tile.key))continue;
   const retry=retries.get(tile.key);
   if(retry&&retry.attempts>retryDelays.length&&!view.visible.has(tile.key))continue;
   const retryAt=retry?.at??0;
   if(retryAt>now){nextRetry=Math.min(nextRetry,retryAt);continue;}
   const controller=new AbortController();
   pending.set(tile.key,controller);
   void fetchTile(tile,controller.signal,tile===center?'high':'low').then(data=>{
    if(controller.signal.aborted)return;
    cacheTile(tile.key,data);
    retries.delete(tile.key);
    if(view?.keys.has(tile.key))schedulePaint();
   }).catch(()=>{
    if(controller.signal.aborted)return;
    const attempts=(retries.get(tile.key)?.attempts??0)+1;
    const delay=retryDelays[attempts-1]??visibleTileRetryDelay;
    // An offline cache miss must not block painting other cached tiles or start a retry timer.
    retries.set(tile.key,navigator.onLine?{attempts,at:Date.now()+delay}:{attempts:Infinity,at:Infinity});
    schedulePaint();
   }).finally(()=>{
    if(pending.get(tile.key)===controller)pending.delete(tile.key);
    dispatch();
   });
  }
  if(Number.isFinite(nextRetry))retryTimer=window.setTimeout(dispatch,Math.max(0,nextRetry-Date.now()));
 };
 window.addEventListener('offline',()=>{
  if(templateRequest){
   templateRequest.abort();
   templateRequest=undefined;
   template=undefined;
  }
  for(const request of pending.values())request.abort();
  pending.clear();
  retries.clear();
  dispatch();
 });
 window.addEventListener('online',()=>{
  templateRetryAfter=0;
  retries.clear();
  dispatch();
 });
 // Separate major features from the denser detail at city scale. Tile updates
 // fade in after decoding, independently of the camera's zoom-based fade.
 const updatePaint=(pose:Pose,now:number)=>{
  const altitude=pose.altitude/detailScale;
  const opacity={
   water:.94*fade(altitude,.34,.22),
   rivers:.54*fade(altitude,.30,.145),
   boundaries:.68*fade(altitude,.40,.21),
   highways:.65*fade(altitude,.225,.10),
   trunks:.53*fade(altitude,.135,.065),
   coastalWater:.90*fade(pose.altitude,.095,.052),
   urban:.64*fade(pose.altitude,.087,.04),
   localBoundaries:.55*fade(altitude,.18,.074),
   arterials:.48*fade(pose.altitude,.073,.033),
   parks:.35*fade(pose.altitude,.054,.025),
   secondaryRoads:.35*fade(pose.altitude,.043,.020),
  };
  let transitioning=false;
  for(const layer of layers){
   const duration=layer.key==='water'||layer.key==='boundaries'?240:380;
   const blend=reducedMotion.matches?1:smoothstep((now-layer.arrived)/duration);
   const material=paint[layer.key];
   material.opacity=opacity[layer.key]*blend;
   material.visible=material.opacity>0;
   const previous=previousLayers.find(shape=>shape.name===layer.key);
   if(previous){
    const remaining=1-blend;
    previous.material.opacity=opacity[layer.key]*remaining;
    previous.material.visible=previous.material.opacity>0;
   }
   if((layer.shape.visible||previous)&&blend<1)transitioning=true;
  }
  if(!transitioning)discardPrevious();
  if(transitioning&&group.visible&&revealFrame===undefined){
   revealFrame=requestAnimationFrame(time=>{
    revealFrame=undefined;
    if(currentPose)updatePaint(currentPose,time);
   });
  }
 };
 const update=(pose:Pose,active:boolean,gestureActive:boolean,projection:{aspect:number;fov:number})=>{
  const settled=interacting&&!gestureActive;
  interacting=gestureActive;
  const altitude=pose.altitude/detailScale;
  group.visible=altitude<cityDetailRange;
  currentPose=pose;
  updatePaint(pose,performance.now());
  if(!active||!group.visible){
   if(revealFrame!==undefined){cancelAnimationFrame(revealFrame);revealFrame=undefined;}
   discardPrevious();
   if(view){
    view=undefined;
    window.clearTimeout(debounce);
    window.clearTimeout(retryTimer);
    window.clearTimeout(paintTimer);
    if(paintFrame!==undefined)cancelAnimationFrame(paintFrame);
    debounce=undefined;
    retryTimer=undefined;
    paintTimer=undefined;
    paintFrame=undefined;
    retries.clear();
    for(const request of pending.values())request.abort();
    pending.clear();
   }
   if(drawn&&!group.visible){
    drawn=false;
    nextPaint=0;
    onLabels([],false);
   }
   return;
  }
  // Fetch enough surrounding tiles to keep roads on the sphere while it is dragged.
  // The finest level follows the actual field of view, independent of the
  // earlier mobile reveal thresholds used by the regional levels.
  let z=5;
  const previousZoom=view?.tiles[0].z??5;
  for(const [index,threshold] of zoomThresholds.entries()){
   const next=index+6;
   // Keep finer tiles a little longer on the way out so small reversals do not swap grids.
   if(pose.altitude<threshold*(previousZoom>=next?1.12:1))z=next;
  }
  let bounds=tileViewport(pose,projection,z);
  // Keep wide or high-latitude views within the visible-tile budget.
  while(z>5&&(bounds.right-bounds.left+1)*(bounds.bottom-bounds.top+1)>36){
   z--;
   bounds=tileViewport(pose,projection,z);
  }
  const {xCenter,yCenter,left,right,top,bottom}=bounds;
  const size=2**z;
  const row=Math.min(size-1,Math.floor(yCenter)),column=Math.floor(xCenter);
  const key=`${z}/${column}/${row}/${left}/${right}/${top}/${bottom}`;
  if(key===view?.key){
   if(settled){window.clearTimeout(debounce);debounce=undefined;schedulePaint();}
   if(!interacting)dispatch();
   return;
  }
  const candidates:{tile:Tile;distance:number;visible:boolean}[]=[];
  const visited=new Set<string>();
  for(let y=Math.max(0,Math.min(top,row-1));y<=Math.min(size-1,Math.max(bottom,row+1));y++){
   for(let col=Math.min(left,column-1);col<=Math.max(right,column+1);col++){
    const x=(col+size)%size;
    const tileKey=`${z}/${x}/${y}`;
    if(visited.has(tileKey))continue;
    visited.add(tileKey);
    const visible=col>=left&&col<=right&&y>=top&&y<=bottom;
    candidates.push({tile:{x,y,z,key:tileKey},visible,distance:Math.hypot(col+.5-xCenter,y+.5-yCenter)});
   }
  }
  candidates.sort((a,b)=>Number(b.visible)-Number(a.visible)||a.distance-b.distance);
  const tiles=candidates.map(candidate=>candidate.tile);
  const visible=new Set(candidates.filter(candidate=>candidate.visible).map(candidate=>candidate.tile.key));
  const keys=new Set(tiles.map(tile=>tile.key));
  for(const key of keys){
   const data=cache.get(key);
   if(data){cache.delete(key);cache.set(key,data);}
  }
  const continuing=!!view;
  view={key,tiles,keys,visible,pose};
  const visibleTilesMissing=[...visible].some(key=>!cache.has(key));
  for(const [tileKey,request] of pending){
   if(!keys.has(tileKey)||(visibleTilesMissing&&!visible.has(tileKey))){
    request.abort();
    pending.delete(tileKey);
   }
  }
  for(const tileKey of retries.keys())if(!keys.has(tileKey))retries.delete(tileKey);
  schedulePaint();
  window.clearTimeout(debounce);
  debounce=undefined;
  if(!continuing||needsCoverage()){dispatch();return;}
  debounce=window.setTimeout(()=>{debounce=undefined;dispatch();},interacting?120:65);
 };
 group.name='city-detail';
 return {group,update,labelOpacity:(kind:CityLabel['kind'],altitude:number)=>labelOpacity(kind,altitude/detailScale,altitude),
  prepare:()=>{void storedTiles.prepare();if(navigator.onLine)void tileTemplate().catch(()=>{});}};
}
