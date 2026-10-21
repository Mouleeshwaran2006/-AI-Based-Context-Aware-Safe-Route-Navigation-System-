import api from './api';
import type { Coordinate } from '../types/route';

export type IncidentCategory =
  | 'harassment'
  | 'poor_lighting'
  | 'unsafe_area'
  | 'suspicious_activity'
  | 'other';

export type IncidentItem = {
  _id: string;
  category: IncidentCategory;
  description: string;
  location: {
    type: string;
    coordinates: [number, number]; // [lng, lat]
  };
  occurredAt?: string;
  verificationStatus: string;
  status: string;
  createdAt: string;
};

export async function submitIncident(
  data: {
    category: IncidentCategory;
    description: string;
    latitude: number;
    longitude: number;
    occurredAt?: string;
  },
  token: string,
): Promise<IncidentItem> {
  const response = await api.post<{ success: boolean; incident: IncidentItem }>(
    '/incidents',
    data,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return response.data.incident;
}

export async function getNearbyIncidents(
  coordinate: Coordinate,
  radiusMeters: number = 3000,
  token?: string,
): Promise<IncidentItem[]> {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await api.get<{ success: boolean; count: number; incidents: IncidentItem[] }>(
    '/incidents/nearby',
    {
      params: {
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        radius: radiusMeters,
      },
      headers,
    },
  );
  return response.data.incidents;
}
