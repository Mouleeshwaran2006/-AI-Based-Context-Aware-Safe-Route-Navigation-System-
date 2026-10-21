import React, { useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { onAuthStateChanged, type User } from 'firebase/auth';
import BottomNavigation from '../components/common/BottomNavigation';
import { auth } from '../services/auth';

type RouteMode = 'safest' | 'all';

type RouteOption = {
  id: string;
  name: string;
  description: string;
  duration: string;
  distance: string;
  score: number;
  color: string;
  label: string;
};

const DEMO_ROUTES: RouteOption[] = [
  {
    id: 'route-1',
    name: 'Route A',
    description: 'Main roads · Better assessed safety',
    duration: '24 min',
    distance: '5.2 km',
    score: 88,
    color: '#16865D',
    label: 'Lower assessed risk',
  },
  {
    id: 'route-2',
    name: 'Route B',
    description: 'Commercial area · Moderate assessment',
    duration: '20 min',
    distance: '4.6 km',
    score: 65,
    color: '#D59A19',
    label: 'Moderate assessed risk',
  },
  {
    id: 'route-3',
    name: 'Route C',
    description: 'Shorter route · Higher assessed risk',
    duration: '17 min',
    distance: '3.9 km',
    score: 43,
    color: '#D86B32',
    label: 'Elevated assessed risk',
  },
];

export default function HomeScreen() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  const [source, setSource] = useState('');
  const [destination, setDestination] = useState('');
  const [routeMode, setRouteMode] = useState<RouteMode>('safest');
  const [routesVisible, setRoutesVisible] = useState(false);
  const [selectedRoute, setSelectedRoute] = useState('route-1');
  const [journeyStarted, setJourneyStarted] = useState(false);

  useEffect(() => {
    return onAuthStateChanged(auth, setCurrentUser);
  }, []);

  const displayedRoutes =
    routeMode === 'safest'
      ? [DEMO_ROUTES[0]]
      : DEMO_ROUTES;

  const handleFindRoutes = () => {
    Keyboard.dismiss();

    if (!destination.trim()) {
      Alert.alert(
        'Enter Destination',
        'Please enter a destination to search for safe routes.',
      );
      return;
    }

    // Navigate to the interactive map with route risk assessment
    router.push({
      pathname: '/map' as any,
      params: {
        destQuery: destination.trim(),
      },
    });
  };

  const handleSelectRoute = (route: RouteOption) => {
    setSelectedRoute(route.id);
  };

  const handleStartJourney = () => {
    router.push({
      pathname: '/map' as any,
      params: {
        destQuery: destination.trim() || 'Egmore, Chennai',
      },
    });
  };

  const handleSOS = async () => {
    Alert.alert(
      'Activate Emergency SOS?',
      'This will record an emergency alert and dispatch immediate notifications to your registered emergency contacts.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'ACTIVATE SOS',
          style: 'destructive',
          onPress: async () => {
            try {
              let coords = { latitude: 13.0827, longitude: 80.2707 };
              try {
                const { requestCurrentLocation } = require('../services/location');
                coords = await requestCurrentLocation();
              } catch (locErr) {
                console.warn('Using default coordinates for SOS:', locErr);
              }

              if (currentUser) {
                const token = await currentUser.getIdToken();
                const { triggerEmergencySOS } = require('../services/sos');
                const result = await triggerEmergencySOS(
                  {
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                    address: source || 'Current GPS Location',
                    message: 'EMERGENCY: User activated SafeRoute SOS alert!',
                  },
                  token,
                );

                Alert.alert(
                  '🚨 SOS Alert Dispatched',
                  `Emergency recorded successfully.\n${result.contactsCount || 0} registered contact(s) notified.\nStatus: DISPATCHED`,
                  [{ text: 'OK' }],
                );
              } else {
                Alert.alert(
                  'Emergency Alert (Guest)',
                  `Emergency triggered at coordinates ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}.\nPlease sign in to configure automated contact alerts, or dial 112 directly.`,
                  [{ text: 'Call 112', onPress: () => require('react-native').Linking.openURL('tel:112') }, { text: 'OK' }],
                );
              }
            } catch (err: any) {
              Alert.alert(
                'SOS Notice',
                err.message || 'Emergency recorded. Contact 112 if in immediate danger.',
              );
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor="#F5F8F7"
      />

      <View style={{ flex: 1 }}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.brandContainer}>
            <View style={styles.brandIcon}>
              <Text style={styles.brandIconText}>S</Text>
            </View>

            <View>
              <Text style={styles.brandName}>SafeRoute</Text>
              <Text style={styles.brandSubtitle}>
                Smarter journeys. Safer choices.
              </Text>
            </View>
          </View>

          <Pressable
            style={styles.signInButton}
            onPress={() =>
              router.push((currentUser ? '/profile' : '/login') as never)
            }
          >
            <Text style={styles.signInText}>
              {currentUser ? 'My profile' : 'Sign in'}
            </Text>
          </Pressable>
        </View>

        {/* Welcome section */}
        <View style={styles.welcomeSection}>
          <Text style={styles.eyebrow}>YOUR PERSONAL SAFETY COMPANION</Text>

          <Text style={styles.heading}>
            Find a route that{'\n'}
            <Text style={styles.headingAccent}>puts safety first.</Text>
          </Text>

          <Text style={styles.description}>
            Explore route alternatives and compare their assessed safety
            before you travel.
          </Text>
        </View>

        {/* Journey form */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Plan your journey</Text>

          <View style={styles.locationRow}>
            <View style={styles.locationIndicatorColumn}>
              <View style={styles.sourceDot} />
              <View style={styles.locationConnector} />
              <View style={styles.destinationDot} />
            </View>

            <View style={styles.locationInputs}>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>STARTING POINT</Text>

                <TextInput
                  value={source}
                  onChangeText={setSource}
                  placeholder="Enter your starting location"
                  placeholderTextColor="#94A3A0"
                  style={styles.input}
                  returnKeyType="next"
                  accessibilityLabel="Starting location"
                />
              </View>

              <View style={styles.inputDivider} />

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>DESTINATION</Text>

                <TextInput
                  value={destination}
                  onChangeText={setDestination}
                  placeholder="Where do you want to go?"
                  placeholderTextColor="#94A3A0"
                  style={styles.input}
                  returnKeyType="done"
                  onSubmitEditing={handleFindRoutes}
                  accessibilityLabel="Destination"
                />
              </View>
            </View>
          </View>

          {/* Route selection mode */}
          <Text style={styles.modeTitle}>Choose your route preference</Text>

          <View style={styles.modeContainer}>
            <Pressable
              style={[
                styles.modeButton,
                routeMode === 'safest' && styles.modeButtonActive,
              ]}
              onPress={() => {
                setRouteMode('safest');
                setRoutesVisible(false);
              }}
            >
              <Text
                style={[
                  styles.modeButtonTitle,
                  routeMode === 'safest' && styles.modeTextActive,
                ]}
              >
                Safest route
              </Text>

              <Text
                style={[
                  styles.modeButtonSubtitle,
                  routeMode === 'safest' && styles.modeTextActive,
                ]}
              >
                Prioritize safety
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.modeButton,
                routeMode === 'all' && styles.modeButtonActive,
              ]}
              onPress={() => {
                setRouteMode('all');
                setRoutesVisible(false);
              }}
            >
              <Text
                style={[
                  styles.modeButtonTitle,
                  routeMode === 'all' && styles.modeTextActive,
                ]}
              >
                Show all routes
              </Text>

              <Text
                style={[
                  styles.modeButtonSubtitle,
                  routeMode === 'all' && styles.modeTextActive,
                ]}
              >
                Compare alternatives
              </Text>
            </Pressable>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.buttonPressed,
            ]}
            onPress={handleFindRoutes}
          >
            <Text style={styles.primaryButtonText}>
              Find routes
            </Text>
            <Text style={styles.primaryButtonArrow}>→</Text>
          </Pressable>
        </View>

        {/* Route results */}
        {routesVisible && (
          <View style={styles.resultsSection}>
            <View style={styles.resultsHeader}>
              <View>
                <Text style={styles.sectionTitle}>Route alternatives</Text>
                <Text style={styles.resultsSubtitle}>
                  {source.trim()} → {destination.trim()}
                </Text>
              </View>

              <View style={styles.demoBadge}>
                <Text style={styles.demoBadgeText}>DEMO</Text>
              </View>
            </View>

            {displayedRoutes.map((route) => {
              const isSelected = selectedRoute === route.id;

              return (
                <Pressable
                  key={route.id}
                  style={[
                    styles.routeCard,
                    isSelected && styles.routeCardSelected,
                  ]}
                  onPress={() => handleSelectRoute(route)}
                >
                  <View
                    style={[
                      styles.routeColorBar,
                      { backgroundColor: route.color },
                    ]}
                  />

                  <View style={styles.routeContent}>
                    <View style={styles.routeTopRow}>
                      <View style={styles.routeNameContainer}>
                        <Text style={styles.routeName}>
                          {route.name}
                        </Text>

                        <Text style={styles.routeDescription}>
                          {route.description}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.scoreCircle,
                          { borderColor: route.color },
                        ]}
                      >
                        <Text
                          style={[
                            styles.scoreNumber,
                            { color: route.color },
                          ]}
                        >
                          {route.score}
                        </Text>

                        <Text style={styles.scoreOutOf}>/100</Text>
                      </View>
                    </View>

                    <View style={styles.routeMetrics}>
                      <Text style={styles.routeMetric}>
                        {route.duration}
                      </Text>

                      <View style={styles.metricDot} />

                      <Text style={styles.routeMetric}>
                        {route.distance}
                      </Text>
                    </View>

                    <View style={styles.routeBottomRow}>
                      <Text
                        style={[
                          styles.riskLabel,
                          { color: route.color },
                        ]}
                      >
                        {route.label}
                      </Text>

                      <Text style={styles.selectLabel}>
                        {isSelected ? 'Selected ✓' : 'Select route →'}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}

            <Pressable
              style={styles.startJourneyButton}
              onPress={handleStartJourney}
            >
              <Text style={styles.startJourneyButtonText}>
                {journeyStarted ? 'Preview again' : 'Preview journey'}
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.startJourneyButton,
                { backgroundColor: '#183D34', marginTop: 10 },
              ]}
              onPress={() => router.push('/map' as never)}
            >
              <Text style={styles.startJourneyButtonText}>
                View on Map →
              </Text>
            </Pressable>

            <Text style={styles.disclaimer}>
              Demonstration only: route scores, distances, travel times,
              and risk labels are sample data. They are not generated from
              live incidents, actual road conditions, or the AI model.
            </Text>
          </View>
        )}

        {/* Safety monitoring information */}
        <View style={styles.monitoringCard}>
          <View style={styles.monitoringIcon}>
            <Text style={styles.monitoringIconText}>◎</Text>
          </View>

          <View style={styles.monitoringContent}>
            <Text style={styles.monitoringTitle}>
              Context-aware safety monitoring
            </Text>

            <Text style={styles.monitoringDescription}>
              The planned system will reassess route risk when new
              incident reports or relevant conditions become available
              and may recommend an alternative.
            </Text>

            <View style={styles.statusRow}>
              <View style={styles.statusDot} />
              <Text style={styles.statusText}>
                Live monitoring not connected
              </Text>
            </View>
          </View>
        </View>

        {/* Emergency section */}
        <View style={styles.emergencyCard}>
          <View style={styles.emergencyTextContainer}>
            <Text style={styles.emergencyTitle}>Need emergency help?</Text>

            <Text style={styles.emergencyDescription}>
              The emergency alert service is not configured yet.
            </Text>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.sosButton,
              pressed && styles.buttonPressed,
            ]}
            onPress={handleSOS}
          >
            <Text style={styles.sosButtonText}>SOS</Text>
          </Pressable>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerTitle}>SafeRoute</Text>

          <Text style={styles.footerText}>
            AI-based context-aware safe route navigation
          </Text>

          <Text style={styles.footerDisclaimer}>
            Safety assessments are estimates, not guarantees. Always
            use your judgement and seek emergency assistance when needed.
          </Text>
        </View>
      </ScrollView>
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

  scrollView: {
    flex: 1,
  },

  container: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 32,
  },

  brandContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },

  brandIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: '#087F6B',
    alignItems: 'center',
    justifyContent: 'center',
  },

  brandIconText: {
    color: '#FFFFFF',
    fontSize: 25,
    fontWeight: '800',
  },

  brandName: {
    color: '#163A32',
    fontSize: 21,
    fontWeight: '800',
  },

  brandSubtitle: {
    color: '#758580',
    fontSize: 11,
    marginTop: 2,
  },

  signInButton: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#D9E5E0',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },

  signInText: {
    color: '#087F6B',
    fontWeight: '700',
    fontSize: 13,
  },

  welcomeSection: {
    marginBottom: 25,
  },

  eyebrow: {
    color: '#087F6B',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 13,
  },

  heading: {
    color: '#183D34',
    fontSize: 33,
    lineHeight: 41,
    fontWeight: '800',
  },

  headingAccent: {
    color: '#087F6B',
  },

  description: {
    color: '#70817B',
    fontSize: 14,
    lineHeight: 22,
    marginTop: 12,
    maxWidth: 330,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 19,
    borderWidth: 1,
    borderColor: '#E8EFEC',
    marginBottom: 27,
    shadowColor: '#143D31',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 2,
  },

  sectionTitle: {
    color: '#193D34',
    fontSize: 19,
    fontWeight: '800',
  },

  locationRow: {
    flexDirection: 'row',
    marginTop: 22,
  },

  locationIndicatorColumn: {
    width: 24,
    alignItems: 'center',
    paddingTop: 24,
    paddingBottom: 23,
  },

  sourceDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 3,
    borderColor: '#087F6B',
    backgroundColor: '#FFFFFF',
  },

  locationConnector: {
    width: 2,
    height: 43,
    backgroundColor: '#D4E1DB',
  },

  destinationDot: {
    width: 11,
    height: 11,
    borderRadius: 3,
    backgroundColor: '#D97743',
  },

  locationInputs: {
    flex: 1,
  },

  inputGroup: {
    paddingVertical: 9,
  },

  inputLabel: {
    color: '#85938E',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 5,
  },

  input: {
    color: '#1A3B32',
    fontSize: 14,
    paddingVertical: 5,
    paddingHorizontal: 0,
  },

  inputDivider: {
    height: 1,
    backgroundColor: '#EAF0ED',
  },

  modeTitle: {
    color: '#304C43',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 18,
    marginBottom: 11,
  },

  modeContainer: {
    flexDirection: 'row',
    gap: 9,
  },

  modeButton: {
    flex: 1,
    minHeight: 76,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#E0E9E5',
    backgroundColor: '#FFFFFF',
  },

  modeButtonActive: {
    borderColor: '#087F6B',
    backgroundColor: '#EAF6F1',
  },

  modeButtonTitle: {
    color: '#405B52',
    fontSize: 12,
    fontWeight: '800',
  },

  modeButtonSubtitle: {
    color: '#87958F',
    fontSize: 10,
    marginTop: 5,
    lineHeight: 14,
  },

  modeTextActive: {
    color: '#087F6B',
  },

  primaryButton: {
    minHeight: 53,
    marginTop: 19,
    borderRadius: 14,
    backgroundColor: '#087F6B',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },

  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },

  primaryButtonArrow: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '600',
    marginLeft: 12,
  },

  buttonPressed: {
    opacity: 0.82,
  },

  resultsSection: {
    marginBottom: 28,
  },

  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 15,
  },

  resultsSubtitle: {
    color: '#7A8B84',
    fontSize: 12,
    marginTop: 5,
    maxWidth: 250,
  },

  demoBadge: {
    backgroundColor: '#FFF0D8',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
  },

  demoBadgeText: {
    color: '#9A6410',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 1,
  },

  routeCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5ECE8',
    borderRadius: 17,
    overflow: 'hidden',
    marginBottom: 12,
  },

  routeCardSelected: {
    borderColor: '#087F6B',
  },

  routeColorBar: {
    width: 5,
  },

  routeContent: {
    flex: 1,
    padding: 15,
  },

  routeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  routeNameContainer: {
    flex: 1,
    paddingRight: 12,
  },

  routeName: {
    color: '#1D4136',
    fontSize: 16,
    fontWeight: '800',
  },

  routeDescription: {
    color: '#7D8B85',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 5,
  },

  scoreCircle: {
    width: 55,
    height: 55,
    borderRadius: 28,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scoreNumber: {
    fontSize: 18,
    fontWeight: '900',
  },

  scoreOutOf: {
    color: '#8B9993',
    fontSize: 9,
    marginTop: -2,
  },

  routeMetrics: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    gap: 9,
  },

  routeMetric: {
    color: '#405D52',
    fontSize: 12,
    fontWeight: '700',
  },

  metricDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#A4B2AB',
  },

  routeBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 13,
    paddingTop: 11,
    borderTopWidth: 1,
    borderTopColor: '#EDF2EF',
    gap: 8,
  },

  riskLabel: {
    flex: 1,
    fontSize: 10,
    fontWeight: '800',
  },

  selectLabel: {
    color: '#087F6B',
    fontSize: 10,
    fontWeight: '800',
  },

  startJourneyButton: {
    backgroundColor: '#183D34',
    minHeight: 49,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    marginTop: 4,
  },

  startJourneyButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },

  disclaimer: {
    color: '#7C8A84',
    fontSize: 11,
    lineHeight: 17,
    marginTop: 13,
  },

  monitoringCard: {
    flexDirection: 'row',
    backgroundColor: '#EAF4F0',
    borderRadius: 18,
    padding: 17,
    marginBottom: 17,
    borderWidth: 1,
    borderColor: '#DDECE5',
  },

  monitoringIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: '#D1E9DF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  monitoringIconText: {
    color: '#087F6B',
    fontSize: 26,
    fontWeight: '700',
  },

  monitoringContent: {
    flex: 1,
  },

  monitoringTitle: {
    color: '#214A3C',
    fontSize: 13,
    fontWeight: '800',
  },

  monitoringDescription: {
    color: '#657D72',
    fontSize: 11,
    lineHeight: 18,
    marginTop: 7,
  },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },

  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#D49A28',
    marginRight: 7,
  },

  statusText: {
    color: '#6D8177',
    fontSize: 10,
    fontWeight: '700',
  },

  emergencyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#F0D9D7',
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 30,
  },

  emergencyTextContainer: {
    flex: 1,
    paddingRight: 10,
  },

  emergencyTitle: {
    color: '#4A2929',
    fontSize: 14,
    fontWeight: '800',
  },

  emergencyDescription: {
    color: '#8A7775',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 5,
  },

  sosButton: {
    width: 60,
    height: 48,
    borderRadius: 13,
    backgroundColor: '#C83E42',
    alignItems: 'center',
    justifyContent: 'center',
  },

  sosButtonText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 1,
  },

  footer: {
    alignItems: 'center',
    paddingHorizontal: 12,
  },

  footerTitle: {
    color: '#087F6B',
    fontSize: 15,
    fontWeight: '900',
  },

  footerText: {
    color: '#72847C',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 6,
  },

  footerDisclaimer: {
    color: '#8A9690',
    fontSize: 10,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 10,
  },
});