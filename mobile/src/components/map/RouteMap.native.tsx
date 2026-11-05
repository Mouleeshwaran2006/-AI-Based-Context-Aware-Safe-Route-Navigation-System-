import React from 'react';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, {
  Marker,
  Polyline,
  PROVIDER_GOOGLE,
  type Region,
} from 'react-native-maps';
import type {
  Coordinate,
  RouteOption,
} from '../../types/route';

type Props = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  onRouteSelect: (routeId: string) => void;
  currentPosition?: Coordinate | null;
};

const DEFAULT_REGION: Region = {
  latitude: 13.0827,
  longitude: 80.2707,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

function getRouteColor(score: number | null): string {
  if (score === null) {
    return '#8A9690';
  }

  if (score >= 80) {
    return '#16865D';
  }

  if (score >= 60) {
    return '#D59A19';
  }

  if (score >= 40) {
    return '#D86B32';
  }

  return '#C83E42';
}

export default function RouteMap({
  origin,
  destination,
  routes,
  selectedRouteId,
  onRouteSelect,
  currentPosition,
}: Props) {
  const mapRef = useRef<MapView | null>(null);
  const selectedRoute = routes.find((route) => route.id === selectedRouteId);
  const initialRegion = origin
    ? {
        ...origin,
        latitudeDelta: 0.05,
        longitudeDelta: 0.05,
      }
    : DEFAULT_REGION;

  useEffect(() => {
    if (selectedRoute && selectedRoute.coordinates.length >= 2) {
      mapRef.current?.fitToCoordinates(selectedRoute.coordinates, {
        edgePadding: { top: 48, right: 40, bottom: 48, left: 40 },
        animated: true,
      });
      return;
    }

    if (!origin) {
      return;
    }

    mapRef.current?.animateToRegion(
      {
        ...origin,
        latitudeDelta: 0.04,
        longitudeDelta: 0.04,
      },
      400,
    );
  }, [origin, selectedRoute]);

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={initialRegion}
        provider={PROVIDER_GOOGLE}
        showsUserLocation
        showsMyLocationButton
        showsCompass
      >
        {origin && (
          <Marker
            coordinate={origin}
            title="Starting point"
            pinColor="#087F6B"
          />
        )}

        {destination && (
          <Marker
            coordinate={destination}
            title="Destination"
            pinColor="#C83E42"
          />
        )}

        {currentPosition && (
          <Marker
            coordinate={currentPosition}
            title="Current Location"
            pinColor="#0066FF"
          />
        )}

        {routes.map((route) => {
          if (route.coordinates.length < 2) {
            return null;
          }

          const selected = route.id === selectedRouteId;

          return (
            <Polyline
              key={route.id}
              coordinates={route.coordinates}
              strokeColor={getRouteColor(route.safetyScore)}
              strokeWidth={selected ? 7 : 4}
              lineCap="round"
              lineJoin="round"
              zIndex={selected ? 2 : 1}
              tappable
              onPress={() => onRouteSelect(route.id)}
            />
          );
        })}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 250,
    overflow: 'hidden',
    borderRadius: 18,
  },
  map: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
