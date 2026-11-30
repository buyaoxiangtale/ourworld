const radians=Math.PI/180;
const maxLatitude=Math.atan(Math.sinh(Math.PI));
const steps=[-1,-.5,0,.5,1];

export function tileViewport(
 {lat,lng,altitude}:{lat:number;lng:number;altitude:number},
 {aspect,fov}:{aspect:number;fov:number},zoom:number,
){
 const size=2**zoom;
 const latitude=lat*radians;
 const sinLatitude=Math.sin(latitude),cosLatitude=Math.cos(latitude);
 // Leave a small margin for a moving camera without fetching an extra full ring.
 const halfHeight=Math.tan(fov*radians/2)*1.07;
 const halfWidth=halfHeight*aspect;
 const distance=1+altitude;
 const angularDistance=(slope:number)=>{
  const rayAngle=Math.atan(slope);
  const hit=distance*Math.sin(rayAngle);
  return hit<1?Math.asin(hit)-rayAngle:Math.acos(1/distance);
 };
 const tilesY=(angle:number)=>{
  const clamped=Math.min(maxLatitude,Math.max(-maxLatitude,angle));
  return (1-Math.asinh(Math.tan(clamped))/Math.PI)*size/2;
 };
 const xCenter=((lng+180)/360%1+1)%1*size;
 const yCenter=tilesY(latitude);
 let left=xCenter,right=xCenter,top=yCenter,bottom=yCenter;
 const include=(x:number,y:number)=>{
  const slope=Math.hypot(x,y);
  if(!slope)return;
  const angle=angularDistance(slope);
  const sinAngle=Math.sin(angle),cosAngle=Math.cos(angle);
  const north=y/slope,east=x/slope;
  const lat=Math.asin(Math.max(-1,Math.min(1,sinLatitude*cosAngle+cosLatitude*sinAngle*north)));
  const lngOffset=Math.atan2(east*sinAngle,cosLatitude*cosAngle-sinLatitude*sinAngle*north);
  const tileX=xCenter+lngOffset/(2*Math.PI)*size;
  const tileY=tilesY(lat);
  left=Math.min(left,tileX);right=Math.max(right,tileX);
  top=Math.min(top,tileY);bottom=Math.max(bottom,tileY);
 };
 for(const step of steps){
  include(step*halfWidth,halfHeight);include(step*halfWidth,-halfHeight);
  if(Math.abs(step)!==1){include(halfWidth,step*halfHeight);include(-halfWidth,step*halfHeight);}
 }
 if(Math.abs(latitude)+angularDistance(halfHeight)>=Math.PI/2){
  left=xCenter-size/2;right=xCenter+size/2;
 }
 return {xCenter,yCenter,left:Math.floor(left),right:Math.floor(right),
  top:Math.max(0,Math.floor(top)),bottom:Math.min(size-1,Math.floor(bottom))};
}
