import { horizonLimit, outlineBatches, outlinePositions, surfaceGeometry } from './surface-geometry';
import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, type MeshBasicMaterial, type Vector3 } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { atlasOutlines } from './atlas';
import { theme } from './theme';

export function createMapOutlines(topology:Parameters<typeof atlasOutlines>[0],radius:number,detail=false){
  const group=new Group();
  const coastMaterial=new LineBasicMaterial({color:theme.mapRiver,opacity:.34,transparent:true,depthWrite:false});
  const borderMaterial=new LineMaterial({color:theme.mapCountryBorder,linewidth:.8,opacity:.97,transparent:true,depthWrite:false,alphaToCoverage:true});
  borderMaterial.visible=false;
  const batches=(kind:'coast'|'border')=>{
    const positions=outlinePositions(atlasOutlines(topology,kind).coordinates,radius);
    return detail?outlineBatches(positions,radius):[positions];
  };
  const lines=[
    ...batches('coast').map(points=>new LineSegments(
      new BufferGeometry().setAttribute('position',new Float32BufferAttribute(points,3)),coastMaterial)),
    ...batches('border').map(points=>new LineSegments2(new LineSegmentsGeometry().setPositions(points),borderMaterial)),
  ];
  for(const line of lines){
    line.renderOrder=line.material===coastMaterial?1:5;
    line.raycast=()=>{};
    if(!line.geometry.boundingSphere)line.geometry.computeBoundingSphere();
    group.add(line);
  }
  return {
    group,
    updateVisibility(camera:Vector3){
      const distance=camera.length();
      const limit=horizonLimit(distance,radius);
      for(const line of lines){
        const sphere=line.geometry.boundingSphere!;
        line.visible=camera.dot(sphere.center)+distance*sphere.radius>=limit;
      }
    },
    setBorderOpacity(opacity:number){
      borderMaterial.visible=opacity>0;
      borderMaterial.opacity=.97*opacity;
    },
  };
}

export function createCityOutline(rings:number[][][],radius:number){
  const outline=new LineSegments2(new LineSegmentsGeometry().setPositions(outlinePositions(rings,radius)),
    new LineMaterial({color:theme.mapBoundary,linewidth:2.4,transparent:true,depthWrite:false,alphaToCoverage:true}));
  outline.renderOrder=6;
  return outline;
}

export function createAreaFill(polygons:number[][][][],radius:number,material:MeshBasicMaterial){
  return new Mesh(surfaceGeometry(polygons,radius),material);
}
