import React from 'react';
import type { Coordinate, RouteOption } from '../../types/route';

export type RouteMapProps = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  onRouteSelect: (routeId: string) => void;
};

declare const RouteMap: React.ComponentType<RouteMapProps>;
export default RouteMap;
