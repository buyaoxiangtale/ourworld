import { geoDistance, geoInterpolate } from 'd3-geo';
import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, ShapeUtils, Vector2, type MeshBasicMaterial } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { atlasOutlines } from './atlas';
import { theme } from './theme';

function sphericalPoint([lng,lat]:number[],radius:number){
    const latitude=lat*Math.PI/180,longitude=lng*Math.PI/180;
    return [radius*Math.cos(latitude)*Math.sin(longitude),radius*Math.sin(latitude),radius*Math.cos(latitude)*Math.cos(longitude)];
}

function outlinePositions(lines:ReturnType<typeof atlasOutlines>['coordinates'],radius:number){
  const positions:number[]=[];
  const toPoint=(point:number[])=>sphericalPoint(point,radius);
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

export function createMapOutlines(topology:Parameters<typeof atlasOutlines>[0],radius:number){
  const coast=outlinePositions(atlasOutlines(topology,'coast').coordinates,radius);
  const borders=outlinePositions(atlasOutlines(topology,'border').coordinates,radius);
  const coastline=new LineSegments(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(coast,3)),
    new LineBasicMaterial({color:theme.mapRiver,opacity:.34,transparent:true,depthWrite:false}));
  // Keep the same screen-space stroke when switching between atlas resolutions.
  const boundary=new LineSegments2(new LineSegmentsGeometry().setPositions(borders),
    new LineMaterial({color:theme.mapCountryBorder,linewidth:.8,opacity:.97,transparent:true,depthWrite:false,alphaToCoverage:true}));
  coastline.renderOrder=1;
  boundary.renderOrder=5;
  boundary.visible=false;
  const outlines=new Group();
  outlines.add(coastline,boundary);
  return {
    group:outlines,
    setBorderOpacity(opacity:number){
      boundary.visible=opacity>0;
      boundary.material.opacity=.97*opacity;
    },
  };
}

export function createCityOutline(rings:number[][][],radius:number){
  const outline=new LineSegments2(new LineSegmentsGeometry().setPositions(outlinePositions(rings,radius)),
    new LineMaterial({color:theme.mapBoundary,linewidth:2.4,transparent:true,depthWrite:false,alphaToCoverage:true}));
  outline.renderOrder=6;
  return outline;
}

export function createCityFill(polygons:number[][][][],radius:number,material:MeshBasicMaterial){
  const positions:number[]=[],indices:number[]=[];
  for(const [ring,...innerRings] of polygons){
    if(!ring||ring.length<4)continue;
    const points=(coordinates:number[][])=>coordinates.slice(0,-1).map(([lng,lat])=>new Vector2(lng,lat));
    const outer=points(ring),holes=innerRings.map(points);
    const offset=positions.length/3;
    for(const triangle of ShapeUtils.triangulateShape(outer,holes))
      for(const index of triangle)indices.push(offset+index);
    // Each bundled polygon spans less than three degrees. At the overlay's
    // radius its triangles sit above the globe without further tessellation.
    for(const {x,y} of [outer,...holes].flat())positions.push(...sphericalPoint([x,y],radius));
  }
  const geometry=new BufferGeometry().setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  return new Mesh(geometry,material);
}
