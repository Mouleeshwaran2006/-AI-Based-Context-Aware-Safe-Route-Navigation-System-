import * as Location from 'expo-location';
import type { Coordinate } from '../types/route';

export async function requestCurrentLocation(): Promise<Coordinate> {
  const permission = await Location.requestForegroundPermissionsAsync();

  if (permission.status !== 'granted') {
    throw new Error(
      'Location permission was not granted. You can enter a starting point manually.',
    );
  }

  const result = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });

  return {
    latitude: result.coords.latitude,
    longitude: result.coords.longitude,
  };
}
