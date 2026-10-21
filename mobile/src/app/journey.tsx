import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import BottomNavigation from '../components/common/BottomNavigation';

export default function JourneyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    routeName?: string;
    source?: string;
    destination?: string;
    duration?: string;
  }>();

  const [isActive, setIsActive] = useState(true);

  const handleEndJourney = () => {
    Alert.alert(
      'End Journey',
      'Are you sure you want to conclude this journey?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Journey',
          style: 'destructive',
          onPress: () => {
            setIsActive(false);
            Alert.alert('Journey Ended', 'You have arrived safely.');
            router.replace('/');
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>ACTIVE JOURNEY</Text>
        <Text style={styles.heading}>Journey Tracker</Text>
        <Text style={styles.subtitle}>
          Live safety monitoring and route updates.
        </Text>

        <View style={styles.card}>
          <View style={styles.statusRow}>
            <Text style={styles.cardTitle}>Journey Status</Text>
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
                {isActive ? 'In Progress' : 'Completed'}
              </Text>
            </View>
          </View>

          <Text style={styles.routeDetail}>
            Route: {params.routeName || 'Assessed Safe Route'}
          </Text>
          <Text style={styles.routeDetail}>
            From: {params.source || 'Current Location'}
          </Text>
          <Text style={styles.routeDetail}>
            To: {params.destination || 'Destination'}
          </Text>
          <Text style={styles.routeDetail}>
            Est. Duration: {params.duration || '24 min'}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Safety Assessment</Text>
          <Text style={styles.cardDescription}>
            AI safety monitoring active. Context factors include street lighting,
            incident proximity, and route density.
          </Text>
          <Text style={styles.cardMeta}>
            Live socket updates will appear here when connected to the backend.
          </Text>
        </View>

        {isActive && (
          <Pressable
            style={styles.endButton}
            onPress={handleEndJourney}
          >
            <Text style={styles.endButtonText}>End Journey</Text>
          </Pressable>
        )}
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
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardTitle: {
    color: '#183D34',
    fontSize: 16,
    fontWeight: '800',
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
  routeDetail: {
    color: '#405D52',
    fontSize: 13,
    marginVertical: 3,
  },
  cardDescription: {
    color: '#70817B',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
  },
  cardMeta: {
    color: '#8A9690',
    fontSize: 11,
    marginTop: 10,
  },
  endButton: {
    backgroundColor: '#C83E42',
    borderRadius: 12,
    padding: 15,
    alignItems: 'center',
    marginTop: 12,
  },
  endButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
