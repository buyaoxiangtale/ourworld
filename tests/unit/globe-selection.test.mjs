import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {geoContains,geoDistance} from 'd3-geo';
import detail from 'world-atlas/countries-50m.json' with {type:'json'};
import {countries,atlasCountries,mergeTerritories} from '../../packages/globe/src/atlas.ts';
import {countryLabelPosition} from '../../packages/globe/src/country-center.ts';
import {countryFrame} from '../../packages/globe/src/country-framing.ts';
import {surfaceGeometry,outlinePositions} from '../../packages/globe/src/surface-geometry.ts';

const detailed=atlasCountries(mergeTerritories(detail));
const country=(source,name)=>source.features.find(f=>f.properties.name===name).geometry;

test('names stay centered on land, including when a fitted island group centers over water',()=>{
 for(const name of ['China','Japan','Chile','New Zealand','Indonesia','Canada']){
  const geometry=country(countries,name);
  const {lng,lat}=countryFrame(geometry,{width:360,height:620,fov:50});
  for(const land of [geometry,country(detailed,name)]){
   const midpoint=[lng,lat];
   const label=countryLabelPosition(land,midpoint);
   assert.ok(geoContains(land,label),name);
   if(geoContains(land,midpoint))assert.deepEqual(label,midpoint);
   if(name==='New Zealand')assert.ok(geoDistance(label,midpoint)<.03,'stay near the middle of both islands');
  }
 }
});

const radius=100.12;
function checkEdges(geometry,name){
 const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
 const fill=surfaceGeometry(polygons,radius);
 const line=outlinePositions(polygons.flat(),radius);
 const vertices=fill.attributes.position.array;
 const indices=fill.index.array;
 assert.ok(indices.length&&vertices.every(Number.isFinite),name);
 // Interior mesh edges occur twice. The remaining edges must match the stroke
 // exactly in 3D, independent of orientation, camera angle and zoom.
 const edges=new Set();
 const toggle=(a,b)=>{
  const key=a<b?a+'/'+b:b+'/'+a;
  if(!edges.delete(key))edges.add(key);
 };
 const point=(array,i)=>array.subarray(i,i+3).join(',');
 for(let i=0;i<line.length;i+=6)toggle(point(line,i),point(line,i+3));
 const keys=Array.from({length:vertices.length/3},(_,i)=>point(vertices,3*i));
 for(let i=0;i<indices.length;i+=3){
  const a=keys[indices[i]],b=keys[indices[i+1]],c=keys[indices[i+2]];
  toggle(a,b);toggle(b,c);toggle(c,a);
 }
 assert.equal(edges.size,0,name);
}

test('country fills share every outline segment at both map resolutions',()=>{
 for(const name of ['China','France','South Africa','Japan','Russia','Antarctica','Fiji']){
  for(const source of [countries,detailed])checkEdges(country(source,name),name);
 }
 checkEdges(country(detailed,'Singapore'),'Singapore');
});

test('city fills match boundaries with islands and holes',()=>{
 for(const city of ['shanghai','tokyo','amsterdam']){
  const source=new URL('../../apps/web/public/city-boundaries/'+city+'.geojson',import.meta.url);
  checkEdges(JSON.parse(readFileSync(source,'utf8')).geometry,city);
 }
});

test('a crossed ring is split at the intersection instead of dropping one lobe',()=>{
 const fill=surfaceGeometry([[[[-1,-1],[1,1],[-1,1],[1,-1],[-1,-1]]]],radius);
 assert.equal(fill.index.count,6);
 assert.equal(fill.attributes.position.count,5);
});
