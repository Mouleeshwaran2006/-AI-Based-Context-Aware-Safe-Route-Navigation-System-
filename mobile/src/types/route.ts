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

export type RouteHotspot = {
  id: string;
  category: string;
  latitude: number;
  longitude: number;
  severity: number;
  distanceMeters: number;
  description: string;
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
  segments?: RouteSegment[];
  steps?: NavigationStep[];
  warnings?: string[];
  hotspots?: RouteHotspot[];
  maxSegmentRisk?: number;
  highRiskExposureMeters?: number;
  dataCoverage?: number;
  nearestPoliceMeters?: number;
  policeStationsNearRoute?: number;
  utility?: number;
  isRecommended?: boolean;
};

export type AiStatus = {
  available: boolean;
  message?: string;
  modelType?: string;
  dataProvenance?: { name?: string; kind?: string; basis?: string; verified?: boolean; warning?: string };
};

export type RoutePlan = {
  travelMode: TravelMode;
  routes: RouteOption[];
  recommendedRouteId: string | null;
  aiExplanation: string | null;
  aiStatus: AiStatus | null;
};

/** Pushed by the server during a journey (plan section 8). */
export type RouteAlternativesEvent = {
  reason: 'deviation' | 'risk_increase' | 'new_report';
  currentRiskScore: number | null;
  recommendedRouteId: string;
  aiExplanation: string;
  routes: RouteOption[];
};

export type HeatmapData = {
  id: string;
  halfLat: number;
  halfLng: number;
  cells: Array<{
    latitude: number;
    longitude: number;
    riskScore: number;
    riskLevel: RouteRiskLevel;
    hasData: boolean;
  }>;
};

export type RiskUpdateEvent = {
  riskScore: number;
  safetyScore: number;
  riskLevel: RouteRiskLevel;
  warnings: string[];
  previousRiskScore: number | null;
};

export type TravelMode = 'DRIVE' | 'WALK';

export type JourneyRequest = {
  origin: Coordinate;
  destination: Coordinate;
  mode: 'SAFEST' | 'ALL';
  travelMode?: TravelMode;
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
  source?: string;
};

export type IncidentCategory =
  | 'harassment'
  | 'poor_lighting'
  | 'unsafe_area'
  | 'suspicious_activity'
  | 'other';
