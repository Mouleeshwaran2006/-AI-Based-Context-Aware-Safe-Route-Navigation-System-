/// <reference types="google.maps" />

import React, { useEffect, useRef, useState } from 'react';
import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { StyleSheet, Text, View } from 'react-native';
import type { Coordinate, RouteOption } from '../../types/route';

type Props = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  onRouteSelect: (routeId: string) => void;
};

const DEFAULT_CENTER: Coordinate = {
  latitude: 13.0827,
  longitude: 80.2707,
};

let configuredApiKey: string | null = null;
let mapsLibraryPromise: Promise<google.maps.MapsLibrary> | null = null;

function loadMapsLibrary(apiKey: string): Promise<google.maps.MapsLibrary> {
  if (configuredApiKey && configuredApiKey !== apiKey) {
    throw new Error('Google Maps was initialized with a different API key.');
  }

  if (!mapsLibraryPromise) {
    configuredApiKey = apiKey;
    setOptions({ key: apiKey, v: 'weekly' });
    mapsLibraryPromise = importLibrary(
      'maps',
    ) as Promise<google.maps.MapsLibrary>;
  }

  return mapsLibraryPromise;
}

function coordinateToLatLng(coordinate: Coordinate): google.maps.LatLngLiteral {
  return {
    lat: coordinate.latitude,
    lng: coordinate.longitude,
  };
}

function getRouteColor(route: RouteOption, selected: boolean): string {
  if (selected) {
    return '#087F6B';
  }
  if (route.safetyScore === null) {
    return '#74827C';
  }
  if (route.safetyScore >= 80) {
    return '#16865D';
  }
  if (route.safetyScore >= 60) {
    return '#D59A19';
  }
  return '#C83E42';
}

export default function RouteMap({
  origin,
  destination,
  routes,
  selectedRouteId,
  onRouteSelect,
}: Props) {
  const mapElement = useRef<HTMLDivElement | null>(null);
  const mapInstance = useRef<google.maps.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const apiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();

  useEffect(() => {
    let active = true;
    if (!apiKey) {
      setMapError(
        'Web map is not configured. Add a restricted Maps JavaScript API key to mobile/.env and restart Expo.',
      );
      return () => {
        active = false;
      };
    }

    if (!mapElement.current) {
      return () => {
        active = false;
      };
    }

    setMapError(null);
    loadMapsLibrary(apiKey)
      .then(({ Map }) => {
        if (!active || !mapElement.current) {
          return;
        }

        mapInstance.current = new Map(mapElement.current, {
          center: origin
            ? coordinateToLatLng(origin)
            : coordinateToLatLng(DEFAULT_CENTER),
          zoom: origin ? 14 : 11,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
        });
        setMapReady(true);
      })
      .catch((error: unknown) => {
        if (active) {
          setMapError(
            error instanceof Error
              ? `Google Map failed to load: ${error.message}`
              : 'Google Map failed to load.',
          );
        }
      });

    return () => {
      active = false;
      mapInstance.current = null;
      setMapReady(false);
    };
  }, [apiKey]);

  useEffect(() => {
    if (!mapReady || !mapInstance.current) {
      return;
    }

    const map = mapInstance.current;
    const markers: google.maps.Marker[] = [];
    const polylines: google.maps.Polyline[] = [];
    const bounds = new google.maps.LatLngBounds();
    let hasBounds = false;

    if (origin) {
      markers.push(
        new google.maps.Marker({
          map,
          position: coordinateToLatLng(origin),
          title: 'Starting point',
          label: 'A',
        }),
      );
      bounds.extend(coordinateToLatLng(origin));
      hasBounds = true;
    }

    if (destination) {
      markers.push(
        new google.maps.Marker({
          map,
          position: coordinateToLatLng(destination),
          title: 'Destination',
          label: 'B',
        }),
      );
      bounds.extend(coordinateToLatLng(destination));
      hasBounds = true;
    }

    routes.forEach((route) => {
      if (route.coordinates.length < 2) {
        return;
      }

      const selected = route.id === selectedRouteId;
      const path = route.coordinates.map(coordinateToLatLng);
      const polyline = new google.maps.Polyline({
        map,
        path,
        strokeColor: getRouteColor(route, selected),
        strokeOpacity: selected ? 0.95 : 0.55,
        strokeWeight: selected ? 7 : 4,
        clickable: true,
        zIndex: selected ? 2 : 1,
      });
      polyline.addListener('click', () => onRouteSelect(route.id));
      polylines.push(polyline);

      if (selected) {
        path.forEach((point) => bounds.extend(point));
        hasBounds = true;
      }
    });

    if (hasBounds) {
      map.fitBounds(bounds, 48);
    } else {
      map.setCenter(coordinateToLatLng(DEFAULT_CENTER));
      map.setZoom(11);
    }

    return () => {
      markers.forEach((marker) => marker.setMap(null));
      polylines.forEach((polyline) => polyline.setMap(null));
    };
  }, [destination, mapReady, onRouteSelect, origin, routes, selectedRouteId]);

  return (
    <View style={styles.container}>
      <div ref={mapElement} style={styles.map} aria-label="Google route map" />
      {mapError ? (
        <View style={styles.messageContainer}>
          <Text accessibilityRole="alert" style={styles.error}>
            {mapError}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 240,
    overflow: 'hidden',
    borderRadius: 18,
    backgroundColor: '#EAF4F0',
    position: 'relative',
  },
  map: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  messageContainer: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    padding: 12,
  },
  error: {
    color: '#C83E42',
    fontSize: 12,
    lineHeight: 18,
  },
});
