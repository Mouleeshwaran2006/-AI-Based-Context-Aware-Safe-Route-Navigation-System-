import type { Coordinate, RouteOption } from '../../types/route';
import { levelColor, riskColor, type MapStatePayload } from './leafletHtml';

export type MapInputs = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  currentPosition?: Coordinate | null;
};

export function toMapState({
  origin,
  destination,
  routes,
  selectedRouteId,
  currentPosition,
}: MapInputs): MapStatePayload {
  return {
    origin,
    destination,
    current: currentPosition ?? null,
    selectedRouteId,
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
