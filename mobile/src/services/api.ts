import axios from 'axios';
import { auth } from './auth';

export const API_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/api\/?$/, '') ||
  'http://localhost:5000';

const api = axios.create({
  baseURL: `${API_URL}/api`,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Every request carries the signed-in user's token (refreshed automatically by Firebase).
api.interceptors.request.use(async (config) => {
  const user = auth.currentUser;
  if (user && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${await user.getIdToken()}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const message =
      error?.response?.data?.message ||
      error?.message ||
      'An unexpected network error occurred';
    return Promise.reject(new Error(message));
  },
);

export async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const response = await fetch(`${API_URL}${normalizedPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      data?.message ?? `API request failed: ${response.status}`
    );
  }

  return data as T;
}

export interface UserProfile {
  id: string;
  firebaseUid: string;
  email?: string;
  name?: string;
  displayName?: string;
  phone?: string;
  phoneNumber?: string;
  role?: string;
}

export function getUserProfile(token: string) {
  return apiRequest<{
    success: boolean;
    user: UserProfile;
  }>('/api/auth/me', token, {
    method: 'GET',
  });
}

/**
 * Synchronizes client Firebase user with backend MongoDB profile
 */
export async function syncUserProfile(user: {
  getIdToken: () => Promise<string>;
  displayName?: string | null;
  phoneNumber?: string | null;
}) {
  const token = await user.getIdToken();
  const phone = user.phoneNumber?.trim();

  return apiRequest<{
    success: boolean;
    message: string;
    user: UserProfile;
  }>('/api/auth/sync', token, {
    method: 'POST',
    body: JSON.stringify({
      name: user.displayName ?? '',
      ...(phone ? { phone } : {}),
    }),
  });
}

export interface EmergencyContactItem {
  id: string;
  name: string;
  phone: string;
  phoneNumber?: string;
  relationship?: string;
  enabled: boolean;
  createdAt?: string;
}

export async function getEmergencyContacts(token: string) {
  return apiRequest<{
    success: boolean;
    count: number;
    contacts: EmergencyContactItem[];
  }>('/api/emergency-contacts', token, {
    method: 'GET',
  });
}

export async function addEmergencyContact(
  token: string,
  contact: { name: string; phone: string; relationship?: string; enabled?: boolean }
) {
  return apiRequest<{
    success: boolean;
    message: string;
    contact: EmergencyContactItem;
  }>('/api/emergency-contacts', token, {
    method: 'POST',
    body: JSON.stringify(contact),
  });
}

export async function updateEmergencyContact(
  token: string,
  id: string,
  contact: Partial<{ name: string; phone: string; relationship?: string; enabled?: boolean }>
) {
  return apiRequest<{
    success: boolean;
    message: string;
    contact: EmergencyContactItem;
  }>(`/api/emergency-contacts/${id}`, token, {
    method: 'PUT',
    body: JSON.stringify(contact),
  });
}

export async function deleteEmergencyContact(token: string, id: string) {
  return apiRequest<{
    success: boolean;
    message: string;
  }>(`/api/emergency-contacts/${id}`, token, {
    method: 'DELETE',
  });
}

export default api;
