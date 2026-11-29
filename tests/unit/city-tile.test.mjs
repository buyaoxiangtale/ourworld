import assert from 'node:assert/strict';
import test from 'node:test';
import {PbfWriter} from 'pbf';
import {decodeCityTile} from '../../packages/globe/src/city-tile.ts';

function parkTile(parks){
 const writer=new PbfWriter();
 writer.writeMessage(3,(_,layer)=>{
  layer.writeStringField(1,'park');
  for(const [index] of parks.entries()){
   const tags=[0,3*index,1,3*index+1,2,3*index+2];
   layer.writeMessage(2,(_,feature)=>{
    feature.writePackedVarint(2,tags);
    feature.writeVarintField(3,1);
    feature.writePackedVarint(4,[9,1024,1024]);
   },null);
   layer.writeMessage(2,(_,feature)=>{
    feature.writePackedVarint(2,tags);
    feature.writeVarintField(3,3);
    feature.writePackedVarint(4,[9,1024,1024,26,1024,0,0,1024,1023,0,15]);
   },null);
  }
  for(const key of ['class','name','name:en'])layer.writeStringField(3,key);
  for(const park of parks)for(const value of park)layer.writeMessage(4,(label,field)=>field.writeStringField(1,label),value);
  layer.writeVarintField(5,4096);
  layer.writeVarintField(15,2);
 },null);
 return writer.finish().buffer;
}

test('the park layer keeps land parks and drops marine labels and fills',()=>{
 const land=['nature_reserve','海上云台山国家森林公园','Yuntai Mountain National Forest Park'];
 const parks=[land,
  ['nature_reserve','山东日照国家级海洋公园',''],
  ['nature_reserve','日照市前三岛海洋自然保护区',''],
  ['nature_reserve','Cape Reserve','Cape Marine Nature Reserve'],
  ['marine_protected_area','',''],
 ];
 const decode=features=>decodeCityTile(parkTile(features),{x:853,y:405,z:10},100);
 const landOnly=decode([land]);
 const mixed=decode(parks);
 assert.ok(landOnly.geometry.parks.length>0);
 assert.deepEqual(mixed.geometry.parks,landOnly.geometry.parks);
 assert.deepEqual(mixed.labels.map(label=>label.zh),[land[1]]);
});
