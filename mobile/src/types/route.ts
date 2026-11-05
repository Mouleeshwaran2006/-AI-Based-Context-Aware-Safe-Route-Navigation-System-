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

export type NavigationStep = {
  instruction: string;
  maneuver: string; // "turn-left" | "turn-right" | "straight" | "depart"
  roadName: string;
  distanceMeters: number;
  durationSeconds: number;
  startLocation: Coordinate;
  endLocation: Coordinate;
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
  steps?: NavigationStep[];
  warnings?: string[];
  utility?: number;
  isRecommended?: boolean;
};

export type JourneyRequest = {
  origin: Coordinate;
  destination: Coordinate;
  mode: 'SAFEST' | 'ALL';
  departureTime?: string;
};

export type RoadSafetyFeedback = {
  _id?: string;
  journeyId?: string;
  roadName: string;
  turnIndex: number;
  maneuver: string;
  safetyScore: number; // 1 to 5
  safetyLevel: 'safe' | 'moderate' | 'unsafe';
  lighting: 'well_lit' | 'dim' | 'dark' | 'unknown';
  roadCondition: 'good' | 'moderate' | 'poor' | 'under_construction';
  crowdLevel: 'crowded' | 'moderate' | 'isolated';
  tags?: string[];
  comment?: string;
  mediaUri?: string | null;
  photos?: string[];
  location: Coordinate;
  reportedAt?: string;
};

export type HistoricalIncident = {
  _id: string;
  category: string;
  description: string;
  location: {
    type: string;
    coordinates: [number, number]; // [lng, lat]
  };
  occurredAt: string;
  verificationStatus: string;
  status: string;
};
