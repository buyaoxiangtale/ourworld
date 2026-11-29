import { geoDistance, geoInterpolate } from 'd3-geo';
import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { atlasOutlines } from './atlas';
import { theme } from './theme';

function outlinePositions(lines:ReturnType<typeof atlasOutlines>['coordinates'],radius:number){
  const positions:number[]=[];
  const toPoint=([lng,lat]:number[])=>{
    const latitude=lat*Math.PI/180,longitude=lng*Math.PI/180;
    return [radius*Math.cos(latitude)*Math.sin(longitude),radius*Math.sin(latitude),radius*Math.cos(latitude)*Math.cos(longitude)];
  };
  for(const line of lines){
    if(line.length<2)continue;
    let last=toPoint(line[0]);
    for(let i=1;i<line.length;i++){
      // Follow the sphere across long segments and the antimeridian.
      const start=line[i-1] as [number,number],end=line[i] as [number,number];
      const steps=Math.ceil(geoDistance(start,end)/(4*Math.PI/180));
      if(steps<=1){
        const next=toPoint(end);
        positions.push(...last,...next);
        last=next;
        continue;
      }
      const segment=geoInterpolate(start,end);
      for(let j=1;j<=steps;j++){
        const next=toPoint(segment(j/steps));
        positions.push(...last,...next);
        last=next;
      }
    }
  }
  return positions;
}

export function createMapOutlines(topology:Parameters<typeof atlasOutlines>[0],radius:number,overview:boolean){
  const coast=outlinePositions(atlasOutlines(topology,'coast').coordinates,radius);
  const borders=outlinePositions(atlasOutlines(topology,'border').coordinates,radius);
  const coastline=new LineSegments(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(coast,3)),
    new LineBasicMaterial({color:theme.mapRiver,opacity:.34,transparent:true,depthWrite:false}));
  // A screen-space stroke retains its width on high-density screens and at minimum zoom.
  const boundary=overview
    ?new LineSegments2(new LineSegmentsGeometry().setPositions(borders),
      new LineMaterial({color:theme.mapCountryBorder,linewidth:1.25,opacity:.92,transparent:true,depthWrite:false,alphaToCoverage:true}))
    :new LineSegments(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(borders,3)),
      new LineBasicMaterial({color:theme.mapCountryBorder,opacity:.76,transparent:true,depthWrite:false}));
  coastline.renderOrder=1;
  boundary.renderOrder=2;
  const outlines=new Group();
  outlines.add(coastline,boundary);
  return outlines;
}
