import {geoArea, geoCentroid, geoDistance} from 'd3-geo';
import type {Geometry, Polygon} from 'geojson';

const radians = Math.PI / 180;

export function countryFitAltitude(geometry: Geometry, center: [lng: number, lat: number],
 {width, height, fov}: {width: number; height: number; fov: number}) {
 if (width <= 0 || height <= 0 || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return;

 const polygons: Polygon[] = geometry.type === 'Polygon' ? [geometry] :
  geometry.coordinates.map(coordinates => ({type: 'Polygon', coordinates}));
 const ranked = polygons.map(polygon => ({polygon, area: geoArea(polygon)})).sort((a,b) => b.area - a.area);
 const largest = ranked[0];
 if (!largest?.area) return;

 // Frame the main landmass and substantial nearby islands. Remote territories
 // should not pull the camera far away from the country label.
 const islandRange = Math.min(36 * radians, 2.8 * Math.sqrt(largest.area / Math.PI) + 12 * radians);
 const [longitude, latitude] = center.map(value => value * radians);
 const sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
 const tanHalfFov = Math.tan(fov * radians / 2);
 const xLimit = .82 * tanHalfFov * width / height;
 const yLimit = .74 * tanHalfFov;
 let distance = 1;
 for (const part of ranked) {
  if (part !== largest && (part.area < largest.area * .015 || geoDistance(center, geoCentroid(part.polygon)) > islandRange)) continue;
  for (const [lng, lat] of part.polygon.coordinates[0]) {
   const deltaLng = lng * radians - longitude;
   const sinPoint = Math.sin(lat * radians), cosPoint = Math.cos(lat * radians);
   const along = cosPoint * Math.cos(deltaLng);
   const east = cosPoint * Math.sin(deltaLng);
   const north = cosLat * sinPoint - sinLat * along;
   const depth = sinLat * sinPoint + cosLat * along;
   // Camera-space projection gives the screen fit, including across ±180°.
   // The horizon constraint keeps points on the near side of the globe.
   distance = Math.max(distance, depth + Math.max(Math.abs(east) / xLimit, Math.abs(north) / yLimit),
    depth > 0 ? 1 / depth : Infinity);
  }
 }
 return distance - 1;
}
