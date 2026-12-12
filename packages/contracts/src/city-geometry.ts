// City boundary files use both ring orientations. Test the exterior and holes
// separately so the map and the community agree on the selected city.
type CityGeometry =
 | {type:'Polygon';coordinates:number[][][]}
 | {type:'MultiPolygon';coordinates:number[][][][]};

function ringContains(ring:number[][],lng:number,lat:number){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [x1,y1]=ring[j], [x2,y2]=ring[i];
  if((y1>lat)!==(y2>lat)&&lng<x1+(x2-x1)*(lat-y1)/(y2-y1))inside=!inside;
 }
 return inside;
}

export function cityContains(geometry:CityGeometry,lng:number,lat:number):boolean {
 const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
 return polygons.some(([outer,...holes])=>ringContains(outer,lng,lat)&&!holes.some(hole=>ringContains(hole,lng,lat)));
}
