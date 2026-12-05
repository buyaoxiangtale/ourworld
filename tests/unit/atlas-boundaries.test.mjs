import assert from 'node:assert/strict';
import test from 'node:test';
import {mesh} from 'topojson-client';
import {geoContains} from 'd3-geo';
import detail from 'world-atlas/countries-50m.json' with {type:'json'};
import {atlas, atlasOutlines, atlasCountries, countries, mergeTerritories} from '../../packages/globe/src/atlas.ts';
import {countryCenter} from '../../packages/globe/src/country-center.ts';
import {countryFitAltitude} from '../../packages/globe/src/country-framing.ts';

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

test('country label centers stay inside the land at both atlas resolutions',()=>{
 for(const {features} of [countries,atlasCountries(mergeTerritories(detail))]){
  for(const feature of features){
   const center=countryCenter(feature.geometry);
   assert.ok(center?.every(Number.isFinite)&&geoContains(feature,center),feature.properties.name);
  }
 }
});

test('outlying territories do not pull country labels away from the largest landmass',()=>{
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
  const altitude=countryFitAltitude(geometry,countryCenter(geometry),viewport);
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
