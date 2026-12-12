import {geoArea,geoCentroid} from 'd3-geo';
import type {Feature,Geometry,Polygon,Position} from 'geojson';

const radians=Math.PI/180;
type Pose={lat:number;lng:number;altitude:number;roll?:number};
type View={width:number;height:number;fov:number;surfaceAltitude:number};
type Footprint={width:number;above:number;below:number};
type Placement={lat:number;lng:number;fontSize:number};

export function placeCountryLabel(country:Feature<Geometry>,pose:Pose,view:View,
 fontSize:number,width:number,countryAt:(point:{lat:number;lng:number})=>unknown){
 const {geometry}=country;
 // Canada's Arctic islands pull the fitted center north. Anchor the name
 // on the southwest shore of Hudson Bay and let its end cross the water.
 if(String(country.id)==='124'){
  const anchor={lng:-94.5,lat:58.3};
  const {x,y,visible}=labelProjection(pose,view).project([anchor.lng,anchor.lat]);
  if(visible&&Math.abs(x)+width/2+10<=view.width/2&&Math.abs(y)+fontSize*.625+10<=view.height/2)return anchor;
 }
 const gap=seaLabelPosition(geometry,pose,view);
 // A gap in one country's outline might be occupied by a neighbour.
 if(gap&&!countryAt(gap))return gap;
 const land=placeLandLabel(geometry,pose,view,fontSize,{
  width,above:fontSize*.625,below:fontSize*.625,
 });
 if(land)return land;
 // Widely scattered islands may all be too close to the screen edges
 // for the full name. Use the water between them if the center is clear.
 if(geometry.type==='MultiPolygon'&&geometry.coordinates.length>1&&!countryAt(pose)){
  return {lat:pose.lat,lng:pose.lng};
 }
}

// All distances here are CSS pixels. Match the fitted perspective of the
// actual globe, including its curved horizon and the altitude of the labels.
export function labelProjection(pose:Pose,view:View){
 const sin=Math.sin(pose.lat*radians),cos=Math.cos(pose.lat*radians);
 const distance=(1+pose.altitude)/(1+view.surfaceAltitude);
 const c=Math.cos(pose.roll??0),s=Math.sin(pose.roll??0);
 const focal=view.height/(2*Math.tan(view.fov*radians/2));
 function project([lng,lat]:Position){
  const delta=(lng-pose.lng)*radians;
  const radius=Math.cos(lat*radians),height=Math.sin(lat*radians);
  const along=radius*Math.cos(delta);
  const depth=sin*height+cos*along;
  const scale=focal/(distance-depth);
  const east=radius*Math.sin(delta),north=cos*height-sin*along;
  return {x:scale*(c*east+s*north),y:scale*(s*east-c*north),visible:depth*distance>=1};
 }
 function invert(x:number,y:number){
  const k=distance*distance-1;
  const discriminant=1-k*(x*x+y*y)/(focal*focal);
  if(discriminant<0)return;
  const t=k/(distance+Math.sqrt(discriminant));
  const east=(x*c+y*s)*t/focal,north=(x*s-y*c)*t/focal,depth=distance-t;
  return {
   lng:(pose.lng+Math.atan2(east,cos*depth-sin*north)/radians+540)%360-180,
   lat:Math.asin(Math.max(-1,Math.min(1,cos*north+sin*depth)))/radians,
  };
 }
 return {project,invert};
}

// A name in a broad strait can represent both sides of a divided country.
// Keep cities, minor offshore islands and close island chains on the land path.
export function seaLabelPosition(geometry:Geometry,pose:Pose,view:View){
 if(geometry.type!=='MultiPolygon'||geometry.coordinates.length<2)return;
 const parts=geometry.coordinates.map(coordinates=>{
  const polygon:Polygon={type:'Polygon',coordinates};
  return {polygon,area:geoArea(polygon)};
 }).sort((a,b)=>b.area-a.area);
 const [a,b]=parts;
 const total=parts.reduce((sum,part)=>sum+part.area,0);
 if(!total||b.area<a.area*.2||a.area+b.area<total*.8)return;

 // Project first so the gap follows the camera, including across ±180°.
 const {project,invert}=labelProjection(pose,view);
 const left=project(geoCentroid(a.polygon)),right=project(geoCentroid(b.polygon));
 const inView=(p:typeof left)=>p.visible&&Math.abs(p.x)<view.width/2&&Math.abs(p.y)<view.height/2;
 if(!inView(left)||!inView(right))return;
 const distance=Math.hypot(right.x-left.x,right.y-left.y);
 if(!distance)return;
 const dx=(right.x-left.x)/distance,dy=(right.y-left.y)/distance;
 const along=(p:typeof left)=>p.x*dx+p.y*dy;
 let start=-Infinity,end=Infinity;
 for(const vertex of a.polygon.coordinates[0])start=Math.max(start,along(project(vertex)));
 for(const vertex of b.polygon.coordinates[0])end=Math.min(end,along(project(vertex)));
 if(end-start<distance*.2)return;

 // Center between facing coasts rather than the far ends of the islands.
 const shift=(start+end-along(left)-along(right))/2;
 const x=(left.x+right.x)/2+shift*dx,y=(left.y+right.y)/2+shift*dy;
 if(Math.hypot(x/view.width,y/view.height)>.2)return;
 return invert(x,y);
}

// Rasterize only when a selection, viewport or language changes. Even-odd
// crossings preserve holes and work with either GeoJSON winding convention.
function landMask(rings:Position[][],project:ReturnType<typeof labelProjection>['project'],
 scale:number,w:number,h:number){
 const rows:number[][]=Array.from({length:h},()=>[]);
 for(const ring of rings){
  if(ring.length<3)continue;
  const points=ring.map(project);
  if(!points.some(p=>p.visible))continue;
  let previous=points[points.length-1];
  for(const point of points){
   const a=previous.y<point.y?previous:point,b=a===previous?point:previous;
   previous=point;
   const first=Math.max(0,Math.ceil(h/2+a.y*scale));
   const end=Math.min(h,Math.ceil(h/2+b.y*scale));
   for(let y=first;y<end;y++){
    const x=a.x+(b.x-a.x)*((y-h/2)/scale-a.y)/(b.y-a.y);
    rows[y].push(Math.ceil(w/2+x*scale));
   }
  }
 }
 const mask=new Uint8Array(w*h);
 rows.forEach((row,y)=>{
  row.sort((a,b)=>a-b);
  for(let i=1;i<row.length;i+=2){
   const left=Math.max(row[i-1],0),right=Math.min(row[i],w);
   if(left<right)mask.fill(1,y*w+left,y*w+right);
  }
 });
 return mask;
}

// Score the whole name and its surroundings, with a soft preference for
// land. A coastal label can span water without shrinking or splitting it.
export function placeLandLabel(geometry:Geometry,pose:Pose,view:View,
 fontSize:number,box:Footprint,city?:{coast?:Position[][]}):Placement|undefined{
 if(geometry.type!=='Polygon'&&geometry.type!=='MultiPolygon')return;
 const {width,height}=view;
 if(!(width>0&&height>0&&pose.altitude>view.surfaceAltitude))return;
 const scale=Math.min(1,720/Math.max(width,height));
 const w=2*Math.ceil(width*scale/2),h=2*Math.ceil(height*scale/2);
 const {project,invert}=labelProjection(pose,view);
 const rings=geometry.type==='Polygon'?geometry.coordinates:geometry.coordinates.flat();
 const land=landMask(rings,project,scale,w,h);
 if(city?.coast){
  // Some municipal boundaries extend over open water.
  const dry=landMask(city.coast,project,scale,w,h);
  for(let i=0;i<land.length;i++)land[i]&=dry[i];
 }
 // Summed areas make the cost of a candidate independent of text length.
 let sumX=0,sumY=0;
 const stride=w+1;
 const integral=new Uint32Array(stride*(h+1));
 for(let y=0;y<h;y++){
  let sum=0;
  for(let x=0;x<w;x++){
   if(land[y*w+x]){sum++;sumX+=x;sumY+=y;}
   integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;
  }
 }
 function coverage(left:number,top:number,right:number,bottom:number){
  const area=(right-left)*(bottom-top);
  const a=Math.max(0,top)*stride,b=Math.min(h,bottom)*stride;
  const l=Math.max(0,left),r=Math.min(w,right);
  return (integral[b+r]-integral[b+l]-integral[a+r]+integral[a+l])/area;
 }
 const half=Math.ceil(scale*box.width/2);
 const above=Math.ceil(scale*box.above),below=Math.ceil(scale*box.below);
 const margin=Math.ceil(scale*10);
 const neighborhood=Math.ceil(scale*fontSize*1.65);
 const span=Math.min(w,h);
 const area=integral[integral.length-1];
 if(!area)return;
 // Islands and deep bays can put the center of the frame close to a coast.
 // Ease toward the projected area centroid only for a broad mainland.
 // Leave well-centered countries, scattered islands and city pins alone.
 const cx=sumX/area-w/2,cy=sumY/area-h/2;
 const radius=Math.round(Math.sqrt(area)/3);
 const shift=Math.hypot(cx,cy);
 const mx=Math.round(cx+w/2),my=Math.round(cy+h/2);
 const interiorRatio=city||!radius?0:coverage(mx-radius,my-radius,mx+radius,my+radius);
 const clamp=(n:number)=>Math.min(1,Math.max(0,n));
 const weight=clamp((shift/span-.03)/.02)*clamp((interiorRatio-.78)/.10);
 // Limit the bias to 7.5% of the shorter side, even for long peninsulas.
 const pull=Math.min(.65,.075*span/Math.max(1,shift))*weight;
 const targetX=cx*pull,targetY=cy*pull;
 let best=Infinity,bestX=0,bestY=0;
 for(let y=above+margin;y<h-below-margin;y++){
  for(let x=half+margin;x<w-half-margin;x++){
   if(!land[y*w+x])continue;
   // Prefer broad, visually quiet patches over a thin coastal sliver.
   // An offset of a quarter of the short side costs as much as putting
   // roughly half the name over water. Never move the camera for a label.
   const dx=x-w/2,dy=y-h/2;
   const u=dx-targetX,v=dy-targetY;
   const distance=(u*u+v*v)/(span*span);
   if(distance>=best)continue;
   const text=coverage(x-half,y-above,x+half,y+below);
   const patch=coverage(x-neighborhood,y-neighborhood,x+neighborhood,y+neighborhood);
   const interior=weight?coverage(x-radius,y-radius,x+radius,y+radius):1;
   const score=weight*.1*(1-interior)+distance+.12*(1-text)+.04*(1-patch);
   if(score<best){best=score;bestX=dx;bestY=dy;}
  }
 }
 if(!Number.isFinite(best))return;
 const point=invert(bestX/scale,bestY/scale);
 if(point)return {...point,fontSize};
}
