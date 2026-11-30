import assert from 'node:assert/strict';
import test from 'node:test';
import {PbfWriter} from 'pbf';
import {decodeCityTile} from '../../packages/globe/src/city-tile.ts';

function parkTile(parks,withOcean=false,layerName='park'){
 const writer=new PbfWriter();
 writer.writeMessage(3,(_,layer)=>{
  layer.writeStringField(1,layerName);
  for(const [index,[,,,x=512]] of parks.entries()){
   const tags=[0,3*index,1,3*index+1,2,3*index+2];
   layer.writeMessage(2,(_,feature)=>{
    feature.writePackedVarint(2,tags);
    feature.writeVarintField(3,1);
    feature.writePackedVarint(4,[9,x*2,1024]);
   },null);
   layer.writeMessage(2,(_,feature)=>{
    feature.writePackedVarint(2,tags);
    feature.writeVarintField(3,3);
    feature.writePackedVarint(4,[9,x*2,1024,26,1024,0,0,1024,1023,0,15]);
   },null);
  }
  for(const key of ['class','name','name:en'])layer.writeStringField(3,key);
  for(const [kind,name,english] of parks)
   for(const value of [kind,name,english])layer.writeMessage(4,(label,field)=>field.writeStringField(1,label),value);
  layer.writeVarintField(5,4096);
  layer.writeVarintField(15,2);
 },null);
 if(withOcean)writer.writeMessage(3,(_,layer)=>{
  layer.writeStringField(1,'water');
  layer.writeMessage(2,(_,feature)=>{
   feature.writePackedVarint(2,[0,0]);
   feature.writeVarintField(3,3);
   // The ocean covers the right half. Its optional inner ring is an island.
   const ring=[9,4096,0,26,4096,0,0,8192,4095,0,15];
   if(withOcean==='island')ring.push(9,1504,7591,26,0,2000,2200,0,0,1999,15);
   feature.writePackedVarint(4,ring);
  },null);
  layer.writeStringField(3,'class');
  layer.writeMessage(4,(_,field)=>field.writeStringField(1,'ocean'),null);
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

test('water geometry filters offshore reserves without marine names or classes',()=>{
 const land=['nature_reserve','Foreshore Park','Foreshore Park',1700];
 const offshore=['nature_reserve','Harbour Restricted Zone','Harbour Restricted Zone',2200];
 const decode=(features,withOcean)=>decodeCityTile(parkTile(features,withOcean),{x:471,y:307,z:9},100);
 const withoutMask=decode([land,offshore],false);
 const mapped=decode([land,offshore],true);
 assert.equal(withoutMask.labels.length,2);
 assert.deepEqual(mapped.labels.map(label=>label.zh),[land[1]]);
 assert.deepEqual(mapped.geometry.parks,decode([land],true).geometry.parks);
 assert.ok(mapped.geometry.parks.length>0);
 assert.equal(mapped.geometry.coastalWater.length,0,'ocean polygons do not draw a tile-shaped sea overlay');
 const island=['nature_reserve','Island Forest Park','Island Forest Park',3000];
 const islandTile=decode([land,island,offshore],'island');
 assert.deepEqual(islandTile.labels.map(label=>label.zh),[land[1],island[1]]);
 assert.deepEqual(islandTile.geometry.parks,decode([land,island],'island').geometry.parks);
});


test('regional and local boundaries are available at the corresponding tile levels',()=>{
 const writer=new PbfWriter();
 const boundaries=[[2,0,0],[3,0,0],[4,0,0],[5,0,0],[6,0,0],[4,1,0],[6,0,1]];
 writer.writeMessage(3,(_,layer)=>{
  layer.writeStringField(1,'boundary');
  for(const [index] of boundaries.entries()){
   layer.writeMessage(2,(_,feature)=>{
    feature.writePackedVarint(2,[0,3*index,1,3*index+1,2,3*index+2]);
    feature.writeVarintField(3,2);
    feature.writePackedVarint(4,[9,1024,1024,10,1024,512]);
   },null);
  }
  for(const key of ['admin_level','maritime','disputed'])layer.writeStringField(3,key);
  for(const properties of boundaries)
   for(const value of properties)layer.writeMessage(4,(number,field)=>field.writeVarintField(5,number),value);
  layer.writeVarintField(5,4096);
  layer.writeVarintField(15,2);
 },null);
 const bytes=writer.finish().buffer;
 const regional=decodeCityTile(bytes,{x:57,y:24,z:6},100);
 const local=decodeCityTile(bytes,{x:113,y:50,z:7},100);
 assert.equal(regional.geometry.boundaries.length,12);
 assert.equal(regional.geometry.localBoundaries.length,0);
 assert.equal(local.geometry.boundaries.length,12);
 assert.equal(local.geometry.localBoundaries.length,12);
});


test('land fills stop at the unbuffered tile edge without removing the in-tile area',()=>{
 const tile={x:853,y:405,z:10};
 const east=(tile.x+1)/2**tile.z*360-180;
 for(const [name,kind,output] of [['landuse','residential','urban'],['park','nature_reserve','parks']]){
  const bytes=parkTile([[kind,'Buffered area','Buffered area',3800]],false,name);
  const geometry=decodeCityTile(bytes,tile,100).geometry[output];
  const longitudes=[];
  for(let i=0;i<geometry.length;i+=3)longitudes.push(Math.atan2(geometry[i],geometry[i+2])*180/Math.PI);
  assert.ok(longitudes.length>0,`${output} retains its visible fill`);
  assert.ok(Math.min(...longitudes)<east-.01);
  assert.ok(Math.abs(Math.max(...longitudes)-east)<.00001,`${output} reaches the boundary without overlapping the next tile`);
 }
});
