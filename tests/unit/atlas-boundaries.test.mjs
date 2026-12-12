import assert from 'node:assert/strict';
import test from 'node:test';
import {mesh} from 'topojson-client';
import {PerspectiveCamera,Vector3} from 'three';
import {geoContains} from 'd3-geo';
import detail from 'world-atlas/countries-50m.json' with {type:'json'};
import {atlas, atlasOutlines, atlasCountries, countries, mergeTerritories} from '../../packages/globe/src/atlas.ts';
import {countryCenter} from '../../packages/globe/src/country-center.ts';
import {countryFrame} from '../../packages/globe/src/country-framing.ts';

function segments({coordinates}){
 return new Set(coordinates.flatMap(line=>line.slice(1).map((point,i)=>
  [line[i].join(','),point.join(',')].sort().join('|'))));
}

test('only the Hong Kong and Macao borders with mainland China are suppressed',()=>{
 const topology=mergeTerritories(detail);
 const outlines=predicate=>mesh(topology,topology.objects.countries,predicate);
 const original=segments(outlines((a,b)=>a!==b));
 const hidden=new Set(['344','446'].flatMap(region=>{
  const border=segments(outlines((a,b)=>[a.id,b.id].includes('156')&&[a.id,b.id].includes(region)));
  assert.ok(border.size>0,`the atlas contains a shared boundary for ${region}`);
  return [...border];
 }));
 assert.deepEqual(segments(atlasOutlines(topology,'border')),new Set([...original].filter(line=>!hidden.has(line))));
 assert.deepEqual(segments(atlasOutlines(topology,'coast')),segments(outlines((a,b)=>a===b)));
 assert.deepEqual(atlasOutlines(atlas,'border'),mesh(atlas,atlas.objects.countries,(a,b)=>a!==b));
});

test('country selection coordinates stay inside the land at both atlas resolutions',()=>{
 for(const {features} of [countries,atlasCountries(mergeTerritories(detail))]){
  for(const feature of features){
   const center=countryCenter(feature.geometry);
   assert.ok(center?.every(Number.isFinite)&&geoContains(feature,center),feature.properties.name);
  }
 }
});

test('outlying territories do not pull selection coordinates away from the largest landmass',()=>{
 const france=countries.features.find(feature=>feature.id==='250');
 const usa=countries.features.find(feature=>feature.id==='840');
 const [frLng,frLat]=countryCenter(france.geometry);
 const [usLng,usLat]=countryCenter(usa.geometry);
 assert.ok(frLng>0&&frLng<5&&frLat>44&&frLat<48,'France is centered on its European mainland');
 assert.ok(usLng>-105&&usLng<-95&&usLat>37&&usLat<43,'United States is centered on its contiguous states');
});

test('country framing fits the land to the viewport, including across the date line',()=>{
 const portrait={width:390,height:844,fov:50};
 const landscape={width:844,height:390,fov:50};
 const fit=(name,viewport=portrait)=>{
  const {geometry}=countries.features.find(feature=>feature.properties.name===name);
  const {altitude}=countryFrame(geometry,viewport);
  assert.ok(Number.isFinite(altitude)&&altitude>0,name);
  return altitude;
 };
 const sizes=['Russia','China','France','Germany','Belgium','Luxembourg'].map(name=>fit(name));
 assert.deepEqual(sizes,[...sizes].sort((a,b)=>b-a));
 assert.equal(new Set(sizes).size,sizes.length,'different land extents require different zoom levels');
 assert.ok(fit('China')>fit('China',landscape),'a narrower screen needs a wider view of China');
 assert.ok(fit('Fiji')<fit('France'),'islands on both sides of ±180° fit a close view');
 assert.ok(fit('France')<fit('Japan'),'distant French territories do not force a wide view');
 assert.ok(fit('Chile')>fit('Germany'),'elongated north–south boundaries still need vertical space');
});

test('perspective camera balances opposite margins and fills the limiting dimension',()=>{
 const surfaceAltitude=.0012;
 const point=([lng,lat],altitude)=>new Vector3().setFromSphericalCoords(
  1+altitude,(90-lat)*Math.PI/180,lng*Math.PI/180);
 for(const [width,height] of [[390,680],[390,844],[844,390]]){
  for(const name of ['China','Germany','Chile','New Zealand','Fiji','Australia','Belgium','Japan']){
   const {geometry}=countries.features.find(feature=>feature.properties.name===name);
   const pose=countryFrame(geometry,{width,height,fov:50,surfaceAltitude});
   const camera=new PerspectiveCamera(50,width/height,.001,20);
   camera.position.copy(point([pose.lng,pose.lat],pose.altitude));
   camera.lookAt(0,0,0);
   camera.updateMatrixWorld();
   const parts=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
   const pixels=parts.flatMap(part=>part[0].map(vertex=>point(vertex,surfaceAltitude).project(camera)));
   const x=pixels.map(p=>p.x*width/2),y=pixels.map(p=>p.y*height/2);
   const label=`${name} at ${width}×${height}`;
   assert.ok(Math.abs(Math.max(...x)+Math.min(...x))<.5,label+' horizontal margins');
   assert.ok(Math.abs(Math.max(...y)+Math.min(...y))<.5,label+' vertical margins');
   const fill=Math.max((Math.max(...x)-Math.min(...x))/(width*.82),(Math.max(...y)-Math.min(...y))/(height*.74));
   assert.ok(Math.abs(fill-1)<.002,label+' fitted scale');
  }
 }
});

test('both atlases yield finite country views within zoom limits',()=>{
 const viewport={width:360,height:690,fov:50,minAltitude:.024,maxAltitude:7};
 for(const {features} of [countries,atlasCountries(mergeTerritories(detail))]){
  for(const {geometry,properties} of features){
   const {lat,lng,altitude}=countryFrame(geometry,viewport);
   assert.ok(Math.abs(lat)<90&&Math.abs(lng)<=180&&altitude>=.024-1e-8&&altitude<=7,properties.name);
  }
 }
});
