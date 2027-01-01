import type { Coordinate, HeatmapData, RouteOption } from '../../types/route';
import type { RoutePhoto } from '../../services/photos';
import { levelColor, riskColor, type MapStatePayload } from './leafletHtml';

export type MapInputs = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  currentPosition?: Coordinate | null;
  heatmap?: HeatmapData | null;
  photos?: RoutePhoto[];
};

export function toMapState({
  origin,
  destination,
  routes,
  selectedRouteId,
  currentPosition,
  heatmap,
  photos,
}: MapInputs): MapStatePayload {
  return {
    origin,
    destination,
    current: currentPosition ?? null,
    selectedRouteId,
    photos: photos && photos.length
      ? {
          key: photos.map((p) => p._id).join(','),
          items: photos.map((p) => ({ id: p._id, latitude: p.location.latitude, longitude: p.location.longitude })),
        }
      : null,
    heat: heatmap
      ? {
          id: heatmap.id,
          halfLat: heatmap.halfLat,
          halfLng: heatmap.halfLng,
          cells: heatmap.cells
            .filter((cell) => cell.hasData)
            .map((cell) => ({ latitude: cell.latitude, longitude: cell.longitude, color: levelColor(cell.riskLevel) })),
        }
      : null,
    routes: routes
      .filter((route) => route.coordinates.length >= 2)
      .map((route) => ({
        id: route.id,
        color: riskColor(route.safetyScore),
        coordinates: route.coordinates,
        segments: (route.segments ?? []).map((segment) => ({
          color: levelColor(segment.riskLevel),
          coordinates: segment.coordinates,
        })),
      })),
  };
}
