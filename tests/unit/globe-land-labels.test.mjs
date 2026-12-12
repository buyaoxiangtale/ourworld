import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PerspectiveCamera,Vector3} from 'three';
import {geoContains} from 'd3-geo';
import atlas from 'world-atlas/countries-50m.json' with {type:'json'};
import {countries,atlasCountries,mergeTerritories} from '../../packages/globe/src/atlas.ts';
import {countryFrame} from '../../packages/globe/src/country-framing.ts';
import {labelProjection,placeCountryLabel,placeLandLabel,seaLabelPosition} from '../../packages/globe/src/label-placement.ts';
import coast from '../../packages/globe/src/city-coasts.json' with {type:'json'};

const detailed=atlasCountries(mergeTerritories(atlas));
const shape=(source,name)=>source.features.find(f=>f.properties.name===name).geometry;
const phone={width:400,height:616,fov:50,minAltitude:.024,surfaceAltitude:.0012};

test('Canada balances its borders while the globe and country both stay centered',()=>{
 for(const source of [countries,detailed])for(const view of [phone,{...phone,width:700,height:390}]){
  const geometry=shape(source,'Canada');
  const pose=countryFrame(geometry,view);
  const {width,height,fov,surfaceAltitude}=view;
  const camera=new PerspectiveCamera(fov,width/height,.001,20);
  const xyz=(lng,lat,altitude)=>new Vector3().setFromSphericalCoords(1+altitude,(90-lat)*Math.PI/180,lng*Math.PI/180);
  camera.position.copy(xyz(pose.lng,pose.lat,pose.altitude));
  camera.up.applyAxisAngle(camera.position.clone().normalize(),pose.roll);
  camera.lookAt(0,0,0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const project=([lng,lat])=>xyz(lng,lat,surfaceAltitude).project(camera);
  const center=new Vector3().project(camera);
  assert.ok(Math.hypot(center.x,center.y)<1e-8);
  const west=project([-123,49]),east=project([-95.16,49]);
  assert.ok(Math.abs(west.y-east.y)*height/2<3,'western border stays nearly horizontal');
  const label=labelProjection(pose,view);
  const text=label.project([-104,60]),rendered=project([-104,60]);
  assert.ok(Math.abs(text.x-rendered.x*width/2)<1e-6);
  assert.ok(Math.abs(text.y+rendered.y*height/2)<1e-6);
  const hit=label.invert(text.x,text.y);
  assert.ok(Math.abs(hit.lng+104)<1e-6&&Math.abs(hit.lat-60)<1e-6);
  const outline=geometry.coordinates.flat(2).map(project);
  for(const [key,size] of [['x',width],['y',height]]){
   const values=outline.map(p=>p[key]*size/2);
   assert.ok(Math.abs(Math.max(...values)+Math.min(...values))<2,'within a pixel including small offshore islands');
  }
 }
});

test('Canada spans the southwest shore of Hudson Bay at both atlas scales',()=>{
 for(const [width,height] of [[320,540],[390,600],[390,844],[700,390]]){
  const view={...phone,width,height};
  const pose=countryFrame(shape(countries,'Canada'),view);
  const {project,invert}=labelProjection(pose,view);
  for(const source of [countries,detailed]){
   const country=source.features.find(f=>f.properties.name==='Canada');
   const point=placeCountryLabel(country,pose,view,17,51,()=>undefined);
   const {x,y}=project([point.lng,point.lat]);
   const span=Math.min(width,height);
   assert.ok(Math.abs(x)<.06*span&&y>.08*span&&y<.16*span,'near the center of the mainland');
   const onLand=offset=>{
    const {lng,lat}=invert(x+offset,y);
    return geoContains(country.geometry,[lng,lat]);
   };
   assert.ok(onLand(-17)&&onLand(0)&&!onLand(17),'only the end of the name crosses the bay');
  }
 }
});

test('ordinary and high-latitude coastlines keep their north-up orientation',()=>{
 for(const name of ['Greenland','Russia','Norway','China','Australia']){
  assert.equal(countryFrame(shape(countries,name),phone).roll,0,name);
 }
});

test('country names balance land coverage and centrality at the fitted camera and after resize',()=>{
 for(const view of [phone,{...phone,width:390,height:844},{...phone,width:700,height:390}]){
  for(const [name,count] of [['Canada',3],['China',2],['Japan',2],['New Zealand',3],['Chile',2]]){
   const geometry=shape(detailed,name);
   const pose=countryFrame(shape(countries,name),view);
   const {project,invert}=labelProjection(pose,view);
   const label=placeLandLabel(geometry,pose,view,17,{width:17*count,above:10.625,below:10.625});
   const {x,y}=project([label.lng,label.lat]);
   if(name==='China')assert.ok(Math.hypot(x,y)<.01);
   assert.equal(label.fontSize,17);
   assert.ok(geoContains(geometry,[label.lng,label.lat]),name+' keeps a land anchor');
   assert.ok(Math.hypot(x,y)<.2*Math.min(view.width,view.height),name+' stays near the visual center');
   let land=0,total=0;
   for(let i=-count*label.fontSize/2;i<=count*label.fontSize/2;i+=2){
    for(let j=-label.fontSize/2;j<=label.fontSize/2;j+=2){
     const {lat,lng}=invert(x+i,y+j);
     total++;
     if(geoContains(geometry,[lng,lat]))land++;
    }
   }
   if(name!=='Chile')assert.ok(land/total>.65,name+' at '+view.width+' '+land/total);
  }
 }
});

test('broad mainland labels move inland according to the shape, independently of the camera',()=>{
 for(const view of [phone,{...phone,width:320,height:540},{...phone,width:700,height:390}]){
  const span=Math.min(view.width,view.height);
  for(const name of ['Australia','Brazil','India']){
   const pose=countryFrame(shape(countries,name),view);
   const {project}=labelProjection(pose,view);
   for(const source of [countries,detailed]){
    const geometry=shape(source,name);
    const width=name==='Australia'?68:34;
    const label=placeLandLabel(geometry,pose,view,17,{width,above:11,below:11});
    const {x,y}=project([label.lng,label.lat]);
    assert.ok(geoContains(geometry,[label.lng,label.lat]),name);
    assert.ok(Math.hypot(x,y)<.14*span,name+' stays near the middle');
    if(name==='Australia'){
     assert.ok(y<-.04*span&&Math.abs(x)<.04*span,'above the southern bay, near the central meridian');
    }else if(name==='Brazil'){
     assert.ok(x>0&&y<0,'away from the southwestern border');
    }else{
     assert.ok(x<-.04*span,'west of the eastern coastline');
    }
   }
  }
 }
});

test('a divided country can use open water between both facing coasts',()=>{
 for(const view of [phone,{...phone,width:700,height:390}]){
  for(const name of ['Malaysia','Fiji']){
   const pose=countryFrame(shape(countries,name),view);
   const {project}=labelProjection(pose,view);
   for(const source of [countries,detailed]){
    const gap=seaLabelPosition(shape(source,name),pose,view);
    assert.ok(gap,name);
    assert.ok(!source.features.some(f=>geoContains(f,[gap.lng,gap.lat])),name+' is over water');
    const {x,y}=project([gap.lng,gap.lat]);
    assert.ok(Math.hypot(x/view.width,y/view.height)<.2);
    if(name==='Malaysia'){
     assert.ok(gap.lng>106&&gap.lng<108&&gap.lat>3&&gap.lat<5,'between East and West Malaysia');
    }
   }
  }
 }
});

test('long island names fit even when all islands are at the edges of the phone',()=>{
 const view={...phone,width:320,height:540};
 const countryAt=({lng,lat})=>detailed.features.find(f=>geoContains(f,[lng,lat]));
 for(const [name,width] of [['Indian Ocean Ter.',153],['S. Geo. and the Is.',187]]){
  const country=detailed.features.find(f=>f.properties.name===name);
  const pose=countryFrame(country.geometry,view);
  const point=placeCountryLabel(country,pose,view,17,width,countryAt);
  const {x}=labelProjection(pose,view).project([point.lng,point.lat]);
  assert.ok(Math.abs(x)+width/2<=view.width/2-10,name);
  assert.equal(countryAt(point),undefined);
  assert.equal(placeCountryLabel(country,pose,view,17,width,()=>true),undefined);
 }
});

test('narrow channels, bays and distant territories keep the land placement',()=>{
 for(const name of ['New Zealand','Canada','Japan','China','France','United States of America']){
  const pose=countryFrame(shape(countries,name),phone);
  for(const source of [countries,detailed]){
   assert.equal(seaLabelPosition(shape(source,name),pose,phone),undefined,name);
  }
 }
});

test('a coastal city label clears municipal waters and an interior hole',()=>{
 const pose={lat:37.818,lng:-122.447,altitude:.024};
 const city=JSON.parse(readFileSync(new URL('../../apps/web/public/city-boundaries/san-francisco.geojson',import.meta.url))).geometry;
 const rings=coast['city-san-francisco'];
 const point=placeLandLabel(city,pose,phone,16,{width:48,above:6,below:31},{coast:rings});
 assert.ok(point.lat<37.81&&point.lat>37.71&&point.lng< -122.39&&point.lng> -122.51);
 const square=d=>[[-d,-d],[d,-d],[d,d],[-d,d],[-d,-d]];
 const donut={type:'Polygon',coordinates:[square(.3),square(.06)]};
 const label=placeLandLabel(donut,{...pose,lng:0,lat:0},phone,16,{width:44,above:12,below:12});
 assert.ok(Math.abs(label.lat)>.06&&Math.abs(label.lat)<.3);
});

test('a thin strip keeps a full-sized single line even when the ends extend over water',()=>{
 const geometry={type:'Polygon',coordinates:[[[-.02,-.2],[.02,-.2],[.02,.2],[-.02,.2],[-.02,-.2]]]};
 const label=placeLandLabel(geometry,{lat:0,lng:0,altitude:.024},phone,17,
  {width:34,above:11,below:11});
 assert.equal(label.fontSize,17);
 assert.equal(label.lng,0);
 assert.equal(label.lat,0);
});
