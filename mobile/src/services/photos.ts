import api, { API_URL } from './api';
import { auth } from './auth';
import type { Coordinate } from '../types/route';

export type PhotoStatus = 'pending' | 'approved' | 'rejected';

export type RoutePhoto = {
  _id: string;
  roadName?: string;
  caption?: string;
  status: PhotoStatus;
  location: Coordinate;
  createdAt: string;
  thumbUrl: string; // relative: /api/photos/:id/thumb
  imageUrl: string;
  alongRouteIndex?: number;
  distanceMeters?: number;
  flags?: number;
};

/** Photos are served by our backend; relative URLs from the API become absolute here. */
export const absoluteUrl = (path: string) => `${API_URL}${path}`;

/** Pending photos are only served to their owner / reviewers, so those requests carry the token. */
export async function authHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  return user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {};
}

export async function uploadPhoto(input: {
  base64: string;
  location: Coordinate;
  caption?: string;
  roadName?: string;
}): Promise<{ message: string; photo: RoutePhoto }> {
  const response = await api.post<{ message: string; photo: RoutePhoto }>(
    '/photos',
    {
      imageBase64: input.base64,
      location: input.location,
      ...(input.caption ? { caption: input.caption } : {}),
      ...(input.roadName ? { roadName: input.roadName } : {}),
    },
    { timeout: 60000 }, // uploads from a slow connection can take a while
  );
  return response.data;
}

export async function getPhotosAlongRoute(
  encodedPolyline: string,
  maxDistanceMeters = 100,
): Promise<RoutePhoto[]> {
  const response = await api.post<{ photos: RoutePhoto[] }>('/photos/along-route', {
    encodedPolyline,
    maxDistanceMeters,
  });
  return response.data.photos;
}

export async function flagPhoto(id: string): Promise<string> {
  const response = await api.post<{ message: string }>(`/photos/${id}/flag`);
  return response.data.message;
}

export async function deletePhoto(id: string): Promise<void> {
  await api.delete(`/photos/${id}`);
}

export async function getPhotoReviewQueue(status: 'pending'): Promise<RoutePhoto[]> {
  const response = await api.get<{ photos: RoutePhoto[] }>('/photos/review/queue', {
    params: { status, limit: 50 },
  });
  return response.data.photos;
}

export async function reviewPhoto(id: string, status: 'approved' | 'rejected'): Promise<void> {
  await api.patch(`/photos/${id}/review`, { status });
}
