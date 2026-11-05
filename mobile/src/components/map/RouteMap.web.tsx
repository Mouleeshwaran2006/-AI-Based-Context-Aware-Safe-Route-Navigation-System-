/// <reference types="google.maps" />

import React, { useEffect, useRef, useState, useMemo } from 'react';
import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import type { Coordinate, RouteOption } from '../../types/route';

type Props = {
  origin: Coordinate | null;
  destination: Coordinate | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  onRouteSelect: (routeId: string) => void;
  currentPosition?: Coordinate | null;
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
    mapsLibraryPromise = importLibrary('maps') as Promise<google.maps.MapsLibrary>;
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
  currentPosition,
}: Props) {
  const mapElement = useRef<HTMLDivElement | null>(null);
  const mapInstance = useRef<google.maps.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [useFallbackMap, setUseFallbackMap] = useState(false);
  const apiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();

  useEffect(() => {
    let active = true;
    if (!apiKey) {
      setUseFallbackMap(true);
      return;
    }

    if (!mapElement.current) {
      return;
    }

    loadMapsLibrary(apiKey)
      .then(({ Map }) => {
        if (!active || !mapElement.current) {
          return;
        }

        mapInstance.current = new Map(mapElement.current, {
          center: origin
            ? coordinateToLatLng(origin)
            : coordinateToLatLng(DEFAULT_CENTER),
          zoom: origin ? 14 : 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
        });
        setMapReady(true);
        setUseFallbackMap(false);
      })
      .catch(() => {
        if (active) {
          // If Google Maps fails to load (e.g. offline, billing, or referrer issues), seamlessly use vector map
          setUseFallbackMap(true);
        }
      });

    return () => {
      active = false;
      mapInstance.current = null;
      setMapReady(false);
    };
  }, [apiKey, origin]);

  useEffect(() => {
    if (!mapReady || !mapInstance.current || useFallbackMap) {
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

    if (currentPosition) {
      markers.push(
        new google.maps.Marker({
          map,
          position: coordinateToLatLng(currentPosition),
          title: 'Current Position',
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 8,
            fillColor: '#0066FF',
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 2,
          },
        }),
      );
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
      map.setZoom(12);
    }

    return () => {
      markers.forEach((marker) => marker.setMap(null));
      polylines.forEach((polyline) => polyline.setMap(null));
    };
  }, [
    currentPosition,
    destination,
    mapReady,
    onRouteSelect,
    origin,
    routes,
    selectedRouteId,
    useFallbackMap,
  ]);

  // Vector Fallback Projection
  const vectorBounds = useMemo(() => {
    const points: Coordinate[] = [];
    if (origin) points.push(origin);
    if (destination) points.push(destination);
    if (currentPosition) points.push(currentPosition);
    routes.forEach((r) => points.push(...r.coordinates));

    if (points.length === 0) {
      points.push(DEFAULT_CENTER);
    }

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    points.forEach((p) => {
      if (p.latitude < minLat) minLat = p.latitude;
      if (p.latitude > maxLat) maxLat = p.latitude;
      if (p.longitude < minLng) minLng = p.longitude;
      if (p.longitude > maxLng) maxLng = p.longitude;
    });

    // Add padding margin
    const latSpan = Math.max(0.015, maxLat - minLat);
    const lngSpan = Math.max(0.015, maxLng - minLng);

    return {
      minLat: minLat - latSpan * 0.15,
      maxLat: maxLat + latSpan * 0.15,
      minLng: minLng - lngSpan * 0.15,
      maxLng: maxLng + lngSpan * 0.15,
      latSpan: latSpan * 1.3,
      lngSpan: lngSpan * 1.3,
    };
  }, [origin, destination, currentPosition, routes]);

  const projectToSvg = (coord: Coordinate) => {
    const x = ((coord.longitude - vectorBounds.minLng) / vectorBounds.lngSpan) * 100;
    const y = ((vectorBounds.maxLat - coord.latitude) / vectorBounds.latSpan) * 100;
    return `${Math.max(2, Math.min(98, x))},${Math.max(2, Math.min(98, y))}`;
  };

  return (
    <View style={styles.container}>
      {/* Google Maps Viewport */}
      <div
        ref={mapElement}
        style={{
          ...styles.map,
          display: useFallbackMap ? 'none' : 'block',
        }}
        aria-label="Google route map"
      />

      {/* Interactive Vector Map Fallback (Always renders if Google Maps is unavailable) */}
      {useFallbackMap && (
        <View style={styles.vectorMapContainer}>
          <svg
            viewBox="0 0 100 100"
            style={{ width: '100%', height: '100%', position: 'absolute' }}
            preserveAspectRatio="none"
          >
            <defs>
              <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
                <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#DCE8E3" strokeWidth="0.4" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="#EBF2EE" />
            <rect width="100%" height="100%" fill="url(#grid)" />

            {/* Render route lines */}
            {routes.map((route) => {
              if (route.coordinates.length < 2) return null;
              const isSelected = route.id === selectedRouteId;
              const pointsStr = route.coordinates.map(projectToSvg).join(' ');
              const color = getRouteColor(route, isSelected);

              return (
                <polyline
                  key={route.id}
                  points={pointsStr}
                  fill="none"
                  stroke={color}
                  strokeWidth={isSelected ? '2.8' : '1.5'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={isSelected ? 1.0 : 0.6}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onRouteSelect(route.id)}
                />
              );
            })}

            {/* Render Origin Pin */}
            {origin && (
              <g>
                <circle
                  cx={projectToSvg(origin).split(',')[0]}
                  cy={projectToSvg(origin).split(',')[1]}
                  r="3.2"
                  fill="#087F6B"
                  stroke="#FFFFFF"
                  strokeWidth="0.8"
                />
                <text
                  x={projectToSvg(origin).split(',')[0]}
                  y={parseFloat(projectToSvg(origin).split(',')[1]) + 1.2}
                  fontSize="2.4"
                  fontWeight="bold"
                  fill="#FFFFFF"
                  textAnchor="middle"
                >
                  A
                </text>
              </g>
            )}

            {/* Render Destination Pin */}
            {destination && (
              <g>
                <circle
                  cx={projectToSvg(destination).split(',')[0]}
                  cy={projectToSvg(destination).split(',')[1]}
                  r="3.2"
                  fill="#C83E42"
                  stroke="#FFFFFF"
                  strokeWidth="0.8"
                />
                <text
                  x={projectToSvg(destination).split(',')[0]}
                  y={parseFloat(projectToSvg(destination).split(',')[1]) + 1.2}
                  fontSize="2.4"
                  fontWeight="bold"
                  fill="#FFFFFF"
                  textAnchor="middle"
                >
                  B
                </text>
              </g>
            )}

            {/* Render Current Position */}
            {currentPosition && (
              <g>
                <circle
                  cx={projectToSvg(currentPosition).split(',')[0]}
                  cy={projectToSvg(currentPosition).split(',')[1]}
                  r="4.2"
                  fill="#0066FF"
                  fillOpacity="0.3"
                />
                <circle
                  cx={projectToSvg(currentPosition).split(',')[0]}
                  cy={projectToSvg(currentPosition).split(',')[1]}
                  r="2.2"
                  fill="#0066FF"
                  stroke="#FFFFFF"
                  strokeWidth="0.7"
                />
              </g>
            )}
          </svg>

          {/* Map Controls & Status Badge */}
          <View style={styles.badgeOverlay}>
            <Text style={styles.badgeText}>
              {routes.length > 0
                ? `Showing ${routes.length} safe route option${routes.length > 1 ? 's' : ''}`
                : 'Safe route mapping active'}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 250,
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
  vectorMapContainer: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  badgeOverlay: {
    position: 'absolute',
    top: 10,
    left: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#D2E3DC',
  },
  badgeText: {
    color: '#087F6B',
    fontSize: 11,
    fontWeight: '700',
  },
});
