import {geoArea, geoCentroid, geoDistance} from 'd3-geo';
import type {Geometry, Polygon} from 'geojson';

const radians = Math.PI / 180;
type Viewport = {width:number; height:number; fov:number; minAltitude?:number; maxAltitude?:number; surfaceAltitude?:number};
type Parallel={west:number;east:number;lat:number};
type Outline = {center:[number,number]; vertices:Float64Array; parallel?:Parallel};

// Long borders on a parallel are a strong visual reference at high latitudes.
// Ignore short runs, coast irregularities and discontinuities at the date line.
function referenceParallel(ring:number[][]){
 let start=ring[0],longest=10*radians,parallel:Parallel|undefined;
 for(let i=1;i<ring.length*2;i++){
  const point=ring[i%ring.length];
  const span=Math.abs(point[0]-start[0]);
  if(Math.abs(point[1]-start[1])>.04||span>90){start=point;continue;}
  const lat=(start[1]+point[1])*radians/2;
  const length=span*radians*Math.cos(lat);
  if(length<=longest)continue;
  longest=length;
  parallel={lat,west:Math.min(start[0],point[0])*radians,east:Math.max(start[0],point[0])*radians};
 }
 return parallel;
}
const outlines = new WeakMap<Geometry,Outline>();

function countryOutline(geometry:Geometry) {
 const cached = outlines.get(geometry);
 if (cached) return cached;
 if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return;
 const polygons: Polygon[] = geometry.type === 'Polygon' ? [geometry] :
  geometry.coordinates.map(coordinates => ({type: 'Polygon', coordinates}));
 const ranked = polygons.map(polygon => ({polygon, area: geoArea(polygon)})).sort((a,b) => b.area - a.area);
 const largest = ranked[0];
 if (!largest?.area) return;

 // Include nearby islands and other major parts of an archipelago, without
 // letting distant territories dictate the scale of the mainland.
 const center = geoCentroid(largest.polygon);
 const islandRange = Math.min(36 * radians, 2.8 * Math.sqrt(largest.area / Math.PI) + 12 * radians);
 const vertices:number[] = [];
 for (const {area,polygon} of ranked) {
  const range = area >= largest.area * .25 ? Math.max(islandRange,26*radians) : islandRange;
  if (area < largest.area * .003 || geoDistance(center, geoCentroid(polygon)) > range) continue;
  for (const [lng,lat] of polygon.coordinates[0]) {
   const radius = Math.cos(lat*radians);
   vertices.push(radius*Math.cos(lng*radians),radius*Math.sin(lng*radians),Math.sin(lat*radians));
  }
 }
 if (!vertices.length) return;
 const parallel=Math.abs(center[1])>=45?referenceParallel(largest.polygon.coordinates[0]):undefined;
 const outline = {center,vertices:Float64Array.from(vertices),parallel};
 outlines.set(geometry,outline);
 return outline;
}

// Fit the projected silhouette, not the geographic centroid. Changing the aim
// also changes perspective, so re-evaluate both the zoom and the edge margins.
export function countryFrame(geometry:Geometry, {
 width,height,fov,minAltitude=0,maxAltitude=7,surfaceAltitude=0,
}:Viewport) {
 if (!(width>0 && height>0 && fov>0 && fov<180)) return;
 const outline = countryOutline(geometry);
 if (!outline) return;
 const {vertices,center,parallel} = outline;
 const tangent = Math.tan(fov*radians/2);
 const xLimit = .82*tangent*width/height, yLimit = .74*tangent;
 const radius = 1+surfaceAltitude;
 let lng = center[0]*radians, lat = center[1]*radians;
 let best, error=Infinity,roll=0;
 const projected = new Float64Array(vertices.length);
 for (let step=0;step<24;step++) {
  const sinLng=Math.sin(lng), cosLng=Math.cos(lng), sinLat=Math.sin(lat), cosLat=Math.cos(lat);
  const c=Math.cos(roll),s=Math.sin(roll);
  let distance=(1+minAltitude)/radius;
  for (let i=0;i<vertices.length;i+=3) {
   const along=vertices[i]*cosLng+vertices[i+1]*sinLng;
   const east=vertices[i+1]*cosLng-vertices[i]*sinLng;
   const north=cosLat*vertices[i+2]-sinLat*along;
   const depth=sinLat*vertices[i+2]+cosLat*along;
   projected[i]=east*c+north*s;
   projected[i+1]=north*c-east*s;
   projected[i+2]=depth;
   // Keep the outline inside the padded viewport and in front of the horizon.
   distance=Math.max(distance,depth+Math.max(Math.abs(projected[i])/xLimit,Math.abs(projected[i+1])/yLimit),
    depth>0?1/depth:Infinity);
  }
  distance=Math.min(distance,(1+maxAltitude)/radius);
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  for (let i=0;i<projected.length;i+=3) {
   const z=distance-projected[i+2];
   const x=projected[i]/z, y=projected[i+1]/z;
   left=Math.min(left,x);right=Math.max(right,x);
   bottom=Math.min(bottom,y);top=Math.max(top,y);
  }
  const dx=(right+left)/2, dy=(top+bottom)/2;
  // Keep the optical axis at the globe center. Measure the reference
  // parallel in perspective and solve its bearing together with the fit.
  let bearing=0;
  if(parallel){
   const {west,east,lat:phi}=parallel;
   const endpoint=(lambda:number)=>{
    const along=Math.cos(phi)*Math.cos(lambda-lng);
    const z=distance-sinLat*Math.sin(phi)-cosLat*along;
    return {x:Math.cos(phi)*Math.sin(lambda-lng)/z,y:(cosLat*Math.sin(phi)-sinLat*along)/z};
   };
   const a=endpoint(west),b=endpoint(east);
   bearing=Math.max(-Math.PI/8,Math.min(Math.PI/8,Math.atan2(b.y-a.y,b.x-a.x)));
  }
  const residual=Math.hypot(dx,dy,roll-bearing);
  if(residual<error){
   error=residual;
   best={lng:(lng/radians+540)%360-180,lat:lat/radians,altitude:distance*radius-1,roll};
  }
  if(residual*height/(2*tangent)<.05)break;
  lng+=Math.atan2((dx*c-dy*s)*(distance-1),cosLat);
  lat=Math.max(-89.99*radians,Math.min(89.99*radians,lat+Math.atan((dx*s+dy*c)*(distance-1))));
  roll=bearing;
 }
 return best;
}
