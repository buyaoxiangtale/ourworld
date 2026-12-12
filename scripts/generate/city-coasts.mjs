// Keep the local coastlines used for label placement without shipping the global
// 10m atlas to the globe. Rebuild when the city boundary index changes.
import {writeFileSync} from 'node:fs';
import {geoIdentity,geoStream} from 'd3-geo';
import {feature} from 'topojson-client';
import atlas from 'world-atlas/land-10m.json' with {type:'json'};
import cities from '../../apps/web/src/features/explore/city-boundary-index.json' with {type:'json'};

const land=feature(atlas,atlas.objects.land);
const coasts={};
for(const [id,city] of Object.entries(cities)){
 const [w,s,e,n]=city.camera??[city.west,city.south,city.east,city.north];
 const box=[[w-.01,s-.01],[e+.01,n+.01]];
 const rings=[];
 let ring;
 geoStream(land,geoIdentity().clipExtent(box).stream({
  polygonStart(){},polygonEnd(){},
  lineStart(){ring=[];},lineEnd(){if(ring.length>=3)rings.push(ring);},
  point(x,y){ring.push([+x.toFixed(5),+y.toFixed(5)]);},
 }));
 if(!rings.length||rings.length===1&&rings[0].length===4)continue;
 coasts[id]=rings;
}
writeFileSync(new URL('../../packages/globe/src/city-coasts.json',import.meta.url),JSON.stringify(coasts)+'\n');
