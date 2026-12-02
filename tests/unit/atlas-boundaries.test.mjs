import assert from 'node:assert/strict';
import test from 'node:test';
import {mesh} from 'topojson-client';
import detail from 'world-atlas/countries-50m.json' with {type:'json'};
import {atlas, atlasOutlines, mergeTerritories} from '../../packages/globe/src/atlas.ts';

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
