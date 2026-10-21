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
  routes: Array<Omit<RouteOption, 'coordinates'> & { encodedPolyline: string }>;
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
  const response = await api.post<RouteResponse>(
    '/routes',
    {
      source: request.origin,
      destination: request.destination,
      travelMode: 'DRIVE',
    },
    { headers: { Authorization: `Bearer ${token}` } },
  );

  return response.data.routes.map((route) => ({
    ...route,
    coordinates: decodePolyline(route.encodedPolyline),
  }));
}
