import test from 'node:test';
import assert from 'node:assert/strict';
import {Sphere,Vector3} from 'three';
import detail from 'world-atlas/countries-50m.json' with {type:'json'};
import {atlasOutlines,countries,mergeTerritories} from '../../packages/globe/src/atlas.ts';
import {horizonLimit,outlineBatches,outlinePositions,surfaceGeometry} from '../../packages/globe/src/surface-geometry.ts';

const radius=100.12;

test('overview land can be drawn in one indexed mesh including islands and polar caps',()=>{
 const polygons=countries.features.flatMap(({geometry})=>geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates);
 const land=surfaceGeometry(polygons,radius);
 assert.equal(land.groups.length,0);
 assert.ok(land.index.count>0);
 const point=new Vector3();
 for(let i=0;i<land.attributes.position.count;i++){
  point.fromBufferAttribute(land.attributes.position,i);
  assert.ok(Math.abs(point.length()-radius)<.001);
 }
});

test('detail batches retain whole coastline and border segments across the date line',()=>{
 const lines=[[[179,45],[-179,45],[-175,46]],[[1,0],[1,2]],[[10,84],[30,84]]];
 const points=outlinePositions(lines,radius);
 const parts=outlineBatches(points,radius);
 const segments=values=>Array.from({length:values.length/6},(_,i)=>values.slice(6*i,6*i+6).join(','));
 assert.ok(parts.length>1);
 assert.deepEqual(parts.flatMap(segments).sort(),segments(points).sort());
});

test('detail rotation skips hidden batches without losing lines near the horizon',()=>{
 const atlas=mergeTerritories(detail);
 for(const kind of ['coast','border']){
  const positions=outlinePositions(atlasOutlines(atlas,kind).coordinates,radius);
  const groups=outlineBatches(positions,radius).map(batch=>{
   const points=[];
   for(let i=0;i<batch.length;i+=3)points.push(new Vector3().fromArray(batch,i));
   return {points,sphere:new Sphere().setFromPoints(points)};
  });
  assert.equal(groups.reduce((n,g)=>n+g.points.length*3,0),positions.length);
  for(const distance of [101.9,180,500]){
   const limit=horizonLimit(distance,radius);
   for(const direction of [[1,0,0],[0,-1,0],[-1,1,-1],[0,0,-1]]){
    const camera=new Vector3(...direction).setLength(distance);
    let skipped=0;
    for(const {points,sphere} of groups){
     if(camera.dot(sphere.center)+distance*sphere.radius>=limit)continue;
     skipped++;
     for(const point of points){
      // The closest point of the sight line must be inside the earth.
      const ray=point.clone().sub(camera);
      const t=-camera.dot(ray)/ray.lengthSq();
      assert.ok(t>0&&t<1&&ray.multiplyScalar(t).add(camera).length()<99.95);
     }
    }
    // A close view of the Pacific or Antarctica may have no national borders.
    assert.ok(skipped>0);
    if(kind==='coast'||distance>=180)assert.ok(skipped<groups.length);
   }
  }
 }
});
