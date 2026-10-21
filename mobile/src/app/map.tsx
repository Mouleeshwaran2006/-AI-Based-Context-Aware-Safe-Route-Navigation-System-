import React, { useEffect, useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { onAuthStateChanged, type User } from 'firebase/auth';

import BottomNavigation from '../components/common/BottomNavigation';
import RouteMap from '../components/map/RouteMap';
import { auth } from '../services/auth';
import { requestCurrentLocation } from '../services/location';
import { calculateRoutes, searchDestination } from '../services/routes';
import type { Coordinate, RouteOption } from '../types/route';

function parseCoordinate(
  latitude?: string,
  longitude?: string,
): Coordinate | null {
  if (!latitude || !longitude) {
    return null;
  }

  const coordinate = {
    latitude: Number(latitude),
    longitude: Number(longitude),
  };
  if (
    !Number.isFinite(coordinate.latitude) ||
    !Number.isFinite(coordinate.longitude) ||
    coordinate.latitude < -90 ||
    coordinate.latitude > 90 ||
    coordinate.longitude < -180 ||
    coordinate.longitude > 180
  ) {
    return null;
  }

  return coordinate;
}

function formatDistance(distanceMeters: number): string {
  return distanceMeters >= 1000
    ? `${(distanceMeters / 1000).toFixed(1)} km`
    : `${Math.round(distanceMeters)} m`;
}

function formatDuration(durationSeconds: number): string {
  const minutes = Math.ceil(durationSeconds / 60);
  return `${minutes} min`;
}

export default function MapScreen() {
  const params = useLocalSearchParams<{
    originLat?: string;
    originLng?: string;
    destinationLat?: string;
    destinationLng?: string;
  }>();
  const router = useRouter();

  const [origin, setOrigin] = useState<Coordinate | null>(() =>
    parseCoordinate(params.originLat, params.originLng),
  );
  const [destination, setDestination] = useState<Coordinate | null>(() =>
    parseCoordinate(params.destinationLat, params.destinationLng),
  );
  const [originQuery, setOriginQuery] = useState('');
  const [destinationQuery, setDestinationQuery] = useState('');
  const [formattedDestination, setFormattedDestination] = useState('');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [searchingOrigin, setSearchingOrigin] = useState(false);
  const [searchingDestination, setSearchingDestination] = useState(false);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  const handleCurrentLocation = async () => {
    setLoadingLocation(true);
    setErrorMessage(null);

    try {
      const coordinate = await requestCurrentLocation();
      setOrigin(coordinate);
      setRoutes([]);
      setSelectedRouteId(null);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to obtain your current location.',
      );
    } finally {
      setLoadingLocation(false);
    }
  };

  const handleOriginSearch = async () => {
    const address = originQuery.trim();
    if (!address) {
      setErrorMessage('Enter a starting address to search.');
      return;
    }
    if (!currentUser) {
      setErrorMessage('Sign in to search for a starting address.');
      return;
    }

    setSearchingOrigin(true);
    setErrorMessage(null);
    setOrigin(null);
    setRoutes([]);
    setSelectedRouteId(null);

    try {
      const token = await currentUser.getIdToken();
      const result = await searchDestination(address, token);
      setOrigin(result.coordinate);
      setOriginQuery(result.formattedAddress);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to find that starting address.',
      );
    } finally {
      setSearchingOrigin(false);
    }
  };

  const handleDestinationSearch = async () => {
    const address = destinationQuery.trim();
    if (!address) {
      setErrorMessage('Enter a destination to search.');
      return;
    }
    if (!currentUser) {
      setErrorMessage('Sign in to search destinations and calculate routes.');
      return;
    }

    setSearchingDestination(true);
    setErrorMessage(null);
    setDestination(null);
    setRoutes([]);
    setSelectedRouteId(null);

    try {
      const token = await currentUser.getIdToken();
      const result = await searchDestination(address, token);
      setDestination(result.coordinate);
      setFormattedDestination(result.formattedAddress);
      setDestinationQuery(result.formattedAddress);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to find that destination.',
      );
    } finally {
      setSearchingDestination(false);
    }
  };

  const handleCalculateRoutes = async () => {
    if (!origin) {
      setErrorMessage('Set your starting point before searching for routes.');
      return;
    }
    if (!destination) {
      setErrorMessage('Search and select a destination first.');
      return;
    }
    if (!currentUser) {
      setErrorMessage('Sign in to calculate routes.');
      return;
    }

    setLoadingRoutes(true);
    setErrorMessage(null);

    try {
      const token = await currentUser.getIdToken();
      const result = await calculateRoutes(
        { origin, destination, mode: 'ALL' },
        token,
      );
      setRoutes(result);
      setSelectedRouteId(result[0]?.id ?? null);
    } catch (error) {
      setRoutes([]);
      setSelectedRouteId(null);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to calculate routes.',
      );
    } finally {
      setLoadingRoutes(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Text style={styles.heading}>Route Map</Text>
        <Text style={styles.subtitle}>
          Compare Google driving routes. Safety scores are not available yet.
        </Text>
      </View>

      <View style={styles.mapContainer}>
        <RouteMap
          origin={origin}
          destination={destination}
          routes={routes}
          selectedRouteId={selectedRouteId}
          onRouteSelect={setSelectedRouteId}
        />
      </View>

      <ScrollView
        style={styles.panelScroll}
        contentContainerStyle={styles.panel}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          accessibilityRole="button"
          style={[styles.secondaryButton, loadingLocation && styles.disabled]}
          onPress={handleCurrentLocation}
          disabled={loadingLocation}
        >
          <Text style={styles.secondaryButtonText}>
            {loadingLocation ? 'Getting location...' : 'Use my current location'}
          </Text>
        </Pressable>

        <Text style={styles.status}>
          {origin
            ? `Starting point: ${origin.latitude.toFixed(5)}, ${origin.longitude.toFixed(5)}`
            : 'Choose your current location or search a starting address.'}
        </Text>

        <View style={styles.destinationSearch}>
          <TextInput
            accessibilityLabel="Starting address"
            style={styles.destinationInput}
            placeholder="Or search a starting address"
            placeholderTextColor="#82918A"
            value={originQuery}
            onChangeText={(value) => {
              setOriginQuery(value);
              setOrigin(null);
              setRoutes([]);
              setSelectedRouteId(null);
              setErrorMessage(null);
            }}
            onSubmitEditing={handleOriginSearch}
            returnKeyType="search"
          />
          <Pressable
            accessibilityRole="button"
            style={[
              styles.searchButton,
              searchingOrigin && styles.disabled,
            ]}
            onPress={handleOriginSearch}
            disabled={searchingOrigin}
          >
            <Text style={styles.searchButtonText}>
              {searchingOrigin ? 'Searching...' : 'Set origin'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.destinationSearch}>
          <TextInput
            accessibilityLabel="Destination"
            style={styles.destinationInput}
            placeholder="Search destination address or place"
            placeholderTextColor="#82918A"
            value={destinationQuery}
            onChangeText={(value) => {
              setDestinationQuery(value);
              setDestination(null);
              setFormattedDestination('');
              setRoutes([]);
              setSelectedRouteId(null);
              setErrorMessage(null);
            }}
            onSubmitEditing={handleDestinationSearch}
            returnKeyType="search"
          />
          <Pressable
            accessibilityRole="button"
            style={[
              styles.searchButton,
              searchingDestination && styles.disabled,
            ]}
            onPress={handleDestinationSearch}
            disabled={searchingDestination}
          >
            <Text style={styles.searchButtonText}>
              {searchingDestination ? 'Searching...' : 'Search'}
            </Text>
          </Pressable>
        </View>

        {formattedDestination ? (
          <Text style={styles.status}>
            Destination: {formattedDestination}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          style={[
            styles.primaryButton,
            (loadingRoutes || !origin || !destination || !currentUser) &&
              styles.disabled,
          ]}
          onPress={handleCalculateRoutes}
          disabled={loadingRoutes || !origin || !destination || !currentUser}
        >
          <Text style={styles.primaryButtonText}>
            {loadingRoutes ? 'Calculating routes...' : 'Find driving routes'}
          </Text>
        </Pressable>

        {!currentUser ? (
          <View>
            <Text style={styles.status}>
              Sign in is required to search places and calculate routes.
            </Text>
            <Pressable onPress={() => router.push('/login')}>
              <Text style={styles.signInLink}>Sign in</Text>
            </Pressable>
          </View>
        ) : null}

        {errorMessage ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {errorMessage}
          </Text>
        ) : null}

        {routes.length > 0 ? (
          <View style={styles.routeList}>
            <Text style={styles.routeListHeading}>Route alternatives</Text>
            {routes.map((route) => {
              const selected = route.id === selectedRouteId;
              return (
                <Pressable
                  key={route.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[
                    styles.routeCard,
                    selected && styles.routeCardSelected,
                  ]}
                  onPress={() => setSelectedRouteId(route.id)}
                >
                  <View style={styles.routeCardText}>
                    <Text style={styles.routeName}>
                      {route.name}
                      {selected ? ' · Selected' : ''}
                    </Text>
                    <Text style={styles.routeMeta}>
                      {formatDuration(route.durationSeconds)} ·{' '}
                      {formatDistance(route.distanceMeters)}
                    </Text>
                    <Text style={styles.routeRisk}>
                      Safety assessment unavailable
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <Text style={styles.disclaimer}>
          Driving routes are provided by Google Maps. They are not yet assessed
          by a safety model and should not be interpreted as safety
          recommendations.
        </Text>
      </ScrollView>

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
    paddingBottom: 12,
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
    minHeight: 240,
  },
  panelScroll: {
    maxHeight: '48%',
  },
  panel: {
    padding: 18,
    gap: 10,
  },
  secondaryButton: {
    backgroundColor: '#E0EFEA',
    borderRadius: 12,
    padding: 13,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#087F6B',
    fontSize: 14,
    fontWeight: '800',
  },
  destinationSearch: {
    flexDirection: 'row',
    gap: 8,
  },
  destinationInput: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E9E5',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: '#183D34',
    fontSize: 13,
  },
  searchButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#087F6B',
    borderRadius: 11,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  searchButtonText: {
    color: '#087F6B',
    fontSize: 13,
    fontWeight: '800',
  },
  primaryButton: {
    backgroundColor: '#087F6B',
    borderRadius: 12,
    padding: 15,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.55,
  },
  status: {
    color: '#405D52',
    fontSize: 12,
    lineHeight: 18,
  },
  signInLink: {
    color: '#087F6B',
    fontWeight: '800',
    marginTop: 5,
  },
  errorText: {
    color: '#C83E42',
    fontSize: 12,
    lineHeight: 18,
  },
  routeList: {
    gap: 8,
  },
  routeListHeading: {
    color: '#183D34',
    fontSize: 15,
    fontWeight: '800',
  },
  routeCard: {
    borderWidth: 1,
    borderColor: '#E0E9E5',
    borderRadius: 11,
    padding: 12,
    backgroundColor: '#FFFFFF',
  },
  routeCardSelected: {
    borderColor: '#087F6B',
    backgroundColor: '#F0F7F4',
  },
  routeCardText: {
    gap: 3,
  },
  routeName: {
    color: '#183D34',
    fontWeight: '800',
    fontSize: 13,
  },
  routeMeta: {
    color: '#405D52',
    fontSize: 12,
  },
  routeRisk: {
    color: '#82918A',
    fontSize: 11,
  },
  disclaimer: {
    color: '#82918A',
    fontSize: 11,
    lineHeight: 17,
  },
});
