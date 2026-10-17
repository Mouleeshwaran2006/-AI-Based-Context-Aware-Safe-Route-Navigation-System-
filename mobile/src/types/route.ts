export type Coordinate = {
  latitude: number;
  longitude: number;
};

export type RouteRiskLevel =
  | 'LOWER'
  | 'MODERATE'
  | 'ELEVATED'
  | 'HIGH'
  | 'UNKNOWN';

export type RouteSegment = {
  id: string;
  coordinates: Coordinate[];
  riskScore: number | null;
  riskLevel: RouteRiskLevel;
};

export type RouteOption = {
  id: string;
  name: string;
  distanceMeters: number;
  durationSeconds: number;
  safetyScore: number | null;
  riskLevel: RouteRiskLevel;
  coordinates: Coordinate[];
  encodedPolyline?: string;
  segments?: RouteSegment[];
  isRecommended?: boolean;
};

export type JourneyRequest = {
  origin: Coordinate;
  destination: Coordinate;
  mode: 'SAFEST' | 'ALL';
  departureTime?: string;
};
