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
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  type User,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../services/auth';
import { syncUserProfile } from '../services/api';

export default function LoginScreen() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verificationUser, setVerificationUser] = useState<User | null>(null);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(
    null,
  );

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setErrorMessage('Enter your email address and password.');
      return;
    }

    if (!isFirebaseConfigured) {
      setErrorMessage(
        'Firebase is not configured. Add the Firebase Web API key and project ID to mobile/.env, then restart Expo.',
      );
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    setVerificationUser(null);
    setVerificationMessage(null);

    let user: User;
    try {
      const credential = await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );
      user = credential.user;
      if (!user.emailVerified) {
        setVerificationUser(user);
        setVerificationMessage(
          `Your email address (${user.email}) is not verified yet. Verify it before using SafeRoute.`,
        );
        setLoading(false);
        return;
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to sign in.',
      );
      setLoading(false);
      return;
    }

    try {
      await syncUserProfile(user);
      router.replace('/profile');
    } catch (error) {
      setErrorMessage(
        `You are signed in with Firebase, but your SafeRoute profile could not be synchronized: ${
          error instanceof Error ? error.message : 'Unknown backend error.'
        }`,
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!verificationUser) return;

    try {
      setLoading(true);
      setErrorMessage(null);
      await sendEmailVerification(verificationUser);
      setVerificationMessage(
        `A new verification link was sent to ${verificationUser.email}.`,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to send the verification email.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!verificationUser) return;

    try {
      setLoading(true);
      setErrorMessage(null);
      await reload(verificationUser);
      if (!verificationUser.emailVerified) {
        setErrorMessage(
          'Your email is not verified yet. Open the link in your inbox, then try again.',
        );
        return;
      }

      await syncUserProfile({
        getIdToken: () => verificationUser.getIdToken(true),
        displayName: verificationUser.displayName,
        phoneNumber: verificationUser.phoneNumber,
      });
      router.replace('/profile');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to complete account setup.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Text style={styles.brand}>SafeRoute</Text>
        <Text style={styles.heading}>
          {verificationUser ? 'Verify your email' : 'Welcome back'}
        </Text>
        <Text style={styles.subtitle}>
          {verificationUser
            ? verificationMessage
            : 'Sign in to continue.'}
        </Text>

        {!verificationUser ? (
          <>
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
          </>
        ) : null}

        {errorMessage ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {errorMessage}
          </Text>
        ) : null}

        {verificationUser ? (
          <>
            <Pressable
              style={styles.button}
              onPress={handleCheckVerification}
              disabled={loading}
            >
              <Text style={styles.buttonText}>
                {loading ? 'Checking...' : "I've verified my email"}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleResendVerification}
              disabled={loading}
            >
              <Text style={styles.link}>
                {loading ? 'Please wait...' : 'Resend verification email'}
              </Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              style={styles.button}
              onPress={handleLogin}
              disabled={loading}
            >
              <Text style={styles.buttonText}>
                {loading ? 'Signing in...' : 'Sign in'}
              </Text>
            </Pressable>
            <Pressable onPress={() => router.push('/register')}>
              <Text style={styles.link}>Create a new account</Text>
            </Pressable>
          </>
        )}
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
