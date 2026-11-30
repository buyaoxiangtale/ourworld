import assert from 'node:assert/strict';
import test from 'node:test';
import {tileViewport} from '../../packages/globe/src/tile-viewport.ts';

test('a tall regional view includes the visible southern row beyond the center neighborhood',()=>{
 const view=tileViewport({lat:32,lng:116,altitude:.20},{aspect:390/844,fov:50},6);
 assert.equal(Math.floor(view.yCenter),25);
 assert.equal(view.bottom,27);
});

test('wide views request columns on both sides of the viewport and wrap at the antimeridian',()=>{
 const view=tileViewport({lat:0,lng:179,altitude:.3},{aspect:1.5,fov:50},6);
 assert.equal(Math.floor(view.xCenter),63);
 assert.ok(view.left<62);
 assert.ok(view.right>=65);
 assert.ok(view.top>=0&&view.bottom<64);
});
