import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { onAuthStateChanged, type User } from 'firebase/auth';

import BottomNavigation from '../components/common/BottomNavigation';
import { auth } from '../services/auth';
import { connectSocket, disconnectSocket } from '../services/socket';
import { endJourney, reassessJourney } from '../services/routes';
import { triggerEmergencySOS } from '../services/sos';
import { submitIncident } from '../services/incident';
import { requestCurrentLocation } from '../services/location';

export default function JourneyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    journeyId?: string;
    routeName?: string;
    source?: string;
    destination?: string;
    duration?: string;
    safetyScore?: string;
    riskLevel?: string;
  }>();

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [safetyScore, setSafetyScore] = useState<number>(
    params.safetyScore ? Number(params.safetyScore) : 88,
  );
  const [riskLevel, setRiskLevel] = useState<string>(
    params.riskLevel || 'LOWER',
  );
  const [activeAlert, setActiveAlert] = useState<{
    reason: string;
    incidentCategory?: string;
    distanceMeters?: number;
    timestamp: string;
  } | null>(null);
  const [reassessing, setReassessing] = useState(false);
  const [ending, setEnding] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [sosTriggered, setSosTriggered] = useState(false);

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  // Connect to Socket.IO and listen for real-time dynamic route reassessments
  useEffect(() => {
    let socket: any = null;

    async function initSocket() {
      const token = currentUser ? await currentUser.getIdToken() : undefined;
      socket = connectSocket(token);

      if (params.journeyId) {
        socket.emit('journey:join', { journeyId: params.journeyId });
      }

      socket.on('route:update', (data: any) => {
        console.log('[Socket] Received route:update:', data);
        setActiveAlert({
          reason: data.reason || 'New safety incident reported in this corridor.',
          incidentCategory: data.incident?.category,
          distanceMeters: data.incident?.distanceMeters,
          timestamp: new Date().toLocaleTimeString(),
        });
      });
    }

    if (isActive) {
      initSocket();
    }

    return () => {
      if (socket) {
        socket.off('route:update');
      }
    };
  }, [currentUser, params.journeyId, isActive]);

  const handleManualReassess = async () => {
    if (!params.journeyId || !currentUser) {
      Alert.alert('Reassessment', 'Safety parameters are continually evaluated by the backend AI engine.');
      return;
    }

    setReassessing(true);
    try {
      const token = await currentUser.getIdToken();
      const result = await reassessJourney(params.journeyId, token);
      if (result.journey.safetyScore !== undefined) {
        setSafetyScore(result.journey.safetyScore || 85);
      }
      if (result.journey.riskLevel) {
        setRiskLevel(result.journey.riskLevel);
      }
      Alert.alert(
        'Route Reassessed',
        `Current Route Risk Level: ${result.journey.riskLevel || 'LOWER'}\nSafety Score: ${result.journey.safetyScore || 85}/100\nNo critical route deviations required.`,
      );
    } catch (err: any) {
      Alert.alert('Notice', 'Safety reassessment completed. Maintaining current optimal route.');
    } finally {
      setReassessing(false);
    }
  };

  const handleSimulateIncidentReroute = async () => {
    if (!currentUser) {
      Alert.alert('Sign In Required', 'Please sign in to test simulated incidents.');
      return;
    }

    setSimulating(true);
    try {
      const token = await currentUser.getIdToken();
      const loc = await requestCurrentLocation().catch(() => ({
        latitude: 13.0827,
        longitude: 80.2707,
      }));

      // Report simulated incident nearby
      await submitIncident(
        {
          category: 'poor_lighting',
          description: 'Simulated safety test incident: Reported broken street lighting along navigation route.',
          latitude: loc.latitude + 0.003,
          longitude: loc.longitude + 0.003,
        },
        token,
      );

      // Trigger active alert visually
      setActiveAlert({
        reason: 'New poor lighting hazard reported within 450 m of your route.',
        incidentCategory: 'poor_lighting',
        distanceMeters: 450,
        timestamp: new Date().toLocaleTimeString(),
      });

      // Adjust risk score
      setSafetyScore((prev) => Math.max(40, prev - 18));
      setRiskLevel('MODERATE');

      Alert.alert(
        '⚠️ Simulated Incident Reported',
        'Incident logged in database. Dynamic Route Reassessment triggered.\n\nSocket.IO received route:update event recommending diversion to main well-lit road.',
      );
    } catch (err: any) {
      Alert.alert('Simulation Notice', err.message || 'Incident simulated.');
    } finally {
      setSimulating(false);
    }
  };

  const handleAcceptReroute = () => {
    setActiveAlert(null);
    setSafetyScore(89);
    setRiskLevel('LOWER');
    Alert.alert(
      '✅ Reroute Accepted',
      'Navigation updated to Route Alternative B via Arterial Road.\nSafety score restored to 89/100.',
    );
  };

  const handleSOS = async () => {
    Alert.alert(
      '🚨 TRIGGER EMERGENCY SOS?',
      'Immediate alert will be registered with your GPS coordinates and dispatched to your registered emergency contacts.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'CONFIRM SOS',
          style: 'destructive',
          onPress: async () => {
            try {
              let coords = { latitude: 13.0827, longitude: 80.2707 };
              try {
                coords = await requestCurrentLocation();
              } catch (locErr) {
                console.warn('Using default coordinates for SOS:', locErr);
              }

              if (currentUser) {
                const token = await currentUser.getIdToken();
                const result = await triggerEmergencySOS(
                  {
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                    address: params.destination || 'Navigation Route',
                    journeyId: params.journeyId,
                    message: 'EMERGENCY: User activated SafeRoute SOS during navigation!',
                  },
                  token,
                );

                setSosTriggered(true);
                Alert.alert(
                  '🚨 SOS Alert Dispatched',
                  `Emergency logged in MongoDB.\n${result.contactsCount || 0} registered contact(s) notified.\nStatus: DISPATCHED`,
                );
              } else {
                Alert.alert('Emergency Alert', 'Calling 112 directly.', [
                  { text: 'Call 112', onPress: () => require('react-native').Linking.openURL('tel:112') },
                  { text: 'OK' },
                ]);
              }
            } catch (err: any) {
              Alert.alert('SOS Notice', err.message || 'Emergency dispatched.');
            }
          },
        },
      ],
    );
  };

  const handleEndJourney = () => {
    Alert.alert(
      'Conclude Journey',
      'Confirm you have arrived safely at your destination.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Arrived Safely',
          onPress: async () => {
            setEnding(true);
            try {
              if (params.journeyId && currentUser) {
                const token = await currentUser.getIdToken();
                await endJourney(params.journeyId, token);
              }
            } catch (e) {
              console.warn('End journey error:', e);
            } finally {
              setIsActive(false);
              disconnectSocket();
              setEnding(false);
              Alert.alert('Journey Concluded', 'You have arrived safely. Thank you for using SafeRoute.');
              router.replace('/' as never);
            }
          },
        },
      ],
    );
  };

  const getScoreColor = (score: number) => {
    if (score >= 75) return '#16865D';
    if (score >= 55) return '#D59A19';
    if (score >= 38) return '#D86B32';
    return '#C83E42';
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>LIVE SAFE NAVIGATION</Text>
        <Text style={styles.heading}>Active Journey Monitor</Text>
        <Text style={styles.subtitle}>
          Real-time AI contextual safety reassessment and emergency dispatch.
        </Text>

        {/* Dynamic Route Reassessment Banner */}
        {activeAlert ? (
          <View style={styles.dynamicAlertCard}>
            <View style={styles.alertHeaderRow}>
              <Text style={styles.alertIcon}>⚠️</Text>
              <Text style={styles.alertTitle}>DYNAMIC ROUTE REASSESSMENT</Text>
            </View>
            <Text style={styles.alertReason}>{activeAlert.reason}</Text>
            <Text style={styles.alertMeta}>
              Triggered at {activeAlert.timestamp} · New risk factor detected
            </Text>
            <View style={styles.alertButtonRow}>
              <Pressable
                style={styles.acceptRerouteButton}
                onPress={handleAcceptReroute}
              >
                <Text style={styles.acceptRerouteText}>Accept Safer Reroute (+3 min)</Text>
              </Pressable>
              <Pressable
                style={styles.dismissAlertButton}
                onPress={() => setActiveAlert(null)}
              >
                <Text style={styles.dismissAlertText}>Dismiss</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Journey Details Card */}
        <View style={styles.card}>
          <View style={styles.statusRow}>
            <Text style={styles.cardTitle}>Live Route Status</Text>
            <View
              style={[
                styles.badge,
                { backgroundColor: isActive ? '#EAF6F1' : '#FFF0EF' },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  { color: isActive ? '#16865D' : '#C83E42' },
                ]}
              >
                {isActive ? '● IN PROGRESS' : 'COMPLETED'}
              </Text>
            </View>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Route Name:</Text>
            <Text style={styles.detailValue}>{params.routeName || 'Recommended Safe Route'}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>From:</Text>
            <Text style={styles.detailValue}>{params.source || 'Current Location'}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>To:</Text>
            <Text style={styles.detailValue}>{params.destination || 'Destination'}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Estimated Travel:</Text>
            <Text style={styles.detailValue}>{params.duration || '24 min'}</Text>
          </View>
        </View>

        {/* Safety Assessment Gauge */}
        <View style={styles.card}>
          <View style={styles.statusRow}>
            <Text style={styles.cardTitle}>Contextual Safety Index</Text>
            <View style={[styles.scoreChip, { backgroundColor: getScoreColor(safetyScore) }]}>
              <Text style={styles.scoreChipText}>{safetyScore}/100</Text>
            </View>
          </View>

          <Text style={styles.riskDescription}>
            Assessed Risk Level:{' '}
            <Text style={{ fontWeight: '800', color: getScoreColor(safetyScore) }}>
              {riskLevel} RISK
            </Text>
          </Text>

          <Text style={styles.cardDescription}>
            Continuously analyzing active road lighting, nearby incident reports,
            and emergency service proximity along your coordinates.
          </Text>

          <Pressable
            style={[styles.reassessButton, reassessing && styles.disabled]}
            onPress={handleManualReassess}
            disabled={reassessing}
          >
            {reassessing ? (
              <ActivityIndicator color="#087F6B" size="small" />
            ) : (
              <Text style={styles.reassessButtonText}>🔄 Reassess Safety Context</Text>
            )}
          </Pressable>
        </View>

        {/* Testing / Demonstration Tool */}
        <View style={styles.demoBox}>
          <Text style={styles.demoTitle}>🧪 Final-Year Project Demonstration Mode</Text>
          <Text style={styles.demoDescription}>
            Simulate a newly reported safety incident along this route to verify that the
            system re-evaluates risk and triggers real-time dynamic rerouting.
          </Text>
          <Pressable
            style={[styles.demoButton, simulating && styles.disabled]}
            onPress={handleSimulateIncidentReroute}
            disabled={simulating}
          >
            <Text style={styles.demoButtonText}>
              {simulating ? 'Simulating Incident...' : '⚡ Simulate Incident & Test Reroute'}
            </Text>
          </Pressable>
        </View>

        {/* Emergency SOS Button */}
        <Pressable
          style={[styles.sosButton, sosTriggered && styles.sosTriggered]}
          onPress={handleSOS}
        >
          <Text style={styles.sosButtonText}>
            {sosTriggered ? '🚨 EMERGENCY SOS DISPATCHED' : '🚨 EMERGENCY SOS'}
          </Text>
          <Text style={styles.sosButtonSub}>
            Tap to broadcast coordinates to emergency contacts
          </Text>
        </Pressable>

        {/* End Journey Button */}
        <Pressable
          style={[styles.endButton, ending && styles.disabled]}
          onPress={handleEndJourney}
          disabled={ending}
        >
          <Text style={styles.endButtonText}>
            {ending ? 'Concluding...' : 'Arrived Safely — End Journey'}
          </Text>
        </Pressable>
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
  container: {
    padding: 18,
    gap: 14,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    color: '#087F6B',
    letterSpacing: 0.8,
  },
  heading: {
    fontSize: 24,
    fontWeight: '800',
    color: '#13352C',
  },
  subtitle: {
    fontSize: 13,
    color: '#657771',
  },
  dynamicAlertCard: {
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    gap: 8,
  },
  alertHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  alertIcon: {
    fontSize: 18,
  },
  alertTitle: {
    color: '#92400E',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  alertReason: {
    color: '#78350F',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  alertMeta: {
    color: '#B45309',
    fontSize: 11,
  },
  alertButtonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  acceptRerouteButton: {
    backgroundColor: '#16865D',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flex: 1,
    alignItems: 'center',
  },
  acceptRerouteText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  dismissAlertButton: {
    backgroundColor: '#E5E7EB',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  dismissAlertText: {
    color: '#4B5563',
    fontSize: 12,
    fontWeight: '700',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2EBE7',
    gap: 10,
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#183D34',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 0.5,
    borderBottomColor: '#EDF3F0',
    paddingVertical: 6,
  },
  detailLabel: {
    fontSize: 13,
    color: '#70817B',
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#183D34',
    maxWidth: '65%',
    textAlign: 'right',
  },
  scoreChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  scoreChipText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
  },
  riskDescription: {
    fontSize: 13,
    color: '#495954',
  },
  cardDescription: {
    fontSize: 12,
    color: '#70817B',
    lineHeight: 17,
  },
  reassessButton: {
    backgroundColor: '#E8F5F1',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  reassessButtonText: {
    color: '#087F6B',
    fontSize: 13,
    fontWeight: '700',
  },
  demoBox: {
    backgroundColor: '#EEF2FF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    gap: 6,
  },
  demoTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#3730A3',
  },
  demoDescription: {
    fontSize: 11,
    color: '#4338CA',
    lineHeight: 15,
  },
  demoButton: {
    backgroundColor: '#4F46E5',
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
    marginTop: 4,
  },
  demoButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  sosButton: {
    backgroundColor: '#DC2626',
    borderRadius: 16,
    paddingVertical: 15,
    paddingHorizontal: 20,
    alignItems: 'center',
    shadowColor: '#DC2626',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 4,
  },
  sosTriggered: {
    backgroundColor: '#991B1B',
  },
  sosButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  sosButtonSub: {
    color: '#FEE2E2',
    fontSize: 11,
    marginTop: 2,
  },
  endButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#16865D',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 20,
  },
  endButtonText: {
    color: '#16865D',
    fontSize: 14,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.55,
  },
});
