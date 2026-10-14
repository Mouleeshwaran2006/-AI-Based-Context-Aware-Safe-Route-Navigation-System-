import React from 'react';
import {
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type {
  Coordinate,
  RouteOption,
} from '../../types/route';

type Props = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
};

export default function RouteMap({
  origin,
  destination,
  routes,
  selectedRouteId,
}: Props) {
  const selectedRoute = routes.find(
    (route) => route.id === selectedRouteId,
  );

  return (
    <View style={styles.container}>
      <Text style={styles.title}>SafeRoute Map</Text>

      <Text style={styles.message}>
        Web map integration is not configured yet.
      </Text>

      <Text style={styles.detail}>
        Starting point:{' '}
        {origin
          ? `${origin.latitude.toFixed(4)}, ${origin.longitude.toFixed(4)}`
          : 'Not selected'}
      </Text>

      <Text style={styles.detail}>
        Destination:{' '}
        {destination
          ? `${destination.latitude.toFixed(4)}, ${destination.longitude.toFixed(4)}`
          : 'Not selected'}
      </Text>

      <Text style={styles.detail}>
        Routes available: {routes.length}
      </Text>

      <Text style={styles.detail}>
        Selected route: {selectedRoute?.name || 'None'}
      </Text>

      <Text style={styles.note}>
        Actual map tiles and route drawing will be implemented using a
        web-compatible mapping library.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 400,
    backgroundColor: '#EAF4F0',
    borderRadius: 18,
    padding: 24,
    justifyContent: 'center',
    gap: 12,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#183D34',
  },
  message: {
    color: '#087F6B',
    fontSize: 15,
    fontWeight: '700',
  },
  detail: {
    color: '#405D52',
    fontSize: 13,
  },
  note: {
    color: '#70817B',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 10,
  },
});
