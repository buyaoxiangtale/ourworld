import source from 'world-atlas/countries-50m.json';
import { atlasCountries, mergeTerritories } from './atlas';
import { createMapOutlines } from './map-outlines';

export function createMapDetail(radius:number) {
  const topology=mergeTerritories(source);
  return {outlines:createMapOutlines(topology,radius,false),countries:atlasCountries(topology)};
}
