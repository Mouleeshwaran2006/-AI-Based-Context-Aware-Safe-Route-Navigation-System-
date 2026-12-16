import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import BottomNavigation from '../components/common/BottomNavigation';
import RouteMap from '../components/map/RouteMap';
import { connectSocket } from '../services/socket';
import {
  createJourney,
  getHistoricalFeedback,
  getHistoricalIncidents,
  submitRoadSafetyFeedback,
  updateJourney,
  withCoordinates,
} from '../services/routes';
import { getJourneySession } from '../services/journeySession';
import { getRiskLabel } from '../services/safety';
import { confirmAndSendSos } from '../services/sos';
import { formatDistance, formatDuration, haversineMeters, resamplePath } from '../utils/geo';
import type {
  Coordinate,
  HistoricalIncident,
  RiskUpdateEvent,
  RoadSafetyFeedback,
  RouteAlternativesEvent,
  RouteOption,
} from '../types/route';

const STEP_REACHED_METERS = 35;
const ARRIVAL_METERS = 40;
const FEEDBACK_PROMPT_GAP_MS = 90_000;
const DEMO_TICK_MS = 1500;
const DEMO_SPACING_METERS = 40;
const DEMO_DRIFT_DEGREES = 0.003; // ~330 m north of the route

const REASON_TEXT: Record<RouteAlternativesEvent['reason'], string> = {
  deviation: 'You have left the planned route.',
  risk_increase: 'Safety conditions ahead have worsened.',
  new_report: 'A new safety report was made near your route.',
};

export default function JourneyScreen() {
  const router = useRouter();
  const session = useMemo(() => getJourneySession(), []);

  const [route, setRoute] = useState<RouteOption | null>(session?.route ?? null);
  const [isActive, setIsActive] = useState(true);
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [monitoring, setMonitoring] = useState<'starting' | 'live' | 'offline'>('starting');
  const [monitorNote, setMonitorNote] = useState<string | null>(null);
  const [position, setPosition] = useState<Coordinate | null>(session?.origin ?? null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [distanceLeft, setDistanceLeft] = useState<number | null>(null);
  const [liveRisk, setLiveRisk] = useState<RiskUpdateEvent | null>(null);
  const [offer, setOffer] = useState<RouteAlternativesEvent | null>(null);
  const [offerRoutes, setOfferRoutes] = useState<RouteOption[]>([]);
  const [offerSelectedId, setOfferSelectedId] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);

  // Turn feedback popup
  const [feedbackModalVisible, setFeedbackModalVisible] = useState(false);
  const [feedbackRoadName, setFeedbackRoadName] = useState('');
  const [feedbackManeuver, setFeedbackManeuver] = useState('turn');
  const [feedbackTurnIndex, setFeedbackTurnIndex] = useState(0);
  const [feedbackRating, setFeedbackRating] = useState<number>(5);
  const [feedbackLighting, setFeedbackLighting] = useState<'well_lit' | 'dim' | 'dark'>('well_lit');
  const [feedbackCondition, setFeedbackCondition] = useState<'good' | 'moderate' | 'poor'>('good');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackMedia, setFeedbackMedia] = useState<string | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  // Historical data
  const [historicalIncidents, setHistoricalIncidents] = useState<HistoricalIncident[]>([]);
  const [recentFeedbacks, setRecentFeedbacks] = useState<RoadSafetyFeedback[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // Refs let long-lived callbacks (GPS, sockets, timers) see current values without re-subscribing
  const socketRef = useRef<ReturnType<typeof connectSocket> | null>(null);
  const routeRef = useRef<RouteOption | null>(route);
  const journeyIdRef = useRef<string | null>(null);
  const stepIndexRef = useRef(0);
  const arrivedRef = useRef(false);
  const lastPromptAtRef = useRef(0);
  const simPathRef = useRef<Coordinate[]>([]);
  const simIndexRef = useRef(0);
  const driftTicksRef = useRef(0);

  const steps = route?.steps ?? [];
  const currentStep = steps[Math.min(currentStepIndex, Math.max(steps.length - 1, 0))];
  const destination = session?.destination ?? null;

  const joinJourneyRoom = useCallback((id: string) => {
    const socket = socketRef.current;
    if (!socket) return;
    socket.emit('journey:join', { journeyId: id }, (ack?: { ok: boolean; message?: string }) => {
      if (ack?.ok) {
        setMonitoring('live');
        setMonitorNote(null);
      } else {
        setMonitoring('offline');
        setMonitorNote(ack?.message ?? 'Live safety monitoring could not start.');
      }
    });
  }, []);

  const finishJourney = useCallback(
    (kind: 'arrived' | 'ended') => {
      if (arrivedRef.current) return;
      arrivedRef.current = true;
      setIsActive(false);
      setDemo(false);
      const id = journeyIdRef.current;
      if (id) {
        updateJourney(id, { status: kind === 'arrived' ? 'completed' : 'cancelled' }).catch(() => null);
        socketRef.current?.emit('journey:leave', { journeyId: id });
      }
      if (kind === 'arrived') {
        Alert.alert('You have arrived', 'Your journey is complete. Stay safe!');
      }
    },
    [],
  );

  const promptFeedback = useCallback((stepIndex: number) => {
    const step = routeRef.current?.steps?.[stepIndex];
    if (!step || step.maneuver === 'arrive' || step.maneuver === 'depart') return;
    if (Date.now() - lastPromptAtRef.current < FEEDBACK_PROMPT_GAP_MS) return;
    lastPromptAtRef.current = Date.now();
    setFeedbackRoadName(step.roadName);
    setFeedbackManeuver(step.maneuver);
    setFeedbackTurnIndex(stepIndex);
    setFeedbackModalVisible(true);
  }, []);

  /** Single entry point for every position fix, real GPS or demo. */
  const onPosition = useCallback(
    (coord: Coordinate, accuracy?: number) => {
      setPosition(coord);
      const active = routeRef.current;
      if (!active || arrivedRef.current) return;

      const id = journeyIdRef.current;
      const socket = socketRef.current;
      if (id && socket?.connected) {
        socket.emit('location:update', {
          journeyId: id,
          latitude: coord.latitude,
          longitude: coord.longitude,
          ...(accuracy !== undefined ? { accuracy } : {}),
        });
      }

      if (session) {
        const toDestination = haversineMeters(coord, session.destination);
        setDistanceLeft(toDestination);
        if (toDestination <= ARRIVAL_METERS) {
          finishJourney('arrived');
          return;
        }
      }

      const list = active.steps ?? [];
      let index = stepIndexRef.current;
      while (
        index < list.length - 1 &&
        list[index].endLocation &&
        haversineMeters(coord, list[index].endLocation) < STEP_REACHED_METERS
      ) {
        index += 1;
      }
      if (index !== stepIndexRef.current) {
        stepIndexRef.current = index;
        setCurrentStepIndex(index);
        promptFeedback(index);
      }
    },
    [finishJourney, promptFeedback, session],
  );
  const onPositionRef = useRef(onPosition);
  onPositionRef.current = onPosition;

  // ---- start the journey on the server and listen for live safety events -----------------
  useEffect(() => {
    if (!session) return undefined;
    const socket = connectSocket();
    socketRef.current = socket;
    let cancelled = false;

    const onConnect = () => {
      if (journeyIdRef.current) joinJourneyRoom(journeyIdRef.current);
    };
    const onDisconnect = () => setMonitoring('offline');
    const onRisk = (event: RiskUpdateEvent) => setLiveRisk(event);
    const onDeviation = () => setLastSavedNotice('You seem to be off the planned route. Checking safer options...');
    const onAlternatives = (event: RouteAlternativesEvent) => {
      const routes = withCoordinates(event.routes, event.recommendedRouteId);
      setOffer(event);
      setOfferRoutes(routes);
      setOfferSelectedId(event.recommendedRouteId);
      Vibration.vibrate(400);
    };
    const onArrived = () => finishJourney('arrived');
    const onMonitorError = (event: { message?: string }) =>
      setLastSavedNotice(event?.message ?? 'Live safety monitoring hit a problem.');
    const onSafetyUpdate = (event: { roadName?: string }) =>
      setLastSavedNotice(`New safety report received${event?.roadName ? ` for ${event.roadName}` : ''}.`);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('route:risk_update', onRisk);
    socket.on('route:deviation', onDeviation);
    socket.on('route:alternatives', onAlternatives);
    socket.on('journey:arrived', onArrived);
    socket.on('journey:monitor_error', onMonitorError);
    socket.on('safety:update', onSafetyUpdate);

    (async () => {
      try {
        const r = session.route;
        const response = await createJourney({
          source: { ...session.origin, address: session.originLabel },
          destination: { ...session.destination, address: session.destinationLabel },
          selectedRouteId: r.id,
          routeName: r.name,
          safetyScore: r.safetyScore,
          riskLevel: r.riskLevel,
          distanceMeters: r.distanceMeters,
          durationSeconds: r.durationSeconds,
          encodedPolyline: r.encodedPolyline,
          steps: r.steps,
        });
        if (cancelled) return;
        const id: string = response.journey._id;
        journeyIdRef.current = id;
        setJourneyId(id);
        if (socket.connected) joinJourneyRoom(id);
      } catch (error) {
        if (cancelled) return;
        setMonitoring('offline');
        setMonitorNote(
          error instanceof Error
            ? `${error.message} Navigation still works, but live safety monitoring and SOS records need you to be signed in.`
            : 'Live safety monitoring is unavailable.',
        );
      }
    })();

    return () => {
      cancelled = true;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('route:risk_update', onRisk);
      socket.off('route:deviation', onDeviation);
      socket.off('route:alternatives', onAlternatives);
      socket.off('journey:arrived', onArrived);
      socket.off('journey:monitor_error', onMonitorError);
      socket.off('safety:update', onSafetyUpdate);
      if (journeyIdRef.current) socket.emit('journey:leave', { journeyId: journeyIdRef.current });
    };
  }, [session, joinJourneyRoom, finishJourney]);

  // ---- real GPS tracking (disabled while the demo driver is running) ---------------------
  useEffect(() => {
    if (!isActive || demo || !session) return undefined;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setLastSavedNotice('Location permission was denied. Use "Demo drive" to try navigation without GPS.');
        return;
      }
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 10, timeInterval: 2000 },
        (fix) =>
          onPositionRef.current(
            { latitude: fix.coords.latitude, longitude: fix.coords.longitude },
            fix.coords.accuracy ?? undefined,
          ),
      );
      if (cancelled) subscription.remove();
    })().catch(() => setLastSavedNotice('Could not start GPS tracking.'));

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [isActive, demo, session]);

  // ---- demo driver: replays the route as if you were driving it --------------------------
  useEffect(() => {
    if (!demo || !isActive || !route) return undefined;
    simPathRef.current = resamplePath(route.coordinates, DEMO_SPACING_METERS);
    simIndexRef.current = 0;
    const timer = setInterval(() => {
      const path = simPathRef.current;
      const i = simIndexRef.current;
      if (i >= path.length) {
        clearInterval(timer);
        return;
      }
      let point = path[i];
      if (driftTicksRef.current > 0) {
        driftTicksRef.current -= 1;
        point = { latitude: point.latitude + DEMO_DRIFT_DEGREES, longitude: point.longitude };
      } else {
        simIndexRef.current = i + 1;
      }
      onPositionRef.current(point, 8);
    }, DEMO_TICK_MS);
    return () => clearInterval(timer);
  }, [demo, isActive, route]);

  // ---- context data ------------------------------------------------------------------------
  useEffect(() => {
    getHistoricalIncidents({ limit: 10 }).then(setHistoricalIncidents).catch(() => null);
    getHistoricalFeedback({ limit: 5 }).then(setRecentFeedbacks).catch(() => null);
  }, []);

  const switchToRoute = (routeId: string) => {
    const chosen = offerRoutes.find((r) => r.id === routeId);
    if (!chosen) return;
    setRoute(chosen);
    routeRef.current = chosen;
    stepIndexRef.current = 0;
    setCurrentStepIndex(0);
    setOffer(null);
    setOfferRoutes([]);
    setLiveRisk(null);
    setLastSavedNotice(`Switched to ${chosen.name}.`);

    const id = journeyIdRef.current;
    if (id) {
      updateJourney(id, {
        selectedRouteId: chosen.id,
        routeName: chosen.name,
        safetyScore: chosen.safetyScore,
        riskLevel: chosen.riskLevel,
        distanceMeters: chosen.distanceMeters,
        durationSeconds: chosen.durationSeconds,
        encodedPolyline: chosen.encodedPolyline,
        steps: chosen.steps,
      })
        .then(() => {
          socketRef.current?.emit('journey:leave', { journeyId: id });
          joinJourneyRoom(id);
        })
        .catch((error: Error) => setLastSavedNotice(`Route changed here, but not saved online: ${error.message}`));
    }
  };

  const dismissOffer = () => {
    setOffer(null);
    setOfferRoutes([]);
  };

  /**
   * Request media permissions and pick a photo or video of the road condition or incident.
   */
  const handlePickImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Photo Access Needed',
          'Please allow access to your photos so you can attach road condition or incident images.',
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: true,
        quality: 0.7,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setFeedbackMedia(result.assets[0].uri);
      }
    } catch (err) {
      console.warn('Image picker error:', err);
    }
  };

  /**
   * Capture live incident photo using device camera.
   */
  const handleCaptureImage = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Camera Access Needed',
          'Please allow camera access to take a photo of the road incident.',
        );
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: true,
        quality: 0.7,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setFeedbackMedia(result.assets[0].uri);
      }
    } catch (err) {
      console.warn('Camera capture error:', err);
    }
  };

  /**
   * Saves the road feedback. Failure is shown honestly: nothing is "logged locally".
   */
  const handleSubmitSafetyFeedback = async () => {
    if (!position) {
      Alert.alert('Location needed', 'We need your current position to attach feedback to a place.');
      return;
    }
    setSubmittingFeedback(true);
    try {
      const response = await submitRoadSafetyFeedback({
        journeyId: journeyIdRef.current || undefined,
        roadName: feedbackRoadName || 'Current road',
        turnIndex: feedbackTurnIndex,
        maneuver: feedbackManeuver,
        safetyScore: feedbackRating,
        safetyLevel: feedbackRating >= 4 ? 'safe' : feedbackRating === 3 ? 'moderate' : 'unsafe',
        lighting: feedbackLighting,
        roadCondition: feedbackCondition,
        crowdLevel: feedbackCondition === 'poor' ? 'isolated' : 'moderate',
        tags: [feedbackLighting, feedbackCondition],
        comment: feedbackComment.trim() || undefined,
        mediaUri: feedbackMedia || undefined,
        photos: feedbackMedia ? [feedbackMedia] : [],
        location: position,
      });
      if (response?.feedback) setRecentFeedbacks((prev) => [response.feedback, ...prev]);
      setLastSavedNotice(`Thanks! Your feedback for ${feedbackRoadName || 'this road'} was saved.`);
      setFeedbackModalVisible(false);
      setFeedbackComment('');
      setFeedbackMedia(null);
    } catch (error) {
      Alert.alert(
        'Feedback was not saved',
        `${error instanceof Error ? error.message : 'Unknown problem.'}\nPlease try again.`,
      );
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleEndJourney = () => {
    Alert.alert('End navigation?', 'This will stop live tracking for this journey.', [
      { text: 'Keep going', style: 'cancel' },
      {
        text: 'End',
        style: 'destructive',
        onPress: () => {
          finishJourney('ended');
          router.replace('/');
        },
      },
    ]);
  };

  if (!session || !route) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={extra.emptyWrap}>
          <Text style={styles.heading}>No active journey</Text>
          <Text style={extra.emptyText}>Plan a route first, then choose Start navigation.</Text>
          <Pressable style={styles.endButton} onPress={() => router.replace('/map')}>
            <Text style={styles.endButtonText}>Plan a route</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const mapRoutes: RouteOption[] = [
    route,
    ...offerRoutes.map((r) => ({ ...r, id: `alt-${r.id}` })),
  ];
  const mapSelected = offer && offerSelectedId ? `alt-${offerSelectedId}` : route.id;
  const scoreText = route.safetyScore === null ? 'Not available' : `${route.safetyScore}/100`;
  const dataKind = session.aiStatus?.dataProvenance;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.eyebrow}>LIVE SAFE NAVIGATION</Text>
            <Text style={styles.heading}>Journey</Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: isActive ? '#EAF6F1' : '#FFF0EF' }]}>
            <Text style={[styles.statusBadgeText, { color: isActive ? '#16865D' : '#C83E42' }]}>
              {isActive ? '● Live' : 'Concluded'}
            </Text>
          </View>
        </View>

        <View style={styles.mapCard}>
          <RouteMap
            origin={session.origin}
            destination={session.destination}
            routes={mapRoutes}
            selectedRouteId={mapSelected}
            onRouteSelect={(id) => {
              if (id.startsWith('alt-')) setOfferSelectedId(id.slice(4));
            }}
            currentPosition={position}
          />
        </View>

        {/* Safety alert: only OFFERS a change, the traveller decides */}
        {offer ? (
          <View style={extra.alertCard}>
            <Text style={extra.alertTitle}>⚠️ {REASON_TEXT[offer.reason]}</Text>
            <Text style={extra.alertBody}>{offer.aiExplanation}</Text>
            {offer.routes.map((alt) => {
              const selected = alt.id === offerSelectedId;
              return (
                <Pressable
                  key={alt.id}
                  style={[extra.altRow, selected && extra.altRowSelected]}
                  onPress={() => setOfferSelectedId(alt.id)}
                >
                  <Text style={extra.altName}>
                    {alt.name}
                    {alt.id === offer.recommendedRouteId ? '  · recommended' : ''}
                  </Text>
                  <Text style={extra.altMeta}>
                    {alt.safetyScore === null ? 'No score' : `Safety ${alt.safetyScore}/100`} ·{' '}
                    {formatDuration(alt.durationSeconds)} · {formatDistance(alt.distanceMeters)}
                  </Text>
                </Pressable>
              );
            })}
            <View style={extra.alertActions}>
              <Pressable style={extra.alertKeep} onPress={dismissOffer}>
                <Text style={extra.alertKeepText}>Keep current route</Text>
              </Pressable>
              <Pressable
                style={extra.alertSwitch}
                onPress={() => offerSelectedId && switchToRoute(offerSelectedId)}
              >
                <Text style={extra.alertSwitchText}>Switch route</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {monitoring === 'offline' && monitorNote ? (
          <View style={extra.warnBanner}>
            <Text style={extra.warnText}>{monitorNote}</Text>
          </View>
        ) : null}

        {lastSavedNotice ? (
          <View style={styles.noticeBanner}>
            <Text style={styles.noticeText}>{lastSavedNotice}</Text>
          </View>
        ) : null}

        {currentStep ? (
          <View style={styles.turnCard}>
            <View style={styles.maneuverIconBox}>
              <Text style={styles.maneuverSymbol}>
                {currentStep.maneuver.includes('right')
                  ? '↱'
                  : currentStep.maneuver.includes('left')
                  ? '↰'
                  : currentStep.maneuver === 'arrive'
                  ? '⚑'
                  : '↑'}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.instructionText}>{currentStep.instruction}</Text>
              <Text style={styles.roadDetail}>
                {currentStep.roadName} · {formatDistance(currentStep.distanceMeters)}
              </Text>
              {steps[currentStepIndex + 1] ? (
                <Text style={styles.nextTurnSubtext}>Next: {steps[currentStepIndex + 1].instruction}</Text>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>Route safety</Text>
            <View style={styles.safetyScoreBadge}>
              <Text style={styles.safetyScoreText}>{scoreText}</Text>
            </View>
          </View>
          <Text style={styles.routeDetail}>{getRiskLabel(route.safetyScore)}</Text>
          {liveRisk ? (
            <Text style={styles.routeDetail}>
              Stretch ahead: {liveRisk.safetyScore}/100 ({getRiskLabel(liveRisk.safetyScore)})
            </Text>
          ) : monitoring === 'live' ? (
            <Text style={styles.routeDetail}>Monitoring the road ahead…</Text>
          ) : null}
          <Text style={styles.routeDetail}>Route: {route.name}</Text>
          <Text style={styles.routeDetail}>From: {session.originLabel}</Text>
          <Text style={styles.routeDetail}>To: {session.destinationLabel}</Text>
          <Text style={styles.routeDetail}>
            {distanceLeft !== null
              ? `${formatDistance(distanceLeft)} to destination (straight line)`
              : `${formatDuration(route.durationSeconds)} · ${formatDistance(route.distanceMeters)}`}
          </Text>
          {route.policeStationsNearRoute !== undefined ? (
            <Text style={styles.routeDetail}>
              🚓 {route.policeStationsNearRoute} police station{route.policeStationsNearRoute === 1 ? '' : 's'} within
              300 m of this route (nearest {formatDistance(route.nearestPoliceMeters ?? 0)})
            </Text>
          ) : null}
          {route.warnings?.map((warning) => (
            <Text key={warning} style={extra.warningLine}>• {warning}</Text>
          ))}
          {dataKind?.kind === 'seed' ? (
            <Text style={extra.dataNote}>
              Scores use illustrative sample data, not official crime statistics.
            </Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <Pressable style={styles.cardHeaderRow} onPress={() => setShowHistory(!showHistory)}>
            <Text style={styles.cardTitle}>
              🛡️ Safety data nearby ({historicalIncidents.length + recentFeedbacks.length})
            </Text>
            <Text style={styles.toggleText}>{showHistory ? '▲' : '▼'}</Text>
          </Pressable>

          {showHistory && (
            <View style={{ marginTop: 10, gap: 8 }}>
              <Text style={styles.historySubheading}>Recorded incidents:</Text>
              {historicalIncidents.length === 0 ? <Text style={styles.historyText}>None loaded.</Text> : null}
              {historicalIncidents.map((inc, i) => (
                <View key={inc._id || i} style={styles.historyRow}>
                  <Text style={styles.historyBadgeTag}>{inc.category.replace(/_/g, ' ').toUpperCase()}</Text>
                  <Text style={styles.historyText}>{inc.description}</Text>
                </View>
              ))}

              <Text style={[styles.historySubheading, { marginTop: 8 }]}>Community feedback:</Text>
              {recentFeedbacks.length === 0 ? <Text style={styles.historyText}>No community feedback yet.</Text> : null}
              {recentFeedbacks.map((fb, i) => (
                <View key={fb._id || i} style={styles.feedbackRow}>
                  <Text style={styles.feedbackTitle}>
                    {fb.roadName} — {fb.safetyScore}/5 ★ ({fb.lighting})
                  </Text>
                  {fb.comment ? <Text style={styles.feedbackText}>"{fb.comment}"</Text> : null}
                </View>
              ))}
            </View>
          )}
        </View>

        {isActive && (
          <View style={extra.actionRow}>
            <Pressable style={extra.sosButton} onPress={() => confirmAndSendSos(journeyId)}>
              <Text style={extra.sosText}>🆘 SOS</Text>
            </Pressable>
            <Pressable style={extra.demoButton} onPress={() => setDemo((d) => !d)}>
              <Text style={extra.demoText}>{demo ? '■ Stop demo' : '▶ Demo drive'}</Text>
            </Pressable>
            {demo ? (
              <Pressable
                style={extra.demoButton}
                onPress={() => {
                  driftTicksRef.current = 5;
                }}
              >
                <Text style={extra.demoText}>↯ Drift off route</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        {isActive && (
          <Pressable style={styles.endButton} onPress={handleEndJourney}>
            <Text style={styles.endButtonText}>End Navigation</Text>
          </Pressable>
        )}
      </ScrollView>

      {/* POP-UP FEEDBACK MODAL: Prompted after every direction change */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={feedbackModalVisible}
        onRequestClose={() => setFeedbackModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalBadge}>DIRECTION CHANGED</Text>
              <Text style={styles.modalTitle}>
                How safe is this road?
              </Text>
              <Text style={styles.modalSubtitle}>
                You just turned onto {feedbackRoadName}. Provide quick feedback
                to update our live safety database for all travelers.
              </Text>
            </View>

            {/* Rating Selector */}
            <Text style={styles.inputLabel}>Safety Rating</Text>
            <View style={styles.ratingRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Pressable
                  key={star}
                  onPress={() => setFeedbackRating(star)}
                  style={[
                    styles.starButton,
                    feedbackRating >= star && styles.starButtonActive,
                  ]}
                >
                  <Text style={styles.starText}>
                    {feedbackRating >= star ? '★' : '☆'}
                  </Text>
                </Pressable>
              ))}
              <Text style={styles.ratingValueText}>
                {feedbackRating >= 4
                  ? 'Safe'
                  : feedbackRating === 3
                  ? 'Moderate'
                  : 'Unsafe'}
              </Text>
            </View>

            {/* Street Lighting Options */}
            <Text style={styles.inputLabel}>Street Lighting</Text>
            <View style={styles.optionsRow}>
              {[
                { label: '💡 Well Lit', val: 'well_lit' as const },
                { label: '🕯️ Dim', val: 'dim' as const },
                { label: '🌑 Dark', val: 'dark' as const },
              ].map((item) => (
                <Pressable
                  key={item.val}
                  style={[
                    styles.optionChip,
                    feedbackLighting === item.val && styles.optionChipActive,
                  ]}
                  onPress={() => setFeedbackLighting(item.val)}
                >
                  <Text
                    style={[
                      styles.optionChipText,
                      feedbackLighting === item.val && styles.optionChipTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Road Condition Options */}
            <Text style={styles.inputLabel}>Road Condition & Activity</Text>
            <View style={styles.optionsRow}>
              {[
                { label: '🚗 Good / Busy', val: 'good' as const },
                { label: '⚠️ Construction', val: 'moderate' as const },
                { label: '👤 Isolated', val: 'poor' as const },
              ].map((item) => (
                <Pressable
                  key={item.val}
                  style={[
                    styles.optionChip,
                    feedbackCondition === item.val && styles.optionChipActive,
                  ]}
                  onPress={() => setFeedbackCondition(item.val)}
                >
                  <Text
                    style={[
                      styles.optionChipText,
                      feedbackCondition === item.val && styles.optionChipTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Quick Comment Input */}
            <TextInput
              style={styles.modalTextInput}
              placeholder="Optional comment (e.g., active patrol, dark alley, potholes)"
              placeholderTextColor="#82918A"
              value={feedbackComment}
              onChangeText={setFeedbackComment}
              maxLength={200}
            />

            {/* Incident Photo / Media Picker */}
            <Text style={styles.inputLabel}>Incident / Road Evidence</Text>
            <View style={styles.photoPickerRow}>
              <Pressable
                style={styles.mediaButton}
                onPress={handleCaptureImage}
              >
                <Text style={styles.mediaButtonText}>📷 Take Photo</Text>
              </Pressable>
              <Pressable
                style={styles.mediaButton}
                onPress={handlePickImage}
              >
                <Text style={styles.mediaButtonText}>🖼️ Choose Photo/Video</Text>
              </Pressable>
            </View>

            {feedbackMedia ? (
              <View style={styles.mediaPreviewContainer}>
                <Image
                  source={{ uri: feedbackMedia }}
                  style={styles.mediaPreviewThumbnail}
                />
                <View style={styles.mediaPreviewInfo}>
                  <Text style={styles.mediaPreviewText} numberOfLines={1}>
                    Attached: {feedbackMedia.split('/').pop() || 'evidence.jpg'}
                  </Text>
                  <Pressable
                    onPress={() => setFeedbackMedia(null)}
                    style={styles.removeMediaButton}
                  >
                    <Text style={styles.removeMediaText}>✕ Remove</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Action Buttons */}
            <View style={styles.modalActions}>
              <Pressable
                style={styles.modalCancelButton}
                onPress={() => setFeedbackModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Skip</Text>
              </Pressable>

              <Pressable
                style={[
                  styles.modalSubmitButton,
                  submittingFeedback && { opacity: 0.7 },
                ]}
                onPress={handleSubmitSafetyFeedback}
                disabled={submittingFeedback}
              >
                <Text style={styles.modalSubmitText}>
                  {submittingFeedback ? 'Saving to Database...' : 'Submit Feedback'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <BottomNavigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F5F8F7',
  },
  container: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  eyebrow: {
    color: '#087F6B',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  heading: {
    color: '#183D34',
    fontSize: 24,
    fontWeight: '900',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  mapCard: {
    height: 220,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#D4E2DD',
  },
  noticeBanner: {
    backgroundColor: '#E6F4EA',
    borderLeftWidth: 4,
    borderLeftColor: '#137333',
    padding: 10,
    borderRadius: 8,
  },
  noticeText: {
    color: '#137333',
    fontSize: 12,
    fontWeight: '700',
  },
  turnCard: {
    backgroundColor: '#183D34',
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    gap: 14,
    alignItems: 'center',
  },
  maneuverIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#087F6B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  maneuverSymbol: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: 'bold',
  },
  instructionText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  roadDetail: {
    color: '#B5C9C2',
    fontSize: 12,
    marginTop: 2,
  },
  nextTurnSubtext: {
    color: '#8CA59D',
    fontSize: 11,
    marginTop: 3,
  },
  turnActionButton: {
    backgroundColor: '#E0EFEA',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#B5D8CD',
  },
  turnActionText: {
    color: '#087F6B',
    fontSize: 13,
    fontWeight: '800',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2EBE7',
    gap: 6,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  cardTitle: {
    color: '#183D34',
    fontSize: 14,
    fontWeight: '800',
  },
  toggleText: {
    color: '#087F6B',
    fontSize: 12,
    fontWeight: '700',
  },
  safetyScoreBadge: {
    backgroundColor: '#EAF6F1',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  safetyScoreText: {
    color: '#16865D',
    fontSize: 11,
    fontWeight: '800',
  },
  routeDetail: {
    color: '#4B5C56',
    fontSize: 12,
    fontWeight: '600',
  },
  historySubheading: {
    color: '#183D34',
    fontSize: 12,
    fontWeight: '700',
  },
  historyRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    paddingVertical: 3,
  },
  historyBadgeTag: {
    backgroundColor: '#FDE8E8',
    color: '#C83E42',
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  historyText: {
    color: '#3B4D47',
    fontSize: 11,
    flex: 1,
  },
  feedbackRow: {
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderBottomColor: '#F2F6F4',
  },
  feedbackTitle: {
    color: '#183D34',
    fontSize: 11,
    fontWeight: '700',
  },
  feedbackText: {
    color: '#657771',
    fontSize: 11,
    fontStyle: 'italic',
  },
  endButton: {
    backgroundColor: '#C83E42',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
  endButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  modalHeader: {
    gap: 4,
  },
  modalBadge: {
    color: '#087F6B',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1,
  },
  modalTitle: {
    color: '#183D34',
    fontSize: 18,
    fontWeight: '900',
  },
  modalSubtitle: {
    color: '#70817B',
    fontSize: 12,
    lineHeight: 17,
  },
  inputLabel: {
    color: '#183D34',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  starButton: {
    padding: 4,
  },
  starButtonActive: {},
  starText: {
    fontSize: 28,
    color: '#D59A19',
  },
  ratingValueText: {
    color: '#183D34',
    fontSize: 13,
    fontWeight: '800',
    marginLeft: 6,
  },
  optionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  optionChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D4E2DD',
    alignItems: 'center',
    backgroundColor: '#F9FBFB',
  },
  optionChipActive: {
    backgroundColor: '#E0EFEA',
    borderColor: '#087F6B',
  },
  optionChipText: {
    color: '#495B55',
    fontSize: 11,
    fontWeight: '600',
  },
  optionChipTextActive: {
    color: '#087F6B',
    fontWeight: '800',
  },
  modalTextInput: {
    backgroundColor: '#F5F8F7',
    borderWidth: 1,
    borderColor: '#D4E2DD',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    color: '#183D34',
    marginTop: 4,
  },
  photoPickerRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  mediaButton: {
    flex: 1,
    backgroundColor: '#EBF4F1',
    borderWidth: 1,
    borderColor: '#B8D5CC',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  mediaButtonText: {
    color: '#087F6B',
    fontSize: 11,
    fontWeight: '700',
  },
  mediaPreviewContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F1F7F5',
    padding: 8,
    borderRadius: 8,
    marginTop: 6,
    borderWidth: 1,
    borderColor: '#D4E2DD',
  },
  mediaPreviewThumbnail: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: '#DDE8E4',
  },
  mediaPreviewInfo: {
    flex: 1,
  },
  mediaPreviewText: {
    fontSize: 11,
    color: '#183D34',
    fontWeight: '600',
  },
  removeMediaButton: {
    marginTop: 2,
  },
  removeMediaText: {
    fontSize: 11,
    color: '#DC2626',
    fontWeight: '700',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  modalCancelButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D4E2DD',
    alignItems: 'center',
  },
  modalCancelText: {
    color: '#70817B',
    fontSize: 13,
    fontWeight: '700',
  },
  modalSubmitButton: {
    flex: 2,
    backgroundColor: '#087F6B',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  modalSubmitText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
});

const extra = StyleSheet.create({
  emptyWrap: { flex: 1, padding: 24, justifyContent: 'center' },
  emptyText: { color: '#70817B', fontSize: 14, marginVertical: 14 },
  alertCard: { backgroundColor: '#FFF7E8', borderRadius: 16, borderWidth: 1, borderColor: '#F0D9A8', padding: 16, marginBottom: 14 },
  alertTitle: { color: '#7A4B00', fontSize: 15, fontWeight: '900' },
  alertBody: { color: '#7A5B20', fontSize: 12, lineHeight: 18, marginTop: 6, marginBottom: 10 },
  altRow: { backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E8DCC0', padding: 12, marginBottom: 8 },
  altRowSelected: { borderColor: '#087F6B', borderWidth: 2 },
  altName: { color: '#183D34', fontSize: 13, fontWeight: '800' },
  altMeta: { color: '#70817B', fontSize: 12, marginTop: 3 },
  alertActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  alertKeep: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: '#C9B98F', padding: 12, alignItems: 'center' },
  alertKeepText: { color: '#7A4B00', fontWeight: '800', fontSize: 13 },
  alertSwitch: { flex: 1, borderRadius: 12, backgroundColor: '#087F6B', padding: 12, alignItems: 'center' },
  alertSwitchText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  warnBanner: { backgroundColor: '#FFF0EF', borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#F0D9D7' },
  warnText: { color: '#812E2D', fontSize: 12, lineHeight: 18 },
  warningLine: { color: '#865D5A', fontSize: 12, lineHeight: 18, marginTop: 4 },
  dataNote: { color: '#82918A', fontSize: 11, lineHeight: 16, marginTop: 8, fontStyle: 'italic' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
  sosButton: { backgroundColor: '#C83E42', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 22 },
  sosText: { color: '#FFFFFF', fontWeight: '900', fontSize: 14 },
  demoButton: { backgroundColor: '#EAF2EF', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 1, borderColor: '#CFE0D9' },
  demoText: { color: '#183D34', fontWeight: '800', fontSize: 13 },
});
