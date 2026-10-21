import api from './api';

export type SOSContactNotified = {
  name: string;
  phone: string;
  status: string;
  timestamp: string;
};

export type SOSAlertResponse = {
  success: boolean;
  message: string;
  alertId: string;
  status: string;
  contactsCount: number;
  contacts: SOSContactNotified[];
  timestamp: string;
};

export async function triggerEmergencySOS(
  params: {
    latitude: number;
    longitude: number;
    address?: string;
    message?: string;
    journeyId?: string;
  },
  token: string,
): Promise<SOSAlertResponse> {
  const response = await api.post<SOSAlertResponse>('/sos', params, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.data;
}

export async function getSOSAlerts(token: string) {
  const response = await api.get<{
    success: boolean;
    count: number;
    alerts: Array<{
      _id: string;
      message: string;
      address: string;
      status: string;
      createdAt: string;
    }>;
  }>('/sos', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.data.alerts;
}
