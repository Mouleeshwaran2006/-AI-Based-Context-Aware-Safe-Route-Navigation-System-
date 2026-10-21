import React, { useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  createUserWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../services/auth';
import { syncUserProfile } from '../services/api';

export default function RegisterScreen() {
  const router = useRouter();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [firebaseAccountCreated, setFirebaseAccountCreated] = useState(false);

  const handleRegister = async () => {
    if (!name.trim() || !email.trim() || !password) {
      setErrorMessage('Complete all fields.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Use a password with at least six characters.');
      return;
    }

    if (!isFirebaseConfigured) {
      setErrorMessage(
        'Firebase is not configured. Add the Firebase Web API key and project ID to mobile/.env, then restart Expo.',
      );
      return;
    }

    let accountCreated = false;
    try {
      setLoading(true);
      setErrorMessage(null);
      setFirebaseAccountCreated(false);

      const result = await createUserWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );
      accountCreated = true;
      setFirebaseAccountCreated(true);

      await updateProfile(result.user, {
        displayName: name.trim(),
      });

      // Synchronize newly created user with backend MongoDB profile
      await syncUserProfile({
        getIdToken: () => result.user.getIdToken(),
        displayName: name.trim(),
        phoneNumber: null,
      });
      router.replace('/profile' as never);
    } catch (error) {
      setErrorMessage(
        accountCreated
          ? `Your Firebase account was created and you are signed in, but SafeRoute could not finish profile setup: ${
              error instanceof Error ? error.message : 'Unknown backend error.'
            }`
          : error instanceof Error
            ? error.message
            : 'Unable to create the account.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Text style={styles.brand}>SafeRoute</Text>
        <Text style={styles.heading}>Create account</Text>
        <Text style={styles.subtitle}>
          Set up your account to get started.
        </Text>

        <TextInput
          style={styles.input}
          placeholder="Full name"
          placeholderTextColor="#82918A"
          value={name}
          onChangeText={(value) => {
            setName(value);
            setErrorMessage(null);
          }}
        />

        <TextInput
          style={styles.input}
          placeholder="Email address"
          placeholderTextColor="#82918A"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setErrorMessage(null);
          }}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <TextInput
          style={styles.input}
          placeholder="Password"
          placeholderTextColor="#82918A"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setErrorMessage(null);
          }}
          secureTextEntry
        />

        {errorMessage ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {errorMessage}
          </Text>
        ) : null}

        <Pressable
          style={styles.button}
          onPress={handleRegister}
          disabled={loading}
        >
          <Text style={styles.buttonText}>
            {loading ? 'Creating account...' : 'Create account'}
          </Text>
        </Pressable>

        {firebaseAccountCreated ? (
          <Pressable onPress={() => router.replace('/profile' as never)}>
            <Text style={styles.link}>Continue to your profile</Text>
          </Pressable>
        ) : null}

        <Pressable onPress={() => router.push('/login' as never)}>
          <Text style={styles.link}>
            Already registered? Sign in
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F5F8F7',
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  brand: {
    color: '#087F6B',
    fontSize: 20,
    fontWeight: '900',
  },
  heading: {
    color: '#183D34',
    fontSize: 30,
    fontWeight: '900',
    marginTop: 25,
  },
  subtitle: {
    color: '#70817B',
    fontSize: 14,
    marginTop: 8,
    marginBottom: 25,
  },
  error: {
    color: '#C83E42',
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 12,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E9E5',
    borderRadius: 12,
    padding: 15,
    marginBottom: 14,
    color: '#183D34',
  },
  button: {
    backgroundColor: '#087F6B',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 5,
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
  },
  link: {
    color: '#087F6B',
    textAlign: 'center',
    fontWeight: '700',
    marginTop: 20,
  },
});
