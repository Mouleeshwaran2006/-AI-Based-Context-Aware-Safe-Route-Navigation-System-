import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { onAuthStateChanged, type User } from 'firebase/auth';

import BottomNavigation from '../components/common/BottomNavigation';
import { auth } from '../services/auth';
import { requestCurrentLocation } from '../services/location';
import {
  getNearbyIncidents,
  submitIncident,
  type IncidentCategory,
  type IncidentItem,
} from '../services/incident';
import type { Coordinate } from '../types/route';

const CATEGORIES: Array<{ key: IncidentCategory; label: string; icon: string }> = [
  { key: 'poor_lighting', label: 'Poor Street Lighting', icon: '💡' },
  { key: 'harassment', label: 'Harassment / Eve Teasing', icon: '⚠️' },
  { key: 'unsafe_area', label: 'Unsafe / Deserted Corridor', icon: '🚧' },
  { key: 'suspicious_activity', label: 'Suspicious Activity', icon: '👀' },
  { key: 'other', label: 'Other Hazard', icon: '📍' },
];

export default function SafetyScreen() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<IncidentCategory>('poor_lighting');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState<Coordinate | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [nearbyIncidents, setNearbyIncidents] = useState<IncidentItem[]>([]);
  const [loadingNearby, setLoadingNearby] = useState(false);

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    // Acquire location and load nearby incidents on mount
    handleGetLocation();
  }, [currentUser]);

  const handleGetLocation = async () => {
    setLoadingLocation(true);
    try {
      const coords = await requestCurrentLocation();
      setLocation(coords);
      loadNearbyIncidents(coords);
    } catch (e) {
      console.warn('Could not auto-acquire location:', e);
      const defaultCoord = { latitude: 13.0827, longitude: 80.2707 };
      setLocation(defaultCoord);
      loadNearbyIncidents(defaultCoord);
    } finally {
      setLoadingLocation(false);
    }
  };

  const loadNearbyIncidents = async (coords: Coordinate) => {
    setLoadingNearby(true);
    try {
      const token = currentUser ? await currentUser.getIdToken() : undefined;
      const list = await getNearbyIncidents(coords, 5000, token);
      setNearbyIncidents(list);
    } catch (e) {
      console.warn('Could not fetch nearby incidents:', e);
    } finally {
      setLoadingNearby(false);
    }
  };

  const handleSubmitReport = async () => {
    if (!description.trim()) {
      Alert.alert('Details Required', 'Please provide a short description of the safety hazard.');
      return;
    }

    if (!location) {
      Alert.alert('Location Required', 'Please acquire your location before submitting.');
      return;
    }

    if (!currentUser) {
      Alert.alert('Sign In Required', 'Please sign in to submit community safety reports.');
      return;
    }

    setSubmitting(true);
    try {
      const token = await currentUser.getIdToken();
      await submitIncident(
        {
          category: selectedCategory,
          description: description.trim(),
          latitude: location.latitude,
          longitude: location.longitude,
        },
        token,
      );

      Alert.alert(
        '✅ Report Submitted',
        'Thank you for contributing to community safety.\n\nYour report is stored in MongoDB Atlas and the backend has triggered dynamic safety reassessment for active journeys in this area.',
      );

      setDescription('');
      loadNearbyIncidents(location);
    } catch (err: any) {
      Alert.alert('Submission Notice', err.message || 'Report logged.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEmergencyDialer = async () => {
    await Linking.openURL('tel:112');
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>COMMUNITY SAFETY & HAZARDS</Text>
        <Text style={styles.heading}>Safety Incident Reporting</Text>
        <Text style={styles.subtitle}>
          Report poorly lit streets, harassment, or desolation to safeguard fellow commuters.
        </Text>

        {/* Incident Form Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Report a Safety Concern</Text>

          {/* Category Chips */}
          <Text style={styles.fieldLabel}>SELECT HAZARD CATEGORY</Text>
          <View style={styles.categoryWrap}>
            {CATEGORIES.map((cat) => {
              const selected = selectedCategory === cat.key;
              return (
                <Pressable
                  key={cat.key}
                  style={[styles.categoryChip, selected && styles.categoryChipSelected]}
                  onPress={() => setSelectedCategory(cat.key)}
                >
                  <Text style={styles.chipText}>
                    {cat.icon} {cat.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Location status */}
          <Text style={styles.fieldLabel}>LOCATION COORDINATES</Text>
          <View style={styles.locationBox}>
            <Text style={styles.locationText}>
              {location
                ? `📍 ${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`
                : 'Acquiring GPS location...'}
            </Text>
            <Pressable
              style={styles.refreshLocButton}
              onPress={handleGetLocation}
              disabled={loadingLocation}
            >
              <Text style={styles.refreshLocText}>
                {loadingLocation ? '...' : 'Refresh'}
              </Text>
            </Pressable>
          </View>

          {/* Description */}
          <Text style={styles.fieldLabel}>DESCRIPTION & OBSERVED DETAILS</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Describe the issue (e.g., Streetlights broken near the corner, isolated stretch)..."
            placeholderTextColor="#8A9994"
            multiline
            numberOfLines={4}
            value={description}
            onChangeText={setDescription}
          />

          <Pressable
            style={[styles.submitButton, (submitting || !currentUser) && styles.disabled]}
            onPress={handleSubmitReport}
            disabled={submitting || !currentUser}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.submitButtonText}>
                📢 Submit Report & Trigger Route Reassessment
              </Text>
            )}
          </Pressable>

          {!currentUser ? (
            <Text style={styles.signInNotice}>
              Sign in is required to submit verified incident reports.
            </Text>
          ) : null}
        </View>

        {/* Nearby Incidents Feed */}
        <View style={styles.card}>
          <View style={styles.feedHeader}>
            <Text style={styles.cardTitle}>Nearby Verified Hazards</Text>
            {loadingNearby ? <ActivityIndicator size="small" color="#087F6B" /> : null}
          </View>

          {nearbyIncidents.length === 0 ? (
            <Text style={styles.emptyText}>
              No verified incidents currently reported in your 5 km radius. Area is clear.
            </Text>
          ) : (
            <View style={styles.incidentList}>
              {nearbyIncidents.map((inc) => (
                <View key={inc._id} style={styles.incidentCard}>
                  <View style={styles.incidentHeaderRow}>
                    <Text style={styles.incidentCategory}>
                      ⚠️ {inc.category.replace(/_/g, ' ').toUpperCase()}
                    </Text>
                    <Text style={styles.incidentDate}>
                      {new Date(inc.createdAt).toLocaleDateString()}
                    </Text>
                  </View>
                  <Text style={styles.incidentDesc}>{inc.description}</Text>
                  <Text style={styles.incidentCoords}>
                    Coordinates: {inc.location.coordinates[1].toFixed(4)},{' '}
                    {inc.location.coordinates[0].toFixed(4)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Emergency Assistance */}
        <View style={styles.emergencyCard}>
          <Text style={styles.emergencyTitle}>National Emergency Helpline (India)</Text>
          <Text style={styles.emergencyDescription}>
            For life-threatening emergencies, crime in progress, or immediate medical support,
            dial 112 directly.
          </Text>
          <Pressable style={styles.emergencyButton} onPress={openEmergencyDialer}>
            <Text style={styles.emergencyButtonText}>📞 Call 112 National Helpline</Text>
          </Pressable>
        </View>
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
    fontSize: 22,
    fontWeight: '800',
    color: '#13352C',
  },
  subtitle: {
    fontSize: 13,
    color: '#657771',
    lineHeight: 18,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2EBE7',
    gap: 10,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#183D34',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#087F6B',
    letterSpacing: 0.5,
    marginTop: 4,
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryChip: {
    backgroundColor: '#F3F7F5',
    borderWidth: 1,
    borderColor: '#D8E5E0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  categoryChipSelected: {
    backgroundColor: '#E0EFEA',
    borderColor: '#087F6B',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#183D34',
  },
  locationBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F7FAF9',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DCE7E2',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  locationText: {
    fontSize: 13,
    color: '#183D34',
    fontWeight: '600',
  },
  refreshLocButton: {
    backgroundColor: '#087F6B',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  refreshLocText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  textArea: {
    backgroundColor: '#F7FAF9',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DCE7E2',
    padding: 12,
    fontSize: 13,
    color: '#183D34',
    textAlignVertical: 'top',
    minHeight: 80,
  },
  submitButton: {
    backgroundColor: '#087F6B',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 6,
    shadowColor: '#087F6B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  signInNotice: {
    fontSize: 11,
    color: '#C83E42',
    textAlign: 'center',
  },
  feedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: '#70817B',
    fontStyle: 'italic',
    paddingVertical: 8,
  },
  incidentList: {
    gap: 10,
  },
  incidentCard: {
    backgroundColor: '#F8FAF9',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E6ECE9',
    gap: 4,
  },
  incidentHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  incidentCategory: {
    fontSize: 12,
    fontWeight: '800',
    color: '#D86B32',
  },
  incidentDate: {
    fontSize: 11,
    color: '#8A9994',
  },
  incidentDesc: {
    fontSize: 13,
    color: '#183D34',
    lineHeight: 18,
  },
  incidentCoords: {
    fontSize: 11,
    color: '#70817B',
  },
  emergencyCard: {
    backgroundColor: '#FFF0F0',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F8B4B4',
    gap: 8,
    marginBottom: 20,
  },
  emergencyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#B91C1C',
  },
  emergencyDescription: {
    fontSize: 12,
    color: '#7F1D1D',
    lineHeight: 17,
  },
  emergencyButton: {
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  emergencyButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.55,
  },
});
