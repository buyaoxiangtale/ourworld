import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ageAt,MINIMUM_AGE} from '../../packages/contracts/dist/index.js';

test('UTC birthday, year boundary and leap days',()=>{
 assert.equal(MINIMUM_AGE,18);
 assert.equal(ageAt('2008-12-12',new Date('2026-12-11T23:59:59Z')),17);
 assert.equal(ageAt('2008-12-12',new Date('2026-12-12T00:00:00Z')),18);
 assert.equal(ageAt('2008-02-29',new Date('2026-02-28T12:00:00Z')),17);
 assert.equal(ageAt('2008-02-29',new Date('2026-03-01T00:00:00Z')),18);
 assert.equal(ageAt('1900-01-01',new Date('2026-01-01T00:00:00Z')),126);
 for(const bad of ['2001-02-29','2000-2-03','0000-01-01','2026-12-13','2026-01-01T00:00:00Z','']){
  assert.equal(ageAt(bad,new Date('2026-12-12T00:00:00Z')),null);
 }
});
