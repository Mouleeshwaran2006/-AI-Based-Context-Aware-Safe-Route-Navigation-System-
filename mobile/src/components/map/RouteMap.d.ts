import type React from 'react';
import type { Coordinate, HeatmapData, RouteOption } from '../../types/route';
import type { RoutePhoto } from '../../services/photos';

export type RouteMapProps = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  onRouteSelect: (routeId: string) => void;
  currentPosition?: Coordinate | null;
  heatmap?: HeatmapData | null;
  photos?: RoutePhoto[];
  onPhotoSelect?: (photoId: string) => void;
};

declare const RouteMap: React.ComponentType<RouteMapProps>;
export default RouteMap;
