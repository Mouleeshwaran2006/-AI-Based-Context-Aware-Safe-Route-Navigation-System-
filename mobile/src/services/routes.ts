import api from './api';
import type {
  Coordinate,
  HistoricalIncident,
  JourneyRequest,
  RoadSafetyFeedback,
  RouteOption,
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
  stateJurisdiction?: string;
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

export async function calculateRoutes(
  request: JourneyRequest,
  token?: string,
): Promise<RouteOption[] & { aiExplanation?: string; recommendedRouteId?: string }> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await api.post<RouteResponse>(
    '/routes',
    {
      source: request.origin,
      destination: request.destination,
      travelMode: 'DRIVE',
    },
    { headers },
  );

  const mapped = response.data.routes.map((route) => {
    let coordinates = route.coordinates;
    if (!coordinates || coordinates.length < 2) {
      coordinates = route.encodedPolyline ? decodePolyline(route.encodedPolyline) : [];
    }
    return {
      ...route,
      coordinates,
      isRecommended: route.id === response.data.recommendedRouteId,
    };
  });

  Object.assign(mapped, {
    recommendedRouteId: response.data.recommendedRouteId,
    aiExplanation: response.data.aiExplanation,
  });

  return mapped as any;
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
