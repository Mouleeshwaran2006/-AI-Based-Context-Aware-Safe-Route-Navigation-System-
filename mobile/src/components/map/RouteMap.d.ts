import type React from 'react';
import type { Coordinate, HeatmapData, RouteOption } from '../../types/route';

export type RouteMapProps = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  onRouteSelect: (routeId: string) => void;
  currentPosition?: Coordinate | null;
  heatmap?: HeatmapData | null;
};

declare const RouteMap: React.ComponentType<RouteMapProps>;
export default RouteMap;
