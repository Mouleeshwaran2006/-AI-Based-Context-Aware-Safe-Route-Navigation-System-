import api from './api';
import type {
  JourneyRequest,
  RouteOption,
} from '../types/route';

export async function calculateRoutes(
  request: JourneyRequest,
): Promise<RouteOption[]> {
  const response = await api.post<{ routes: RouteOption[] }>(
    '/routes',
    request,
  );
  return response.data.routes;
}
