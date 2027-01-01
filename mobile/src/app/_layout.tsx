import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import { StatusBar } from 'expo-status-bar';
import { auth } from '../services/auth';
import { configureNotifications, listenForNotificationTaps, registerForPush } from '../services/push';

configureNotifications();

export default function RootLayout() {
  // Register this phone for push alerts whenever someone signs in; failures are non-fatal because
  // SOS always has the SMS fallback.
  useEffect(() => {
    const stopTaps = listenForNotificationTaps();
    const stopAuth = onAuthStateChanged(auth, (user) => {
      if (!user) return;
      registerForPush().then((result) => {
        if (!result.ok) console.log('Push not enabled:', result.reason);
      });
    });
    return () => {
      stopTaps();
      stopAuth();
    };
  }, []);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        initialRouteName="index"
        screenOptions={{
          headerShown: false,
          contentStyle: {
            backgroundColor: '#F5F8F7',
          },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="map" />
        <Stack.Screen name="safety" />
        <Stack.Screen name="login" />
        <Stack.Screen name="register" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="journey" />
        <Stack.Screen name="review" />
      </Stack>
    </>
  );
}
