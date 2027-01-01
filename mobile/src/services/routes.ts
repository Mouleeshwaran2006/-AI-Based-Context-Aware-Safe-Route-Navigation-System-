import api from './api';
import type {
  AiStatus,
  Coordinate,
  HistoricalIncident,
  JourneyRequest,
  RoadSafetyFeedback,
  RouteOption,
  RoutePlan,
  IncidentCategory,
  HeatmapData,
} from '../types/route';

type GeocodeResponse = {
  success: boolean;
  formattedAddress: string;
  coordinate: Coordinate;
};

type RouteResponse = {
  success: boolean;
  routes: Array<RouteOption & { encodedPolyline?: string }>;
  recommendedRouteId?: string;
  aiExplanation?: string;
  aiStatus?: AiStatus;
};

type FeedbackResponse = {
  success: boolean;
  message: string;
  feedback: RoadSafetyFeedback;
};

type HistoricalFeedbackResponse = {
  success: boolean;
  count: number;
  reports: RoadSafetyFeedback[];
};

type HistoricalIncidentsResponse = {
  success: boolean;
  count: number;
  incidents: HistoricalIncident[];
};

export function decodePolyline(encoded: string): Coordinate[] {
  const coordinates: Coordinate[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte: number;

    do {
      if (index >= encoded.length) {
        break;
      }
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    latitude += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) {
        break;
      }
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    longitude += result & 1 ? ~(result >> 1) : result >> 1;
    coordinates.push({
      latitude: latitude / 1e5,
      longitude: longitude / 1e5,
    });
  }

  return coordinates;
}

export async function searchDestination(
  address: string,
  token?: string,
): Promise<GeocodeResponse> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await api.get<GeocodeResponse>('/routes/geocode', {
    params: { address },
    headers,
  });
  return response.data;
}

export function withCoordinates(
  routes: RouteResponse['routes'],
  recommendedRouteId?: string | null,
): RouteOption[] {
  return routes.map((route) => {
    let coordinates = route.coordinates;
    if (!coordinates || coordinates.length < 2) {
      coordinates = route.encodedPolyline ? decodePolyline(route.encodedPolyline) : [];
    }
    return {
      ...route,
      coordinates,
      isRecommended: route.id === recommendedRouteId,
    };
  });
}

export async function calculateRoutes(
  request: JourneyRequest,
  token?: string,
): Promise<RoutePlan> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await api.post<RouteResponse>(
    '/routes',
    {
      source: request.origin,
      destination: request.destination,
      travelMode: request.travelMode ?? 'DRIVE',
      ...(request.departureTime ? { departureTime: request.departureTime } : {}),
    },
    { headers },
  );

  const recommended = response.data.recommendedRouteId ?? null;
  return {
    travelMode: request.travelMode ?? 'DRIVE',
    routes: withCoordinates(response.data.routes, recommended),
    recommendedRouteId: recommended,
    aiExplanation: response.data.aiExplanation ?? null,
    aiStatus: response.data.aiStatus ?? null,
  };
}

/**
 * Submits safety feedback for a road/turn immediately to the database.
 */
export async function submitRoadSafetyFeedback(
  feedback: Partial<RoadSafetyFeedback>,
  token?: string,
): Promise<FeedbackResponse> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await api.post<FeedbackResponse>('/reports', feedback, { headers });
  return response.data;
}

/**
 * Retrieves historical road safety crowd feedback.
 */
export async function getHistoricalFeedback(params: {
  roadName?: string;
  limit?: number;
} = {}): Promise<RoadSafetyFeedback[]> {
  const response = await api.get<HistoricalFeedbackResponse>('/reports', {
    params,
  });
  return response.data.reports || [];
}

/**
 * Retrieves historical safety incidents recorded in the area.
 */
export async function getHistoricalIncidents(params: {
  category?: string;
  status?: string;
  limit?: number;
} = {}): Promise<HistoricalIncident[]> {
  const response = await api.get<HistoricalIncidentsResponse>(
    '/incidents/historical',
    { params },
  );
  return response.data.incidents || [];
}

/**
 * Creates and logs a journey in the database.
 */
export async function createJourney(
  journeyData: Record<string, unknown>,
  token?: string,
) {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await api.post('/journeys', journeyData, { headers });
  return response.data;
}

/**
 * Retrieves past journeys for the user.
 */
export async function getJourneyHistory(token?: string) {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await api.get('/journeys/history', { headers });
  return response.data;
}

export async function updateJourney(
  journeyId: string,
  changes: Record<string, unknown>,
) {
  const response = await api.patch(`/journeys/${journeyId}`, changes);
  return response.data;
}

/**
 * Report an unsafe place. Reports start as PENDING and only affect safety scores
 * after a reviewer verifies them.
 */
export async function submitIncidentReport(report: {
  category: IncidentCategory;
  description?: string;
  location: Coordinate;
}) {
  const response = await api.post<{ success: boolean; message: string }>(
    '/incidents',
    report,
  );
  return response.data;
}

export type ReviewIncident = {
  _id: string;
  category: string;
  description?: string;
  location: { type: 'Point'; coordinates: [number, number] };
  verificationStatus: 'pending' | 'under_review' | 'verified' | 'rejected';
  createdAt: string;
};

/** Reviewer tools (admin / responder accounts only; the server enforces this). */
export async function getReviewQueue(status: 'pending' | 'under_review') {
  const response = await api.get<{ incidents: ReviewIncident[] }>('/incidents/review/queue', {
    params: { status, limit: 50 },
  });
  return response.data.incidents;
}

export async function reviewIncident(
  id: string,
  verificationStatus: 'under_review' | 'verified' | 'rejected',
) {
  const response = await api.patch(`/incidents/${id}/review`, { verificationStatus });
  return response.data;
}

const MAX_HEAT_CELLS = 1200;

/**
 * Safety heatmap for the area around a journey. The grid step is chosen so the map never has to
 * draw more than ~1200 cells. Colours are model assessments, not guarantees.
 */
export async function getHeatmap(
  points: Coordinate[],
  hour?: number,
  travelMode: 'DRIVE' | 'WALK' = 'DRIVE',
): Promise<HeatmapData> {
  const lats = points.map((p) => p.latitude);
  const lngs = points.map((p) => p.longitude);
  const pad = 0.01; // ~1.1 km of context around the trip
  const minLat = Math.min(...lats) - pad;
  const maxLat = Math.max(...lats) + pad;
  const minLng = Math.min(...lngs) - pad;
  const maxLng = Math.max(...lngs) + pad;

  const heightM = (maxLat - minLat) * 111320;
  const widthM = (maxLng - minLng) * 111320 * Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
  const stepMeters = Math.min(3000, Math.max(150, Math.ceil(Math.sqrt((heightM * widthM) / MAX_HEAT_CELLS))));

  const response = await api.get<{
    stepMeters: number;
    cells: HeatmapData['cells'];
  }>('/safety/heatmap', { params: { minLat, maxLat, minLng, maxLng, stepMeters, travelMode, ...(hour !== undefined ? { hour } : {}) } });

  const halfLat = response.data.stepMeters / 111320 / 2;
  const halfLng = halfLat / Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
  return {
    id: `${minLat.toFixed(4)}:${minLng.toFixed(4)}:${response.data.stepMeters}:${Date.now()}`,
    halfLat,
    halfLng,
    cells: response.data.cells,
  };
}
