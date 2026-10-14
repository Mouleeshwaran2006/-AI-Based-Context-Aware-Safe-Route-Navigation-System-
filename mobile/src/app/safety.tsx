import React from 'react';
import {
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import BottomNavigation from '../components/common/BottomNavigation';

const safetyItems = [
  {
    title: 'Check your route',
    description:
      'Review route alternatives and consider road conditions, lighting, transport availability, and other relevant information.',
  },
  {
    title: 'Share your journey',
    description:
      'When journey-sharing is implemented, use it to let a trusted contact know your intended route and expected arrival.',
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
  const openEmergencyDialer = async () => {
    await Linking.openURL('tel:112');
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

        <View style={styles.emergencyCard}>
          <Text style={styles.emergencyTitle}>
            Emergency assistance
          </Text>

          <Text style={styles.emergencyDescription}>
            In India, 112 is the national emergency response number.
            Use the official emergency service directly when necessary.
          </Text>

          <Pressable
            style={styles.emergencyButton}
            onPress={openEmergencyDialer}
          >
            <Text style={styles.emergencyButtonText}>
              Open emergency dialer
            </Text>
          </Pressable>
        </View>

        <Text style={styles.disclaimer}>
          This screen provides general safety guidance. It does not dispatch
          police, send an SOS alert, or transmit your location to emergency
          services.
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
  disclaimer: {
    color: '#82918A',
    fontSize: 11,
    lineHeight: 17,
    marginTop: 18,
  },
});
