import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import BottomNavigation from '../components/common/BottomNavigation';
import RouteMap from '../components/map/RouteMap';
import { requestCurrentLocation } from '../services/location';
import type {
  Coordinate,
  RouteOption,
} from '../types/route';

export default function MapScreen() {
  const params = useLocalSearchParams<{
    originLat?: string;
    originLng?: string;
    destinationLat?: string;
    destinationLng?: string;
  }>();

  const [origin, setOrigin] = useState<Coordinate | null>(
    params.originLat && params.originLng
      ? {
          latitude: Number(params.originLat),
          longitude: Number(params.originLng),
        }
      : null,
  );

  const [destination, setDestination] = useState<Coordinate | null>(
    params.destinationLat && params.destinationLng
      ? {
          latitude: Number(params.destinationLat),
          longitude: Number(params.destinationLng),
        }
      : null,
  );

  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [routes] = useState<RouteOption[]>([]);

  const handleCurrentLocation = async () => {
    setLoadingLocation(true);

    try {
      const coordinate = await requestCurrentLocation();
      setOrigin(coordinate);

      Alert.alert(
        'Location obtained',
        'Your current coordinates are available.',
      );
    } catch (error) {
      Alert.alert(
        'Location unavailable',
        error instanceof Error
          ? error.message
          : 'Unable to obtain your location.',
      );
    } finally {
      setLoadingLocation(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Text style={styles.heading}>Route Map</Text>
        <Text style={styles.subtitle}>
          Explore your journey
        </Text>
      </View>

      <View style={styles.mapContainer}>
        <RouteMap
          origin={origin}
          destination={destination}
          routes={routes}
          selectedRouteId={selectedRouteId}
        />
      </View>

      <View style={styles.panel}>
        <Pressable
          style={styles.locationButton}
          onPress={handleCurrentLocation}
          disabled={loadingLocation}
        >
          <Text style={styles.locationButtonText}>
            {loadingLocation
              ? 'Getting location...'
              : 'Use my current location'}
          </Text>
        </Pressable>

        <Text style={styles.status}>
          {destination
            ? 'Destination coordinates are available.'
            : 'No destination selected.'}
        </Text>

        <Text style={styles.status}>
          {routes.length === 0
            ? 'No route has been calculated yet.'
            : `${routes.length} route alternatives available.`}
        </Text>

        <Text style={styles.disclaimer}>
          GPS availability depends on permissions and device support. Real route
          calculation has not been connected yet.
        </Text>
      </View>

      <BottomNavigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F5F8F7',
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14,
  },
  heading: {
    color: '#183D34',
    fontSize: 25,
    fontWeight: '800',
  },
  subtitle: {
    color: '#70817B',
    marginTop: 5,
    fontSize: 13,
  },
  mapContainer: {
    flex: 1,
    marginHorizontal: 14,
    minHeight: 280,
  },
  panel: {
    padding: 18,
    gap: 10,
  },
  locationButton: {
    backgroundColor: '#087F6B',
    borderRadius: 12,
    padding: 15,
    alignItems: 'center',
  },
  locationButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  status: {
    color: '#405D52',
    fontSize: 12,
  },
  disclaimer: {
    color: '#82918A',
    fontSize: 11,
    lineHeight: 17,
  },
});
