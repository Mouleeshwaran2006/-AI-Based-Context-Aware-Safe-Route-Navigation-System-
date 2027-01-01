import React, { useState } from 'react';
import {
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
import { useRouter } from 'expo-router';

import BottomNavigation from '../components/common/BottomNavigation';
import PhotoUploadCard from '../components/photos/PhotoUploadCard';
import { auth } from '../services/auth';
import { requestCurrentLocation } from '../services/location';
import { submitIncidentReport } from '../services/routes';
import { confirmAndSendSos } from '../services/sos';
import type { IncidentCategory } from '../types/route';

const REPORT_CATEGORIES: Array<{ value: IncidentCategory; label: string }> = [
  { value: 'harassment', label: 'Harassment' },
  { value: 'poor_lighting', label: 'Poor lighting' },
  { value: 'unsafe_area', label: 'Unsafe area' },
  { value: 'suspicious_activity', label: 'Suspicious activity' },
  { value: 'other', label: 'Other' },
];

const safetyItems = [
  {
    title: 'Check your route',
    description:
      'Review route alternatives and consider road conditions, lighting, transport availability, and other relevant information.',
  },
  {
    title: 'Share your journey',
    description:
      'Add emergency contacts in your Profile. If you press SOS, they receive your location by SMS.',
  },
  {
    title: 'Review safety assessments',
    description:
      'Risk scores are estimates based on available information. Missing or outdated reports can affect their reliability.',
  },
  {
    title: 'Prepare for emergencies',
    description:
      'Keep your phone charged and know the local emergency number. Do not depend solely on this application for emergency assistance.',
  },
];

export default function SafetyScreen() {
  const router = useRouter();
  const [category, setCategory] = useState<IncidentCategory>('harassment');
  const [description, setDescription] = useState('');
  const [reporting, setReporting] = useState(false);

  const openEmergencyDialer = async () => {
    await Linking.openURL('tel:112');
  };

  const handleReport = async () => {
    if (!auth.currentUser) {
      Alert.alert('Sign in to report', 'Reports need an account so we can prevent spam.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign in', onPress: () => router.push('/login' as never) },
      ]);
      return;
    }
    setReporting(true);
    try {
      const location = await requestCurrentLocation();
      const result = await submitIncidentReport({
        category,
        description: description.trim() || undefined,
        location,
      });
      setDescription('');
      Alert.alert('Report received', result.message);
    } catch (error) {
      Alert.alert('Report not sent', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setReporting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>PERSONAL SAFETY</Text>

        <Text style={styles.heading}>Safety & Help</Text>

        <Text style={styles.subtitle}>
          Guidance for planning and managing your journey.
        </Text>

        {safetyItems.map((item) => (
          <View key={item.title} style={styles.card}>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <Text style={styles.cardDescription}>
              {item.description}
            </Text>
          </View>
        ))}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Report an unsafe place</Text>
          <Text style={styles.cardDescription}>
            Reports use your current location. They are reviewed before they can change any safety
            score, so they never count as confirmed crime on their own.
          </Text>
          <View style={styles.chipRow}>
            {REPORT_CATEGORIES.map((item) => (
              <Pressable
                key={item.value}
                onPress={() => setCategory(item.value)}
                style={[styles.chip, category === item.value && styles.chipActive]}
              >
                <Text style={[styles.chipText, category === item.value && styles.chipTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.reportInput}
            placeholder="What did you notice? (optional)"
            placeholderTextColor="#82918A"
            value={description}
            onChangeText={setDescription}
            maxLength={500}
            multiline
          />
          <Pressable
            style={[styles.reportButton, reporting && { opacity: 0.6 }]}
            onPress={handleReport}
            disabled={reporting}
          >
            <Text style={styles.reportButtonText}>
              {reporting ? 'Sending…' : 'Report at my location'}
            </Text>
          </Pressable>
        </View>

        <PhotoUploadCard />

        <View style={styles.emergencyCard}>
          <Text style={styles.emergencyTitle}>
            Emergency assistance
          </Text>

          <Text style={styles.emergencyDescription}>
            In India, 112 is the national emergency response number.
            Use the official emergency service directly when necessary.
          </Text>

          <Pressable style={styles.emergencyButton} onPress={() => confirmAndSendSos()}>
            <Text style={styles.emergencyButtonText}>Send SOS to my contacts</Text>
          </Pressable>

          <Pressable
            style={[styles.emergencyButton, { backgroundColor: '#812E2D', marginTop: 10 }]}
            onPress={openEmergencyDialer}
          >
            <Text style={styles.emergencyButtonText}>
              Open emergency dialer
            </Text>
          </Pressable>
        </View>

        <Text style={styles.disclaimer}>
          SOS opens a text message to your emergency contacts with your location; you must
          press send. It does not contact the police. In immediate danger, call 112. Safety
          scores are estimates, not guarantees.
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
  container: {
    padding: 20,
    paddingBottom: 28,
  },
  eyebrow: {
    color: '#087F6B',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginTop: 10,
  },
  heading: {
    color: '#183D34',
    fontSize: 30,
    fontWeight: '900',
    marginTop: 9,
  },
  subtitle: {
    color: '#70817B',
    fontSize: 13,
    lineHeight: 20,
    marginTop: 9,
    marginBottom: 22,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 17,
    marginBottom: 13,
    borderWidth: 1,
    borderColor: '#E0E9E5',
  },
  cardTitle: {
    color: '#183D34',
    fontSize: 15,
    fontWeight: '800',
  },
  cardDescription: {
    color: '#70817B',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 8,
  },
  emergencyCard: {
    backgroundColor: '#FFF0EF',
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#F0D9D7',
    padding: 18,
    marginTop: 8,
  },
  emergencyTitle: {
    color: '#812E2D',
    fontSize: 17,
    fontWeight: '900',
  },
  emergencyDescription: {
    color: '#865D5A',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 9,
  },
  emergencyButton: {
    backgroundColor: '#C83E42',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  emergencyButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { borderRadius: 18, borderWidth: 1, borderColor: '#CFE0D9', paddingVertical: 8, paddingHorizontal: 12, backgroundColor: '#F5F8F7' },
  chipActive: { backgroundColor: '#087F6B', borderColor: '#087F6B' },
  chipText: { color: '#183D34', fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: '#FFFFFF' },
  reportInput: { marginTop: 12, minHeight: 64, borderRadius: 12, borderWidth: 1, borderColor: '#E0E9E5', padding: 12, color: '#183D34', fontSize: 13, textAlignVertical: 'top' },
  reportButton: { marginTop: 12, backgroundColor: '#183D34', borderRadius: 12, padding: 14, alignItems: 'center' },
  reportButtonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  disclaimer: {
    color: '#82918A',
    fontSize: 11,
    lineHeight: 17,
    marginTop: 18,
  },
});
