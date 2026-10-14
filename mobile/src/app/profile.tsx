import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth } from '../services/auth';
import BottomNavigation from '../components/common/BottomNavigation';

export default function ProfileScreen() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return unsubscribe;
  }, []);

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      Alert.alert('Signed out', 'You have been signed out successfully.');
    } catch (error) {
      Alert.alert(
        'Sign out error',
        error instanceof Error ? error.message : 'Unable to sign out.',
      );
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>USER ACCOUNT</Text>
        <Text style={styles.heading}>Profile & Settings</Text>
        <Text style={styles.subtitle}>
          Manage your personal safety profile and preferences.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Account Details</Text>
          {currentUser ? (
            <View style={styles.userInfo}>
              <Text style={styles.userName}>
                {currentUser.displayName || 'SafeRoute User'}
              </Text>
              <Text style={styles.userEmail}>{currentUser.email}</Text>
              <Text style={styles.userStatus}>Status: Authenticated</Text>
              <Pressable
                style={styles.signOutButton}
                onPress={handleSignOut}
              >
                <Text style={styles.signOutButtonText}>Sign out</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.notSignedIn}>
              <Text style={styles.notSignedInText}>
                You are not currently signed in.
              </Text>
              <Pressable
                style={styles.signInButton}
                onPress={() => router.push('/login')}
              >
                <Text style={styles.signInButtonText}>Sign in / Register</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Emergency Contacts</Text>
          <Text style={styles.cardDescription}>
            Configure trusted contacts who will receive emergency notifications
            and journey-sharing updates.
          </Text>
          <Text style={styles.cardMeta}>No trusted contacts saved yet.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Preferences & Permissions</Text>
          <Text style={styles.cardDescription}>
            Location: Foreground access permitted when requested.
          </Text>
          <Text style={styles.cardDescription}>
            Notifications: Push notifications configured via Firebase.
          </Text>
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
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 8,
  },
  cardDescription: {
    color: '#70817B',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  cardMeta: {
    color: '#8A9690',
    fontSize: 11,
    marginTop: 10,
  },
  userInfo: {
    gap: 6,
    marginTop: 4,
  },
  userName: {
    color: '#183D34',
    fontSize: 18,
    fontWeight: '800',
  },
  userEmail: {
    color: '#087F6B',
    fontSize: 14,
    fontWeight: '600',
  },
  userStatus: {
    color: '#16865D',
    fontSize: 12,
    marginTop: 4,
  },
  signOutButton: {
    marginTop: 14,
    backgroundColor: '#FFF0EF',
    borderWidth: 1,
    borderColor: '#F0D9D7',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
  },
  signOutButtonText: {
    color: '#C83E42',
    fontSize: 13,
    fontWeight: '800',
  },
  notSignedIn: {
    gap: 12,
    marginTop: 4,
  },
  notSignedInText: {
    color: '#70817B',
    fontSize: 13,
  },
  signInButton: {
    backgroundColor: '#087F6B',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
  },
  signInButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
});
