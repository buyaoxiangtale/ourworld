import source from 'world-atlas/countries-50m.json';
import { atlasCountries, mergeTerritories } from './atlas';
import { createMapOutlines } from './map-outlines';
import {geoEquirectangular,geoPath} from 'd3-geo';
import {CanvasTexture} from 'three';

export function createMapDetail(radius:number) {
  const topology=mergeTerritories(source);
  const countries=atlasCountries(topology);
  return {outlines:createMapOutlines(topology,radius),countries};
}

export function createLandMask(countries:ReturnType<typeof atlasCountries>){
  const canvas=document.createElement('canvas');
  canvas.width=2048;
  canvas.height=1024;
  const context=canvas.getContext('2d');
  if(!context)return;
  const projection=geoEquirectangular()
    .scale(canvas.width/(2*Math.PI)).translate([canvas.width/2,canvas.height/2]);
  context.beginPath();
  geoPath(projection,context)(countries);
  context.fill();
  return new CanvasTexture(canvas);
}
