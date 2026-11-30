import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {ShapeUtils,Vector2} from 'three';
import type {Position} from 'geojson';

export type TileCoordinates={x:number;y:number;z:number};
export type CityLabel={lat:number;lng:number;zh:string;en:string;rank:number;kind:'capital'|'city'|'regional'|'water'|'peak'|'district'|'route'|'park'};
const detailLayers=['highways','trunks','arterials','secondaryRoads','rivers','boundaries','localBoundaries','water','coastalWater','urban','parks'] as const;
export type DetailLayer=typeof detailLayers[number];
export type TileData={geometry:Record<DetailLayer,Float32Array>;labels:CityLabel[]};
export type DecodeRequest={id:number;bytes:ArrayBuffer;tile:TileCoordinates;radius:number};
export type DecodeResult={id:number;data?:TileData};

const radians=Math.PI/180;
const marineParkClass=/(?:^|[_ -])(?:marine|maritime|ocean|marino|marinha|marin)(?:$|[_ -])/i;
const marineParkName=/海洋|海域|\b(?:marine|maritime|ocean)\s+(?:(?:national|provincial|state|nature|natural|protected|conservation)\s+)*(?:park|reserves?|sanctuar(?:y|ies)|areas?)\b|(?:^|\s)(?:parc|parque|réserve|reserva|área)\b.*\b(?:marin|marine|marino|marinha)\b/i;
function isMarinePark(properties:Record<string,unknown>){
 if(marineParkClass.test(String(properties.class)))return true;
 // The tile provider also uses nature_reserve for marine parks, including their fills.
 return Object.entries(properties).some(([key,value])=>
  /^name(?:$|[:_])/.test(key)&&typeof value==='string'&&marineParkName.test(value));
}

function insideRing(x:number,y:number,ring:Position[]){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [ax,ay]=ring[i],[bx,by]=ring[j];
  if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
 }
 return inside;
}

// Clipping triangles preserves the holes and concave outlines resolved by triangulation.
function clipFillEdge(points:Vector2[],axis:'x'|'y',edge:number,keepGreater:boolean){
 const output:Vector2[]=[];
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const previous=points[j],point=points[i];
  const inside=keepGreater?point[axis]>=edge:point[axis]<=edge;
  const previousInside=keepGreater?previous[axis]>=edge:previous[axis]<=edge;
  if(inside!==previousInside){
   const intersection=previous.clone().lerp(point,(edge-previous[axis])/(point[axis]-previous[axis]));
   intersection[axis]=edge;
   output.push(intersection);
  }
  if(inside)output.push(point);
 }
 return output;
}

export function decodeCityTile(bytes:ArrayBuffer,tile:TileCoordinates,radius:number):TileData{
 const tileScale=2**tile.z;
 const tileLatitude=(row:number)=>Math.atan(Math.sinh(Math.PI*(1-2*row/tileScale)))/radians;
 const west=tile.x/tileScale*360-180,east=(tile.x+1)/tileScale*360-180;
 const north=tileLatitude(tile.y),south=tileLatitude(tile.y+1);

 const minStep=360/(2**tile.z*768);
 const maxChordSquared=(2*radius*Math.sin(2*radians))**2;
 const distanceSquared=(a:number[],b:number[])=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
 const midpoint=(a:number[],b:number[])=>{
  const x=a[0]+b[0],y=a[1]+b[1],z=a[2]+b[2];
  const factor=radius/Math.hypot(x,y,z);
  return [x*factor,y*factor,z*factor];
 };
 // Long straight chords would dip beneath the globe after lowering the overlays.
 const appendSegment=(a:number[],b:number[],positions:number[])=>{
  if(distanceSquared(a,b)<=maxChordSquared){positions.push(...a,...b);return;}
  const middle=midpoint(a,b);
  appendSegment(a,middle,positions);
  appendSegment(middle,b,positions);
 };
 const appendTriangle=(a:number[],b:number[],c:number[],positions:number[])=>{
  const ab=distanceSquared(a,b),bc=distanceSquared(b,c),ca=distanceSquared(c,a);
  if(Math.max(ab,bc,ca)<=maxChordSquared){positions.push(...a,...b,...c);return;}
  if(bc>ab&&bc>=ca){appendTriangle(b,c,a,positions);return;}
  if(ca>ab&&ca>bc){appendTriangle(c,a,b,positions);return;}
  const middle=midpoint(a,b);
  appendTriangle(a,middle,c,positions);
  appendTriangle(middle,b,c,positions);
 };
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
   appendSegment(last,next,positions);
   previous=point;last=next;
  }
 };
 const withinTile=({x,y}:Vector2)=>x>=west&&x<=east&&y>=south&&y<=north;
 const ocean:{rings:Position[][];west:number;south:number;east:number;north:number}[]=[];
 const isOffshore=(x:number,y:number)=>ocean.some(({rings:[outer,...holes],west,south,east,north})=>
  x>=west&&x<=east&&y>=south&&y<=north&&insideRing(x,y,outer)&&!holes.some(ring=>insideRing(x,y,ring)));
 const polygonTriangles=(rings:Position[][],positions:number[],checkOffshore=false)=>{
  const points=rings.map(ring=>ring.slice(0,-1).map(([lng,lat])=>new Vector2(lng,lat)));
  const [outer,...holes]=points;
  if(!outer||outer.length<3)return;
  const triangles=ShapeUtils.triangulateShape(outer,holes);
  const flat=[outer,...holes].flat();
  if(checkOffshore&&ocean.length){
   // Compare areas, so a handful of tiny shoreline triangles do not decide a large offshore fill.
   let total=0,offshore=0;
   for(const [a,b,c] of triangles){
    const p=flat[a],q=flat[b],r=flat[c];
    const area=Math.abs((q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x));
    total+=area;
    if(isOffshore((p.x+q.x+r.x)/3,(p.y+q.y+r.y)/3))offshore+=area;
   }
   if(total>0&&offshore>=total*.9)return;
  }
  const vertices=flat.map(({x,y})=>vertex([x,y]));
  for(const [a,b,c] of triangles){
   if(withinTile(flat[a])&&withinTile(flat[b])&&withinTile(flat[c])){
    appendTriangle(vertices[a],vertices[b],vertices[c],positions);
    continue;
   }
   // Buffered fills from neighboring tiles would otherwise darken their shared edges.
   let clipped=clipFillEdge([flat[a],flat[b],flat[c]],'x',west,true);
   clipped=clipFillEdge(clipped,'x',east,false);
   clipped=clipFillEdge(clipped,'y',south,true);
   clipped=clipFillEdge(clipped,'y',north,false);
   if(clipped.length<3)continue;
   const root=vertex([clipped[0].x,clipped[0].y]);
   for(let i=1;i+1<clipped.length;i++){
    const p=clipped[i],q=clipped[i+1];
    appendTriangle(root,vertex([p.x,p.y]),vertex([q.x,q.y]),positions);
   }
  }
 };
  const {layers}=new VectorTile(new PbfReader(bytes));
 const data:{geometry:Record<DetailLayer,number[]>;labels:CityLabel[]}={geometry:{highways:[],trunks:[],arterials:[],secondaryRoads:[],rivers:[],boundaries:[],localBoundaries:[],water:[],coastalWater:[],urban:[],parks:[]},labels:[]};
  const addLabel=(properties:Record<string,unknown>,[lng,lat]:Position,kind:CityLabel['kind'])=>{
   const en=String(properties.name_en??properties['name:en']??properties['name:latin']??properties.name??'');
   const localized=properties['name:zh-Hans']??properties.name_zh??properties['name:zh'];
   const zh=localized?String(localized).split('/')[0].trim():String(properties.name??en);
   if(en)data.labels.push({lng,lat,zh,en,kind,rank:Number(properties.rank??5)});
  };
  for(const [layer,select] of [
   [layers.transportation,(kind:string):DetailLayer|undefined=>{
    if(kind==='motorway')return 'highways';
    if(tile.z>=7&&kind==='trunk')return 'trunks';
    if(tile.z>=9&&kind==='primary')return 'arterials';
    if(tile.z>=8&&kind==='secondary')return 'secondaryRoads';
   }],
   [layers.waterway,(kind:string):DetailLayer|undefined=>kind==='river'?'rivers':undefined],
   [layers.boundary,(_:string,properties:Record<string,unknown>):DetailLayer|undefined=>{
    const level=Number(properties.admin_level);
    if(Number(properties.maritime)||Number(properties.disputed))return;
    // National borders come from the continuous world atlas.
    if(level===3||level===4)return 'boundaries';
    if((level===5||level===6)&&tile.z>=7)return 'localBoundaries';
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
  for(const [layer,target,classes] of [
   [layers.water,'water',['lake']],
   [tile.z>=8?layers.water:undefined,'coastalWater',['river','ocean']],
   [tile.z>=8?layers.landuse:undefined,'urban',['residential','commercial','industrial']],
  ] as const){
   for(let i=0;layer&&i<layer.length;i++){
    const feature=layer.feature(i);
    if(feature.type!==3||!classes.some(kind=>kind===feature.properties.class))continue;
    const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
    const polygons=geometry.type==='Polygon'?[geometry.coordinates]:
     geometry.type==='MultiPolygon'?geometry.coordinates:[];
    for(const rings of polygons){
     if(layers.park&&feature.properties.class==='ocean'&&rings[0]?.length){
      let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
      for(const [x,y] of rings[0]){
       west=Math.min(west,x);south=Math.min(south,y);
       east=Math.max(east,x);north=Math.max(north,y);
      }
      ocean.push({rings,west,south,east,north});
     }
     // Ocean polygons carry tile-edge buffers. Their translucent overlaps
     // leave a rectangular grid, so let the continuous globe shade the sea.
     if(feature.properties.class!=='ocean')polygonTriangles(rings,data.geometry[target]);
    }
   }
  }
  const parks=tile.z>=8?layers.park:undefined;
  for(let i=0;parks&&i<parks.length;i++){
   const feature=parks.feature(i);
   if(isMarinePark(feature.properties))continue;
   const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
   if(geometry.type==='Point'){
    const [lng,lat]=geometry.coordinates;
    // Buffered labels may be outside the area covered by this tile's ocean geometry.
    const point=feature.loadGeometry()[0]?.[0];
    if(point&&point.x>=0&&point.y>=0&&point.x<feature.extent&&point.y<feature.extent&&!isOffshore(lng,lat))
     addLabel(feature.properties,geometry.coordinates,'park');
   }
   if(geometry.type==='Polygon')polygonTriangles(geometry.coordinates,data.geometry.parks,true);
   if(geometry.type==='MultiPolygon')for(const rings of geometry.coordinates)polygonTriangles(rings,data.geometry.parks,true);
  }
  if(tile.z>=8){
   for(const [layer,kind] of [[layers.water_name,'water'],[layers.mountain_peak,'peak']] as const){
    for(let i=0;layer&&i<layer.length;i++){
     const feature=layer.feature(i);
     if(feature.type!==1||kind==='peak'&&Number(feature.properties.rank??20)>4)continue;
     const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
     if(geometry.type==='Point')addLabel(feature.properties,geometry.coordinates,kind);
    }
   }
  }
  const routes=tile.z>=9?layers.transportation_name:undefined;
  for(let i=0;routes&&i<routes.length;i++){
   const feature=routes.feature(i);
   const {class: roadClass,ref,route_1_ref}=feature.properties;
   if(feature.type!==2||roadClass!=='motorway'&&roadClass!=='trunk')continue;
   const code=String(ref??route_1_ref??'').split(';')[0].trim();
   if(!/^[A-Z0-9][A-Z0-9 -]{0,8}$/i.test(code))continue;
   const geometry=feature.toGeoJSON(tile.x,tile.y,tile.z).geometry;
   const line=geometry.type==='LineString'?geometry.coordinates:geometry.type==='MultiLineString'?geometry.coordinates[0]:undefined;
   if(line?.length)addLabel({name:code},line[Math.floor(line.length/2)],'route');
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
