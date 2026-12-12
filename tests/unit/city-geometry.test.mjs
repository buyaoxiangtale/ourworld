import assert from 'node:assert/strict';
import test from 'node:test';
import {cityContains} from '../../packages/contracts/src/city-geometry.ts';

const mainland=[[0,0],[6,0],[6,6],[0,6],[0,0]];
const lake=[[2,2],[4,2],[4,4],[2,4],[2,2]];

test('city membership respects interior holes regardless of boundary winding',()=>{
 for(const outer of [mainland,mainland.toReversed()]){
  const city={type:'Polygon',coordinates:[outer,lake]};
  assert.equal(cityContains(city,1,1),true);
  assert.equal(cityContains(city,3,3),false);
  assert.equal(cityContains(city,7,1),false);
 }
});

test('a city includes its islands but not the space between them',()=>{
 const island=[[10,0],[12,0],[12,2],[10,2],[10,0]];
 const city={type:'MultiPolygon',coordinates:[[mainland],[island]]};
 assert.equal(cityContains(city,11,1),true);
 assert.equal(cityContains(city,8,1),false);
});
