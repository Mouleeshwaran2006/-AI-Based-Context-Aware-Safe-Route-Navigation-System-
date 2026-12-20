import React, { useEffect, useState } from 'react';
import {
  Image,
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
import {
  calculateRoutes,
  getHistoricalFeedback,
  getHistoricalIncidents,
  searchDestination,
} from '../services/routes';
import { dataLabel, dataNotice } from '../services/dataNotice';
import { setJourneySession } from '../services/journeySession';
import { getHeatmap } from '../services/routes';
import PhotoViewer from '../components/photos/PhotoViewer';
import { absoluteUrl, getPhotosAlongRoute, type RoutePhoto } from '../services/photos';
import { getRiskLabel } from '../services/safety';
import type {
  TravelMode,
  HeatmapData,
  AiStatus,
  Coordinate,
  HistoricalIncident,
  RoadSafetyFeedback,
  RouteOption,
} from '../types/route';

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
    from?: string;
    to?: string;
    auto?: string;
  }>();
  const router = useRouter();

  const [origin, setOrigin] = useState<Coordinate | null>(() =>
    parseCoordinate(params.originLat, params.originLng) || {
      latitude: 13.0827,
      longitude: 80.2707,
    },
  );
  const [destination, setDestination] = useState<Coordinate | null>(() =>
    parseCoordinate(params.destinationLat, params.destinationLng) || {
      latitude: 13.04,
      longitude: 80.25,
    },
  );
  const [originQuery, setOriginQuery] = useState('Central Railway Station, Chennai');
  const [destinationQuery, setDestinationQuery] = useState('T Nagar, Chennai');
  const [formattedDestination, setFormattedDestination] = useState('T Nagar, Chennai');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [searchingOrigin, setSearchingOrigin] = useState(false);
  const [searchingDestination, setSearchingDestination] = useState(false);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [travelMode, setTravelMode] = useState<TravelMode>('DRIVE');
  const [routePhotos, setRoutePhotos] = useState<RoutePhoto[]>([]);
  const [openPhoto, setOpenPhoto] = useState<RoutePhoto | null>(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmap, setHeatmap] = useState<HeatmapData | null>(null);
  const [heatmapNote, setHeatmapNote] = useState<string | null>(null);

  // Historical Safety Data states
  const [showHistoricalData, setShowHistoricalData] = useState(false);
  const [historicalIncidents, setHistoricalIncidents] = useState<HistoricalIncident[]>([]);
  const [historicalFeedback, setHistoricalFeedback] = useState<RoadSafetyFeedback[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  // Automatically calculate initial routes on mount if coordinates exist
  useEffect(() => {
    if (params.auto === '1' && params.from && params.to) {
      void searchAndCalculate(params.from, params.to);
      return;
    }
    if (origin && destination && routes.length === 0) {
      handleCalculateRoutes();
    }
  }, []);

  // Safety heatmap: loaded on demand for the area around the current trip
  useEffect(() => {
    if (!showHeatmap || !origin || !destination) {
      setHeatmap(null);
      return;
    }
    let cancelled = false;
    setHeatmapNote(null);
    getHeatmap([origin, destination], undefined, travelMode)
      .then((data) => {
        if (!cancelled) setHeatmap(data);
      })
      .catch((error: Error) => {
        if (cancelled) return;
        setHeatmap(null);
        setHeatmapNote(error.message || 'The heatmap could not be loaded.');
      });
    return () => {
      cancelled = true;
    };
  }, [showHeatmap, origin, destination, travelMode]);

  // Community photos along the selected route (approved by reviewers); optional enrichment
  useEffect(() => {
    const selected = routes.find((r) => r.id === selectedRouteId);
    if (!selected?.encodedPolyline) {
      setRoutePhotos([]);
      return;
    }
    let cancelled = false;
    getPhotosAlongRoute(selected.encodedPolyline)
      .then((photos) => {
        if (!cancelled) setRoutePhotos(photos);
      })
      .catch(() => {
        if (!cancelled) setRoutePhotos([]);
      });
    return () => {
      cancelled = true;
    };
  }, [routes, selectedRouteId]);

  const changeTravelMode = (mode: TravelMode) => {
    if (mode === travelMode) return;
    setTravelMode(mode);
    setHeatmap(null);
    if (origin && destination) void handleCalculateRoutes(mode);
  };

  /** Home screen hand-off: geocode both addresses (free OpenStreetMap search), then plan routes. */
  const searchAndCalculate = async (fromText: string, toText: string) => {
    setLoadingRoutes(true);
    setErrorMessage(null);
    setOriginQuery(fromText);
    setDestinationQuery(toText);
    try {
      const token = currentUser ? await currentUser.getIdToken() : undefined;
      const from = await searchDestination(fromText, token);
      const to = await searchDestination(toText, token);
      setOrigin(from.coordinate);
      setOriginQuery(from.formattedAddress);
      setDestination(to.coordinate);
      setFormattedDestination(to.formattedAddress);
      setDestinationQuery(to.formattedAddress);
      const result = await calculateRoutes({ origin: from.coordinate, destination: to.coordinate, mode: 'ALL', travelMode }, token);
      setRoutes(result.routes);
      setAiExplanation(result.aiExplanation);
      setAiStatus(result.aiStatus);
      setSelectedRouteId(result.recommendedRouteId || (result.routes[0]?.id ?? null));
    } catch (error) {
      setRoutes([]);
      setSelectedRouteId(null);
      setErrorMessage(error instanceof Error ? error.message : 'Unable to plan this journey.');
    } finally {
      setLoadingRoutes(false);
    }
  };

  const handleCurrentLocation = async () => {
    setLoadingLocation(true);
    setErrorMessage(null);

    try {
      const coordinate = await requestCurrentLocation();
      setOrigin(coordinate);
      setOriginQuery(`${coordinate.latitude.toFixed(4)}, ${coordinate.longitude.toFixed(4)}`);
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

    setSearchingOrigin(true);
    setErrorMessage(null);

    try {
      const token = currentUser ? await currentUser.getIdToken() : undefined;
      const result = await searchDestination(address, token);
      setOrigin(result.coordinate);
      setOriginQuery(result.formattedAddress);
      setRoutes([]);
      setSelectedRouteId(null);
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

    setSearchingDestination(true);
    setErrorMessage(null);

    try {
      const token = currentUser ? await currentUser.getIdToken() : undefined;
      const result = await searchDestination(address, token);
      setDestination(result.coordinate);
      setFormattedDestination(result.formattedAddress);
      setDestinationQuery(result.formattedAddress);
      setRoutes([]);
      setSelectedRouteId(null);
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

  const handleCalculateRoutes = async (modeOverride?: TravelMode) => {
    const mode = modeOverride ?? travelMode;
    if (!origin) {
      setErrorMessage('Set your starting point before searching for routes.');
      return;
    }
    if (!destination) {
      setErrorMessage('Search and select a destination first.');
      return;
    }

    setLoadingRoutes(true);
    setErrorMessage(null);

    try {
      const token = currentUser ? await currentUser.getIdToken() : undefined;
      const result = await calculateRoutes(
        { origin, destination, mode: 'ALL', travelMode: mode },
        token,
      );
      setRoutes(result.routes);
      setAiExplanation(result.aiExplanation);
      setAiStatus(result.aiStatus);
      setSelectedRouteId(result.recommendedRouteId || (result.routes[0]?.id ?? null));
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

  const loadHistoricalData = async () => {
    setLoadingHistory(true);
    try {
      const [incidents, feedback] = await Promise.all([
        getHistoricalIncidents({ limit: 10 }),
        getHistoricalFeedback({ limit: 10 }),
      ]);
      setHistoricalIncidents(incidents);
      setHistoricalFeedback(feedback);
      setShowHistoricalData(true);
    } catch {
      setShowHistoricalData(true);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleStartNavigation = () => {
    const route = routes.find((r) => r.id === selectedRouteId) || routes[0];
    if (!route) return;

    if (!origin || !destination) return;

    // The journey screen reads the full route (geometry, steps, safety details) from memory
    setJourneySession({
      travelMode,
      route,
      origin,
      destination,
      originLabel: originQuery || 'Current location',
      destinationLabel: formattedDestination || destinationQuery || 'Destination',
      aiExplanation,
      aiStatus,
    });
    router.push('/journey');
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={styles.heading}>Route Map</Text>
          <Pressable
            style={styles.historyPill}
            onPress={() => {
              if (!showHistoricalData) {
                loadHistoricalData();
              } else {
                setShowHistoricalData(false);
              }
            }}
          >
            <Text style={styles.historyPillText}>
              {loadingHistory
                ? 'Loading history...'
                : showHistoricalData
                ? 'Hide Historical Data'
                : '🛡️ Historical Safety Data'}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.subtitle}>
          Compare safe driving routes assessed by lighting and verified community feedback.
        </Text>
      </View>

      <View style={styles.mapContainer}>
        <RouteMap
          origin={origin}
          destination={destination}
          routes={routes}
          selectedRouteId={selectedRouteId}
          onRouteSelect={setSelectedRouteId}
          heatmap={heatmap}
          photos={routePhotos}
          onPhotoSelect={(id) => setOpenPhoto(routePhotos.find((p) => p._id === id) ?? null)}
        />
      </View>

      <View style={styles.modeRow}>
        {(['DRIVE', 'WALK'] as TravelMode[]).map((mode) => (
          <Pressable
            key={mode}
            style={[styles.modeChip, travelMode === mode && styles.modeChipOn]}
            onPress={() => changeTravelMode(mode)}
          >
            <Text style={[styles.modeText, travelMode === mode && styles.modeTextOn]}>
              {mode === 'DRIVE' ? '🚗 Drive' : '🚶 Walk'}
            </Text>
          </Pressable>
        ))}
      </View>
      {travelMode === 'WALK' ? (
        <Text style={styles.walkNote}>
          Walking routes use OpenStreetMap footpaths, which can be incomplete in some areas. Prefer
          well-lit main roads and check the photos on the route.
        </Text>
      ) : null}

      <View style={styles.heatRow}>
        <Pressable
          style={[styles.heatChip, showHeatmap && styles.heatChipOn]}
          onPress={() => setShowHeatmap((on) => !on)}
        >
          <Text style={[styles.heatChipText, showHeatmap && styles.heatChipTextOn]}>
            {showHeatmap ? '● Safety heatmap on' : '○ Show safety heatmap'}
          </Text>
        </Pressable>
        {showHeatmap ? (
          <Text style={styles.heatNote}>
            {heatmapNote ?? 'Green = lower estimated risk, red = higher. Estimates, not guarantees.'}
          </Text>
        ) : null}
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
            {loadingLocation ? 'Getting location...' : '📍 Use my current location'}
          </Text>
        </Pressable>

        <View style={styles.destinationSearch}>
          <TextInput
            accessibilityLabel="Starting address"
            style={styles.destinationInput}
            placeholder="Starting address"
            placeholderTextColor="#82918A"
            value={originQuery}
            onChangeText={(value) => {
              setOriginQuery(value);
              setErrorMessage(null);
            }}
            onSubmitEditing={handleOriginSearch}
            returnKeyType="search"
          />
          <Pressable
            accessibilityRole="button"
            style={[styles.searchButton, searchingOrigin && styles.disabled]}
            onPress={handleOriginSearch}
            disabled={searchingOrigin}
          >
            <Text style={styles.searchButtonText}>
              {searchingOrigin ? '...' : 'Set Origin'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.destinationSearch}>
          <TextInput
            accessibilityLabel="Destination"
            style={styles.destinationInput}
            placeholder="Destination address"
            placeholderTextColor="#82918A"
            value={destinationQuery}
            onChangeText={(value) => {
              setDestinationQuery(value);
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
              {searchingDestination ? '...' : 'Set Dest'}
            </Text>
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          style={[
            styles.primaryButton,
            (loadingRoutes || !origin || !destination) && styles.disabled,
          ]}
          onPress={() => void handleCalculateRoutes()}
          disabled={loadingRoutes || !origin || !destination}
        >
          <Text style={styles.primaryButtonText}>
            {loadingRoutes ? 'Calculating safe routes...' : 'Find safe routes'}
          </Text>
        </Pressable>

        {errorMessage ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {errorMessage}
          </Text>
        ) : null}

        {/* Start Navigation Action Button */}
        {routes.length > 0 && selectedRouteId ? (
          <Pressable
            accessibilityRole="button"
            style={styles.startNavigationButton}
            onPress={handleStartNavigation}
          >
            <Text style={styles.startNavigationText}>
              🧭 Start Safe Navigation
            </Text>
          </Pressable>
        ) : null}

        {/* Historical Safety Data Drawer */}
        {showHistoricalData && (
          <View style={styles.historicalCard}>
            <Text style={styles.historicalHeading}>
              Historical Safety Records & Incident Logs
            </Text>
            <Text style={styles.historicalSubtitle}>
              Logged safety hazards and verified incidents in this zone:
            </Text>

            {historicalIncidents.map((item, idx) => (
              <View key={item._id || idx} style={styles.historyItemRow}>
                <View style={styles.historyBadge}>
                  <Text style={styles.historyBadgeText}>
                    {item.category.replace('_', ' ').toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.historyDescription}>
                    {item.description}
                  </Text>
                  <Text style={styles.historyTime}>
                    Logged on {new Date(item.occurredAt).toLocaleDateString()}
                  </Text>
                </View>
              </View>
            ))}

            <Text style={[styles.historicalHeading, { marginTop: 12 }]}>
              Recent Community Road Feedback
            </Text>
            {historicalFeedback.map((fb, idx) => (
              <View key={fb._id || idx} style={styles.feedbackItemRow}>
                <Text style={styles.feedbackRoad}>
                  {fb.roadName} · {fb.safetyScore}/5 ★
                </Text>
                {fb.comment ? (
                  <Text style={styles.feedbackComment}>"{fb.comment}"</Text>
                ) : null}
                <Text style={styles.feedbackMeta}>
                  Lighting: {fb.lighting} · Condition: {fb.roadCondition}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* AI Route Recommendation Box */}
        {aiExplanation ? (
          <View style={styles.aiRecommendationCard}>
            <View style={styles.aiHeaderRow}>
              <Text style={styles.aiBadge}>🤖 SAFETY ASSESSMENT</Text>
              <Text style={styles.aiSubBadge}>{dataLabel(aiStatus)}</Text>
            </View>
            <Text style={styles.aiExplanationText}>{aiExplanation}</Text>
            {dataNotice(aiStatus) ? (
              <Text style={styles.aiExplanationText}>{dataNotice(aiStatus)}</Text>
            ) : null}
          </View>
        ) : null}

        {/* Route Alternatives Selection List */}
        {routePhotos.length > 0 ? (
          <View style={styles.photoStrip}>
            <Text style={styles.photoStripTitle}>📷 Photos along this route ({routePhotos.length})</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {routePhotos.map((photo) => (
                <Pressable key={photo._id} onPress={() => setOpenPhoto(photo)} style={styles.photoThumbWrap}>
                  <Image source={{ uri: absoluteUrl(photo.thumbUrl) }} style={styles.photoThumb} />
                  <Text style={styles.photoThumbLabel} numberOfLines={1}>
                    {photo.roadName || 'Road photo'}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Text style={styles.photoStripNote}>
              Shared by the community and reviewed before showing. Conditions may have changed.
            </Text>
          </View>
        ) : null}

        {routes.length > 0 ? (
          <View style={styles.routeList}>
            <Text style={styles.routeListHeading}>Route alternatives</Text>
            {routes.map((route) => {
              const selected = route.id === selectedRouteId;
              const isLowerRisk = (route.safetyScore ?? 0) >= 80;
              const hasScore = route.safetyScore !== null && route.safetyScore !== undefined;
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
                    <View style={styles.routeNameRow}>
                      <Text style={styles.routeName}>
                        {route.name}
                        {selected ? ' · Selected' : ''}
                      </Text>
                      <View
                        style={[
                          styles.scorePill,
                          {
                            backgroundColor: !hasScore ? '#ECEFED' : isLowerRisk ? '#E6F4EA' : '#FEF3D6',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.scorePillText,
                            { color: !hasScore ? '#5E6B66' : isLowerRisk ? '#137333' : '#B06000' },
                          ]}
                        >
                          {hasScore ? `${route.safetyScore}/100 Safe` : 'No score'}
                        </Text>
                      </View>
                    </View>

                    {route.isRecommended ? (
                      <View style={styles.recommendedBadge}>
                        <Text style={styles.recommendedBadgeText}>
                          ✨ Recommended route
                        </Text>
                      </View>
                    ) : null}

                    <Text style={styles.routeMeta}>
                      ⏱️ {formatDuration(route.durationSeconds)} · 📏{' '}
                      {formatDistance(route.distanceMeters)}
                    </Text>
                    <Text style={styles.routeRisk}>
                      Risk Level: {getRiskLabel(route.safetyScore)}
                    </Text>

                    {route.warnings && route.warnings.length > 0 ? (
                      <View style={styles.warningsList}>
                        {route.warnings.map((w, wIdx) => (
                          <Text key={wIdx} style={styles.warningText}>
                            ⚠️ {w}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      <BottomNavigation />
      <PhotoViewer photo={openPhoto} onClose={() => setOpenPhoto(null)} />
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
    paddingTop: 10,
    paddingBottom: 8,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heading: {
    color: '#183D34',
    fontSize: 24,
    fontWeight: '800',
  },
  historyPill: {
    backgroundColor: '#E0EFEA',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#BFE0D6',
  },
  historyPillText: {
    color: '#087F6B',
    fontSize: 11,
    fontWeight: '700',
  },
  subtitle: {
    color: '#70817B',
    marginTop: 4,
    fontSize: 12,
  },
  modeRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingTop: 10 },
  modeChip: { borderRadius: 18, borderWidth: 1, borderColor: '#CFE0D9', paddingVertical: 8, paddingHorizontal: 16, backgroundColor: '#FFFFFF' },
  modeChipOn: { backgroundColor: '#087F6B', borderColor: '#087F6B' },
  modeText: { color: '#183D34', fontWeight: '800', fontSize: 13 },
  modeTextOn: { color: '#FFFFFF' },
  walkNote: { color: '#7A4B00', fontSize: 11, lineHeight: 16, paddingHorizontal: 20, paddingTop: 6 },
  photoStrip: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: '#E0E9E5' },
  photoStripTitle: { color: '#183D34', fontWeight: '900', fontSize: 14, marginBottom: 10 },
  photoThumbWrap: { marginRight: 10, width: 108 },
  photoThumb: { width: 108, height: 80, borderRadius: 10, backgroundColor: '#EAF2EF' },
  photoThumbLabel: { color: '#3C5A52', fontSize: 11, marginTop: 4 },
  photoStripNote: { color: '#82918A', fontSize: 10, marginTop: 8, fontStyle: 'italic' },
  heatRow: { paddingHorizontal: 20, paddingTop: 10, gap: 6 },
  heatChip: { alignSelf: 'flex-start', borderRadius: 18, borderWidth: 1, borderColor: '#CFE0D9', paddingVertical: 8, paddingHorizontal: 14, backgroundColor: '#FFFFFF' },
  heatChipOn: { backgroundColor: '#183D34', borderColor: '#183D34' },
  heatChipText: { color: '#183D34', fontWeight: '800', fontSize: 12 },
  heatChipTextOn: { color: '#FFFFFF' },
  heatNote: { color: '#70817B', fontSize: 11, lineHeight: 16 },
  mapContainer: {
    flex: 1,
    marginHorizontal: 14,
    minHeight: 250,
  },
  panelScroll: {
    maxHeight: '48%',
  },
  panel: {
    padding: 16,
    gap: 10,
  },
  secondaryButton: {
    backgroundColor: '#E0EFEA',
    borderRadius: 12,
    padding: 11,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#087F6B',
    fontSize: 13,
    fontWeight: '800',
  },
  destinationSearch: {
    flexDirection: 'row',
    gap: 8,
  },
  destinationInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4E2DD',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#183D34',
  },
  searchButton: {
    backgroundColor: '#183D34',
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  primaryButton: {
    backgroundColor: '#087F6B',
    borderRadius: 12,
    padding: 13,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  startNavigationButton: {
    backgroundColor: '#16865D',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    shadowColor: '#16865D',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  startNavigationText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  disabled: {
    opacity: 0.6,
  },
  errorText: {
    color: '#C83E42',
    fontSize: 12,
    textAlign: 'center',
  },
  routeList: {
    gap: 10,
    marginTop: 6,
  },
  routeListHeading: {
    color: '#183D34',
    fontSize: 14,
    fontWeight: '800',
  },
  routeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#DCE6E2',
  },
  routeCardSelected: {
    borderColor: '#087F6B',
    borderWidth: 2,
    backgroundColor: '#F3FAF7',
  },
  routeCardText: {
    gap: 4,
  },
  routeNameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  routeName: {
    color: '#183D34',
    fontSize: 14,
    fontWeight: '800',
  },
  scorePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  scorePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  routeMeta: {
    color: '#556660',
    fontSize: 12,
    fontWeight: '600',
  },
  routeRisk: {
    color: '#087F6B',
    fontSize: 11,
    fontWeight: '600',
  },
  historicalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#D4E2DD',
    gap: 8,
  },
  aiRecommendationCard: {
    backgroundColor: '#EAF6F1',
    borderLeftWidth: 4,
    borderLeftColor: '#087F6B',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  aiHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  aiBadge: {
    color: '#087F6B',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  aiSubBadge: {
    color: '#496057',
    fontSize: 10,
    fontWeight: '700',
  },
  aiExplanationText: {
    color: '#183D34',
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
  },
  recommendedBadge: {
    backgroundColor: '#087F6B',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  recommendedBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  warningsList: {
    marginTop: 4,
    gap: 2,
  },
  warningText: {
    color: '#C83E42',
    fontSize: 10,
    fontWeight: '600',
  },
  historicalHeading: {
    color: '#183D34',
    fontSize: 13,
    fontWeight: '800',
  },
  historicalSubtitle: {
    color: '#70817B',
    fontSize: 11,
    marginBottom: 4,
  },
  historyItemRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F4F2',
  },
  historyBadge: {
    backgroundColor: '#FDE8E8',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  historyBadgeText: {
    color: '#C83E42',
    fontSize: 9,
    fontWeight: '800',
  },
  historyDescription: {
    color: '#2D443E',
    fontSize: 11,
    fontWeight: '600',
  },
  historyTime: {
    color: '#8A9B95',
    fontSize: 10,
  },
  feedbackItemRow: {
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F4F2',
  },
  feedbackRoad: {
    color: '#183D34',
    fontSize: 11,
    fontWeight: '700',
  },
  feedbackComment: {
    color: '#4B6059',
    fontSize: 11,
    fontStyle: 'italic',
  },
  feedbackMeta: {
    color: '#7B8C86',
    fontSize: 10,
  },
});
