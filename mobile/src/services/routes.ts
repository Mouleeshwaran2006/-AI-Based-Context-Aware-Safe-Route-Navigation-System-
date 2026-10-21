import api from './api';
import type {
  Coordinate,
  JourneyRequest,
  RouteOption,
} from '../types/route';

type GeocodeResponse = {
  success: boolean;
  formattedAddress: string;
  coordinate: Coordinate;
};

type RouteResponse = {
  success: boolean;
  count: number;
  routes: Array<Omit<RouteOption, 'coordinates'> & { encodedPolyline: string }>;
  recommendedRouteId?: string;
};

export type JourneyData = {
  id: string;
  source: Coordinate;
  destination: Coordinate;
  selectedRouteId: string;
  encodedPolyline?: string;
  routeCoordinates?: Coordinate[];
  safetyScore?: number;
  riskLevel?: string;
  status: 'planned' | 'active' | 'completed' | 'cancelled';
  rerouteRecommended?: boolean;
  rerouteReason?: string;
  startedAt?: string;
};

function decodePolyline(encoded: string): Coordinate[] {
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
        throw new Error('Google Routes returned a malformed route polyline.');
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
        throw new Error('Google Routes returned a malformed route polyline.');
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

  if (coordinates.length < 2) {
    throw new Error('Google Routes returned a route without usable geometry.');
  }

  return coordinates;
}

export async function searchDestination(
  address: string,
  token: string,
): Promise<GeocodeResponse> {
  const response = await api.get<GeocodeResponse>('/routes/geocode', {
    params: { address },
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.data;
}

export async function calculateRoutes(
  request: JourneyRequest,
  token: string,
): Promise<RouteOption[]> {
  const currentHour = new Date().getHours();
  const timeOfDay = currentHour >= 21 || currentHour < 5 ? 'night' : 'day';

  const response = await api.post<RouteResponse>(
    '/routes',
    {
      source: request.origin,
      destination: request.destination,
      timeOfDay: request.timeOfDay || timeOfDay,
      travelMode: 'DRIVE',
    },
    { headers: { Authorization: `Bearer ${token}` } },
  );

  return response.data.routes.map((route) => ({
    ...route,
    coordinates: decodePolyline(route.encodedPolyline),
  }));
}

export async function startJourney(
  params: {
    source: Coordinate;
    destination: Coordinate;
    selectedRouteId: string;
    encodedPolyline?: string;
    routeCoordinates?: Coordinate[];
    safetyScore?: number | null;
    riskLevel?: string;
  },
  token: string,
): Promise<JourneyData> {
  const response = await api.post<{ success: boolean; journey: JourneyData }>(
    '/journeys',
    params,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return response.data.journey;
}

export async function getActiveJourney(token: string): Promise<JourneyData | null> {
  const response = await api.get<{ success: boolean; journey: JourneyData | null }>(
    '/journeys/active',
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return response.data.journey;
}

export async function updateJourneyLocation(
  journeyId: string,
  coordinate: Coordinate,
  token: string,
): Promise<JourneyData> {
  const response = await api.patch<{ success: boolean; journey: JourneyData }>(
    `/journeys/${journeyId}/location`,
    coordinate,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return response.data.journey;
}

export async function reassessJourney(
  journeyId: string,
  token: string,
): Promise<{ journey: JourneyData; routes: RouteOption[]; recommendedRouteId?: string }> {
  const response = await api.post<{
    success: boolean;
    journey: JourneyData;
    routes: Array<Omit<RouteOption, 'coordinates'> & { encodedPolyline: string }>;
    recommendedRouteId?: string;
  }>(`/journeys/${journeyId}/reassess`, {}, { headers: { Authorization: `Bearer ${token}` } });

  return {
    journey: response.data.journey,
    routes: (response.data.routes || []).map((r) => ({
      ...r,
      coordinates: decodePolyline(r.encodedPolyline),
    })),
    recommendedRouteId: response.data.recommendedRouteId,
  };
}

export async function endJourney(journeyId: string, token: string): Promise<JourneyData> {
  const response = await api.post<{ success: boolean; journey: JourneyData }>(
    `/journeys/${journeyId}/end`,
    {},
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return response.data.journey;
}
