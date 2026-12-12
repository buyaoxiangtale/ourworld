import {geoArea, geoAzimuthalEquidistant, geoCentroid, geoContains, geoInterpolate} from 'd3-geo';
import {ShapeUtils, Vector2} from 'three';
import type {Geometry, Polygon} from 'geojson';

type Coordinates = [lng: number, lat: number];
const centers = new WeakMap<Geometry, Coordinates>();

export function countryCenter(geometry: Geometry): Coordinates | undefined {
 const cached = centers.get(geometry);
 if (cached) return cached;
 if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return;

 const polygons: Polygon[] = geometry.type === 'Polygon' ? [geometry] :
  geometry.coordinates.map(coordinates => ({type: 'Polygon', coordinates}));
 let primaryLand: Polygon | undefined;
 let largestArea = 0;
 for (const polygon of polygons) {
  const area = geoArea(polygon);
  if (area > largestArea) {
   primaryLand = polygon;
   largestArea = area;
  }
 }
 if (!primaryLand) return;

 const centroid = geoCentroid(primaryLand);
 const center = geoContains(primaryLand, centroid) ? centroid : interiorNearCentroid(primaryLand, centroid);
 if (center) centers.set(geometry, center);
 return center;
}

function interiorNearCentroid(polygon: Polygon, [lng, lat]: Coordinates): Coordinates | undefined {
 // Center a local projection on the country so polygons crossing ±180° stay continuous.
 const projection = geoAzimuthalEquidistant().rotate([-lng, -lat]).scale(1).translate([0, 0]);
 const rings = polygon.coordinates.map(ring => ring.slice(0, -1).map(([longitude, latitude]) => {
  const [x, y] = projection([longitude, latitude])!;
  return new Vector2(x, y);
 }));
 const [outer, ...holes] = rings;
 const triangles = ShapeUtils.triangulateShape(outer, holes);
 const points = rings.flat();
 let closest: Coordinates | undefined;
 let distance = Infinity;
 for (const [a, b, c] of triangles) {
  const x = (points[a].x + points[b].x + points[c].x) / 3;
  const y = (points[a].y + points[b].y + points[c].y) / 3;
  const candidateDistance = x * x + y * y;
  if (candidateDistance >= distance) continue;
  const candidate = projection.invert!([x, y]);
  if (candidate && geoContains(polygon, candidate)) {
   closest = candidate;
   distance = candidateDistance;
  }
 }
 return closest;
}

// Keep the label near the visual midpoint without placing it in another
// country or at sea. Step slightly inland when the coastline allows it.
export function countryLabelPosition(geometry:Geometry,midpoint:Coordinates):Coordinates {
 if (geoContains(geometry,midpoint)) return midpoint;
 const inland=countryCenter(geometry);
 if (!inland) return midpoint;
 const towardLand=geoInterpolate(midpoint,inland);
 for (const fraction of [.25,.5,.75]) {
  const candidate=towardLand(fraction);
  if (!geoContains(geometry,candidate)) continue;
  const inset=towardLand(fraction+.125);
  return geoContains(geometry,inset)?inset:candidate;
 }
 return inland;
}
