import type { Coordinate } from '../types/route';

const EARTH_RADIUS_M = 6371008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

export function haversineMeters(a: Coordinate, b: Coordinate): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Resample a polyline so consecutive points are about `spacingMeters` apart (used by the demo driver). */
export function resamplePath(path: Coordinate[], spacingMeters: number): Coordinate[] {
  if (path.length < 2) return path;
  const out: Coordinate[] = [path[0]];
  let carried = 0;
  for (let i = 1; i < path.length; i += 1) {
    const from = path[i - 1];
    const to = path[i];
    const length = haversineMeters(from, to);
    let offset = spacingMeters - carried;
    while (offset <= length) {
      const t = offset / length;
      out.push({
        latitude: from.latitude + (to.latitude - from.latitude) * t,
        longitude: from.longitude + (to.longitude - from.longitude) * t,
      });
      offset += spacingMeters;
    }
    carried = length - (offset - spacingMeters);
  }
  const last = path[path.length - 1];
  if (haversineMeters(out[out.length - 1], last) > 1) out.push(last);
  return out;
}

export function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
