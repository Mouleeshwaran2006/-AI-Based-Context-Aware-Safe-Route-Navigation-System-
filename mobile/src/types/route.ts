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

export type FactorBreakdown = {
  incident_factor?: number;
  crowd_risk?: number;
  time_factor?: number;
  emergency_access?: number;
  lighting_level?: number;
};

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
  riskScore?: number | null;
  riskLevel: RouteRiskLevel;
  coordinates: Coordinate[];
  encodedPolyline?: string;
  factorBreakdown?: FactorBreakdown;
  recommendations?: string[];
  segments?: RouteSegment[];
  isRecommended?: boolean;
};

export type JourneyRequest = {
  origin: Coordinate;
  destination: Coordinate;
  mode?: 'SAFEST' | 'ALL';
  departureTime?: string;
  timeOfDay?: string;
};
