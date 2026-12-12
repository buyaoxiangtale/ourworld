import {geoDistance,geoInterpolate} from 'd3-geo';
import {BufferGeometry,Float32BufferAttribute,ShapeUtils,Vector2,Vector3} from 'three';

// At the shared overlay radius (1.0012), a triangle with sides up to 4°
// stays above the globe even at its center.
const maxArc=4*Math.PI/180;
const minDot=Math.cos(maxArc);

function surfacePath(line:number[][]){
 const points:Vector3[]=[];
 const add=([lng,lat]:number[])=>{
  const lon=lng*Math.PI/180,phi=lat*Math.PI/180;
  points.push(new Vector3(Math.cos(phi)*Math.sin(lon),Math.sin(phi),Math.cos(phi)*Math.cos(lon)));
 };
 if(line.length)add(line[0]);
 for(let i=1;i<line.length;i++){
  const start=line[i-1] as [number,number],end=line[i] as [number,number];
  const steps=Math.ceil(geoDistance(start,end)/maxArc);
  if(steps>1){
   const segment=geoInterpolate(start,end);
   for(let j=1;j<steps;j++)add(segment(j/steps));
  }
  add(end);
 }
 return points;
}

export function outlinePositions(lines:number[][][],radius:number){
 const positions:number[]=[];
 for(const line of lines){
  const points=surfacePath(line);
  for(let i=1;i<points.length;i++){
   if(points[i-1].equals(points[i]))continue;
   points[i-1].toArray(positions,positions.length);
   points[i].toArray(positions,positions.length);
  }
 }
 return Float32Array.from(positions,value=>value*radius);
}

// A simplified coastline can fold over itself (e.g. the overview of Sudan).
// If triangulation left a gap, cut the crossing into two simple loops.
function splitCrossing(points:Vector2[]){
 const n=points.length;
 for(let i=0;i<n;i++){
  const a=points[i],ab=points[(i+1)%n].clone().sub(a);
  for(let j=i+2;j<n;j++){
   if(!i&&j===n-1)continue;
   const c=points[j],cd=points[(j+1)%n].clone().sub(c);
   const determinant=ab.cross(cd);
   if(!determinant)continue;
   const ac=c.clone().sub(a);
   const t=ac.cross(cd)/determinant,u=ac.cross(ab)/determinant;
   if(t>0&&t<1&&u>0&&u<1)return {i,j,point:a.clone().addScaledVector(ab,t)};
  }
 }
}

export function surfaceGeometry(polygons:number[][][][],radius:number){
 const vertices:Vector3[]=[],indices:number[]=[];
 // Split long interior diagonals along great circles. Neighbouring triangles
 // reuse their midpoints, and short exterior edges stay on the outline.
 const midpoints=new Map<string,number>();
 function triangle(a:number,b:number,c:number){
  const ab=vertices[a].dot(vertices[b]),bc=vertices[b].dot(vertices[c]),ca=vertices[c].dot(vertices[a]);
  const longest=Math.min(ab,bc,ca);
  if(longest>=minDot-1e-12){indices.push(a,b,c);return;}
  if(longest===bc)[a,b,c]=[b,c,a];
  else if(longest===ca)[a,b,c]=[c,a,b];
  const key=a<b?a+':'+b:b+':'+a;
  let middle=midpoints.get(key);
  if(middle===undefined){
   middle=vertices.push(vertices[a].clone().add(vertices[b]).normalize())-1;
   midpoints.set(key,middle);
  }
  triangle(a,middle,c);
  triangle(middle,b,c);
 }
 for(const [outer,...holes] of polygons){
  if(!outer||outer.length<4)continue;
  // A local tangent plane keeps the antimeridian continuous and great-circle
  // edges straight, including around holes and islands.
  const paths=[outer,...holes].map(ring=>surfacePath(ring).slice(0,-1));
  const normal=paths[0].reduce((sum,v)=>sum.add(v),new Vector3()).normalize();
  const axis=Math.abs(normal.y)<.9?new Vector3(0,1,0):new Vector3(1,0,0);
  const east=axis.cross(normal).normalize();
  const north=new Vector3().crossVectors(normal,east);
  const offset=vertices.length;
  const rings=paths.map(path=>{
   const projected=path.map(v=>new Vector2(v.dot(east),v.dot(north)).divideScalar(v.dot(normal)));
   // Match ShapeUtils' removal of repeated endpoints before calculating hole offsets.
   while(projected.length>1&&projected[0].equals(projected[projected.length-1]))projected.pop();
   return {projected,path};
  });
  // A polar cap can be encoded as the hole of a tiny ring around the pole.
  // In the tangent plane the enclosing contour must always come first.
  if(rings.length>1)rings.sort((a,b)=>Math.abs(ShapeUtils.area(b.projected))-Math.abs(ShapeUtils.area(a.projected)));
  const [contour,...interior]=rings.map(({path,projected})=>{
   for(let i=0;i<projected.length;i++)vertices.push(path[i]);
   return projected;
  });
  function triangulate(ring:Vector2[],holes:Vector2[][],ids:number[]){
   const faces=ShapeUtils.triangulateShape(ring,holes);
   if(!holes.length&&faces.length<ring.length-2&&ring.length<256){
    const split=splitCrossing(ring);
    if(split){
     const {i,j,point}=split;
     const v=normal.clone().addScaledVector(east,point.x).addScaledVector(north,point.y).normalize();
     const id=vertices.push(v)-1;
     triangulate([point,...ring.slice(i+1,j+1)],[],[id,...ids.slice(i+1,j+1)]);
     triangulate([point,...ring.slice(j+1),...ring.slice(0,i+1)],[],[id,...ids.slice(j+1),...ids.slice(0,i+1)]);
     return;
    }
   }
   for(const [a,b,c] of faces)triangle(ids[a],ids[b],ids[c]);
  }
  triangulate(contour,interior,Array.from({length:vertices.length-offset},(_,i)=>offset+i));
 }
 const positions=new Float32Array(vertices.length*3);
 vertices.forEach((v,i)=>v.multiplyScalar(radius).toArray(positions,3*i));
 const geometry=new BufferGeometry().setAttribute('position',new Float32BufferAttribute(positions,3));
 geometry.setIndex(indices);
 return geometry;
}

// Partition line segments in globe coordinates, so there is no seam at ±180°.
// Keep both endpoints in the same batch, including edges crossing a cell boundary.
export function outlineBatches(positions:Float32Array,radius:number){
 const cells=new Map<number,number[]>();
 const cell=(n:number)=>Math.min(3,Math.max(0,Math.floor(2+2*n/radius)));
 for(let i=0;i<positions.length;i+=6){
  const id=cell(positions[i])*16+cell(positions[i+1])*4+cell(positions[i+2]);
  let batch=cells.get(id);
  if(!batch)cells.set(id,batch=[]);
  for(let j=i;j<i+6;j++)batch.push(positions[j]);
 }
 return Array.from(cells.values(),batch=>new Float32Array(batch));
}

// A batch can be skipped only if its entire bounding sphere is behind the
// horizon. Allow for raised lines and the faceted globe (at 1.8° resolution).
export function horizonLimit(distance:number,radius:number){
 const inner=radius*.997;
 const tangent=Math.sqrt(Math.max(0,(distance*distance-inner*inner)*(radius*radius-inner*inner)));
 return inner*inner-tangent;
}
