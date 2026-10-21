import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { calculateRoutes, searchDestination, startJourney } from '../services/routes';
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

function getRiskColor(level: string, score: number | null): string {
  if (score !== null && score !== undefined) {
    if (score >= 75) return '#16865D';
    if (score >= 55) return '#D59A19';
    if (score >= 38) return '#D86B32';
    return '#C83E42';
  }
  switch (level) {
    case 'LOWER':
      return '#16865D';
    case 'MODERATE':
      return '#D59A19';
    case 'ELEVATED':
      return '#D86B32';
    case 'HIGH':
      return '#C83E42';
    default:
      return '#6C757D';
  }
}

export default function MapScreen() {
  const params = useLocalSearchParams<{
    originLat?: string;
    originLng?: string;
    destinationLat?: string;
    destinationLng?: string;
    destQuery?: string;
  }>();
  const router = useRouter();

  const [origin, setOrigin] = useState<Coordinate | null>(() =>
    parseCoordinate(params.originLat, params.originLng),
  );
  const [destination, setDestination] = useState<Coordinate | null>(() =>
    parseCoordinate(params.destinationLat, params.destinationLng),
  );
  const [originQuery, setOriginQuery] = useState('');
  const [destinationQuery, setDestinationQuery] = useState(params.destQuery || '');
  const [formattedDestination, setFormattedDestination] = useState('');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [searchingOrigin, setSearchingOrigin] = useState(false);
  const [searchingDestination, setSearchingDestination] = useState(false);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [startingJourney, setStartingJourney] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  // Auto geocode if destination query passed via params
  useEffect(() => {
    if (params.destQuery && currentUser && !destination) {
      handleDestinationSearch(params.destQuery);
    }
  }, [params.destQuery, currentUser]);

  const handleCurrentLocation = async () => {
    setLoadingLocation(true);
    setErrorMessage(null);

    try {
      const coordinate = await requestCurrentLocation();
      setOrigin(coordinate);
      setOriginQuery('My Current GPS Location');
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

  const handleDestinationSearch = async (overrideQuery?: string) => {
    const address = (overrideQuery || destinationQuery).trim();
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
      // Auto select the recommended safest route or first route
      const recommended = result.find((r) => r.isRecommended) || result[0];
      setSelectedRouteId(recommended?.id ?? null);
    } catch (error) {
      setRoutes([]);
      setSelectedRouteId(null);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to calculate routes with risk assessment.',
      );
    } finally {
      setLoadingRoutes(false);
    }
  };

  const handleStartSafeNavigation = async () => {
    const selected = routes.find((r) => r.id === selectedRouteId);
    if (!selected || !origin || !destination || !currentUser) {
      Alert.alert('Selection Required', 'Please select a route to start navigation.');
      return;
    }

    setStartingJourney(true);
    try {
      const token = await currentUser.getIdToken();
      const journey = await startJourney(
        {
          source: origin,
          destination,
          selectedRouteId: selected.id,
          encodedPolyline: selected.encodedPolyline,
          routeCoordinates: selected.coordinates,
          safetyScore: selected.safetyScore,
          riskLevel: selected.riskLevel,
        },
        token,
      );

      router.push({
        pathname: '/journey' as any,
        params: {
          journeyId: journey.id,
          routeName: selected.name,
          source: originQuery || 'Current Location',
          destination: formattedDestination || destinationQuery || 'Destination',
          duration: formatDuration(selected.durationSeconds),
          safetyScore: String(selected.safetyScore || 85),
          riskLevel: selected.riskLevel,
        },
      });
    } catch (error) {
      Alert.alert(
        'Navigation Notice',
        'Could not register journey with backend, opening live preview.',
      );
      router.push({
        pathname: '/journey' as any,
        params: {
          routeName: selected.name,
          source: originQuery || 'Current Location',
          destination: formattedDestination || destinationQuery || 'Destination',
          duration: formatDuration(selected.durationSeconds),
          safetyScore: String(selected.safetyScore || 85),
          riskLevel: selected.riskLevel,
        },
      });
    } finally {
      setStartingJourney(false);
    }
  };

  const selectedRoute = routes.find((r) => r.id === selectedRouteId);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Text style={styles.heading}>Safe Route Navigation</Text>
        <Text style={styles.subtitle}>
          AI-evaluated routes ranked by lighting, crowd density, and incident history.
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
        {/* Origin control */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>ORIGIN (STARTING POINT)</Text>
          <View style={styles.row}>
            <TextInput
              style={styles.inputField}
              placeholder="Enter starting location..."
              placeholderTextColor="#9AA6A1"
              value={originQuery}
              onChangeText={setOriginQuery}
              onSubmitEditing={handleOriginSearch}
              returnKeyType="search"
            />
            <Pressable
              style={[styles.smallButton, searchingOrigin && styles.disabled]}
              onPress={handleOriginSearch}
              disabled={searchingOrigin}
            >
              <Text style={styles.smallButtonText}>Search</Text>
            </Pressable>
          </View>
          <Pressable
            style={[styles.gpsButton, loadingLocation && styles.disabled]}
            onPress={handleCurrentLocation}
            disabled={loadingLocation}
          >
            <Text style={styles.gpsButtonText}>
              {loadingLocation ? 'Acquiring GPS...' : '📍 Use Current GPS Location'}
            </Text>
          </Pressable>
        </View>

        {/* Destination control */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>DESTINATION</Text>
          <View style={styles.row}>
            <TextInput
              style={styles.inputField}
              placeholder="Enter destination (e.g. Egmore, Central)..."
              placeholderTextColor="#9AA6A1"
              value={destinationQuery}
              onChangeText={setDestinationQuery}
              onSubmitEditing={() => handleDestinationSearch()}
              returnKeyType="search"
            />
            <Pressable
              style={[styles.smallButton, searchingDestination && styles.disabled]}
              onPress={() => handleDestinationSearch()}
              disabled={searchingDestination}
            >
              <Text style={styles.smallButtonText}>
                {searchingDestination ? '...' : 'Search'}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Calculate button */}
        <Pressable
          accessibilityRole="button"
          style={[
            styles.calculateButton,
            (loadingRoutes || !origin || !destination || !currentUser) &&
              styles.disabled,
          ]}
          onPress={handleCalculateRoutes}
          disabled={loadingRoutes || !origin || !destination || !currentUser}
        >
          {loadingRoutes ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color="#FFFFFF" size="small" />
              <Text style={styles.calculateButtonText}>Evaluating Route Safety with AI...</Text>
            </View>
          ) : (
            <Text style={styles.calculateButtonText}>
              🛡️ Search Routes & Assess Safety
            </Text>
          )}
        </Pressable>

        {!currentUser ? (
          <View style={styles.authNotice}>
            <Text style={styles.authNoticeText}>
              Please sign in to search locations and calculate safe routes.
            </Text>
            <Pressable onPress={() => router.push('/login' as never)}>
              <Text style={styles.signInLink}>Sign In to Continue</Text>
            </Pressable>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {/* Routes Assessment Cards */}
        {routes.length > 0 ? (
          <View style={styles.routeListContainer}>
            <Text style={styles.sectionHeading}>
              Route Risk Assessments ({routes.length} Alternatives)
            </Text>
            {routes.map((route) => {
              const selected = route.id === selectedRouteId;
              const riskColor = getRiskColor(route.riskLevel, route.safetyScore);

              return (
                <Pressable
                  key={route.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[
                    styles.routeCard,
                    selected && styles.routeCardSelected,
                    route.isRecommended && styles.routeCardRecommended,
                  ]}
                  onPress={() => setSelectedRouteId(route.id)}
                >
                  {route.isRecommended ? (
                    <View style={styles.recommendedBadge}>
                      <Text style={styles.recommendedBadgeText}>
                        ⭐ RECOMMENDED SAFEST ROUTE
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.cardHeaderRow}>
                    <View>
                      <Text style={styles.routeNameText}>{route.name}</Text>
                      <Text style={styles.routeMetaText}>
                        {formatDuration(route.durationSeconds)} ·{' '}
                        {formatDistance(route.distanceMeters)}
                      </Text>
                    </View>

                    <View style={[styles.scoreBadge, { borderColor: riskColor }]}>
                      <Text style={[styles.scoreNumber, { color: riskColor }]}>
                        {route.safetyScore !== null ? Math.round(route.safetyScore) : '--'}
                      </Text>
                      <Text style={styles.scoreScale}>/100</Text>
                      <Text style={[styles.riskLevelText, { color: riskColor }]}>
                        {route.riskLevel}
                      </Text>
                    </View>
                  </View>

                  {/* Context Factor Breakdown */}
                  {route.factorBreakdown ? (
                    <View style={styles.breakdownRow}>
                      <View style={styles.factorItem}>
                        <Text style={styles.factorLabel}>Lighting</Text>
                        <Text style={styles.factorValue}>
                          {Math.round((route.factorBreakdown.lighting_level ?? 0.7) * 100)}%
                        </Text>
                      </View>
                      <View style={styles.factorItem}>
                        <Text style={styles.factorLabel}>Crowd</Text>
                        <Text style={styles.factorValue}>
                          {Math.round((1 - (route.factorBreakdown.crowd_risk ?? 0.4)) * 100)}%
                        </Text>
                      </View>
                      <View style={styles.factorItem}>
                        <Text style={styles.factorLabel}>Emergency</Text>
                        <Text style={styles.factorValue}>
                          {Math.round((route.factorBreakdown.emergency_access ?? 0.6) * 100)}%
                        </Text>
                      </View>
                      <View style={styles.factorItem}>
                        <Text style={styles.factorLabel}>Incidents</Text>
                        <Text style={[styles.factorValue, { color: (route.factorBreakdown.incident_factor ?? 0) > 0.3 ? '#C83E42' : '#16865D' }]}>
                          {Math.round((route.factorBreakdown.incident_factor ?? 0) * 100)}%
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {/* Recommendations */}
                  {route.recommendations && route.recommendations.length > 0 ? (
                    <View style={styles.recommendationContainer}>
                      {route.recommendations.map((rec, rIdx) => (
                        <Text key={rIdx} style={styles.recItem}>
                          • {rec}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </Pressable>
              );
            })}

            {/* Start Navigation Action */}
            {selectedRoute ? (
              <Pressable
                style={[styles.navigateButton, startingJourney && styles.disabled]}
                onPress={handleStartSafeNavigation}
                disabled={startingJourney}
              >
                <Text style={styles.navigateButtonText}>
                  {startingJourney
                    ? 'Preparing Navigation...'
                    : `Start Navigation via ${selectedRoute.name} (${formatDuration(selectedRoute.durationSeconds)})`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.disclaimerText}>
          Route safety predictions are generated through AI contextual risk modeling.
          Travel with awareness and contact emergency services (112) in critical situations.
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
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 8,
  },
  heading: {
    color: '#13352C',
    fontSize: 22,
    fontWeight: '800',
  },
  subtitle: {
    color: '#657771',
    marginTop: 4,
    fontSize: 12,
  },
  mapContainer: {
    height: 250,
    marginHorizontal: 14,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#D8E5E0',
  },
  panelScroll: {
    flex: 1,
  },
  panel: {
    padding: 16,
    gap: 12,
  },
  inputCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2EBE7',
    gap: 8,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#087F6B',
    letterSpacing: 0.5,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  inputField: {
    flex: 1,
    backgroundColor: '#F7FAF9',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DCE7E2',
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: '#183D34',
  },
  smallButton: {
    backgroundColor: '#087F6B',
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smallButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  gpsButton: {
    backgroundColor: '#E8F5F1',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  gpsButtonText: {
    color: '#087F6B',
    fontSize: 12,
    fontWeight: '700',
  },
  calculateButton: {
    backgroundColor: '#087F6B',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: '#087F6B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  calculateButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  disabled: {
    opacity: 0.55,
  },
  authNotice: {
    backgroundColor: '#FFF8E6',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F1DC9B',
    alignItems: 'center',
  },
  authNoticeText: {
    color: '#7D5A07',
    fontSize: 13,
    marginBottom: 6,
  },
  signInLink: {
    color: '#087F6B',
    fontWeight: '800',
    fontSize: 13,
  },
  errorBanner: {
    backgroundColor: '#FDECEC',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#F8B4B4',
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 12,
  },
  routeListContainer: {
    gap: 12,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: '#13352C',
    marginTop: 4,
  },
  routeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#E2EBE7',
    gap: 8,
  },
  routeCardSelected: {
    borderColor: '#087F6B',
    backgroundColor: '#FAFCFB',
  },
  routeCardRecommended: {
    borderLeftWidth: 5,
    borderLeftColor: '#16865D',
  },
  recommendedBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#E6F4EA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 4,
  },
  recommendedBadgeText: {
    color: '#137333',
    fontSize: 10,
    fontWeight: '800',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  routeNameText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#183D34',
  },
  routeMetaText: {
    fontSize: 13,
    color: '#657771',
    marginTop: 2,
  },
  scoreBadge: {
    borderWidth: 2,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    minWidth: 70,
  },
  scoreNumber: {
    fontSize: 18,
    fontWeight: '900',
    lineHeight: 20,
  },
  scoreScale: {
    fontSize: 9,
    color: '#8A9994',
    fontWeight: '600',
  },
  riskLevelText: {
    fontSize: 10,
    fontWeight: '800',
    marginTop: 2,
  },
  breakdownRow: {
    flexDirection: 'row',
    backgroundColor: '#F5F8F7',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    justifyContent: 'space-between',
    marginTop: 4,
  },
  factorItem: {
    alignItems: 'center',
  },
  factorLabel: {
    fontSize: 10,
    color: '#70817B',
    fontWeight: '600',
  },
  factorValue: {
    fontSize: 12,
    fontWeight: '800',
    color: '#183D34',
    marginTop: 2,
  },
  recommendationContainer: {
    backgroundColor: '#F8FAF9',
    borderRadius: 8,
    padding: 8,
    gap: 4,
  },
  recItem: {
    fontSize: 11,
    color: '#495954',
    lineHeight: 15,
  },
  navigateButton: {
    backgroundColor: '#16865D',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: '#16865D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
    marginTop: 4,
  },
  navigateButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  disclaimerText: {
    fontSize: 11,
    color: '#8E9E98',
    textAlign: 'center',
    lineHeight: 16,
    marginTop: 8,
    marginBottom: 20,
  },
});
