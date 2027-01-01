import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import api from './api';

type NotificationsModule = typeof import('expo-notifications');

/**
 * Android Expo Go cannot do remote push (removed in SDK 53) and merely LOADING the library there
 * prints a loud error. So the library is only loaded where push can work: development/production
 * builds, and iOS.
 */
const pushUnsupportedHere =
  Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let cached: NotificationsModule | null | undefined;
function notifications(): NotificationsModule | null {
  if (cached !== undefined) return cached;
  cached = pushUnsupportedHere ? null : (require('expo-notifications') as NotificationsModule);
  return cached;
}

/**
 * Push notifications through Expo's free push service.
 *
 * Honest limits (so nobody is surprised during a demo):
 *  - they need a real phone (not a simulator);
 *  - Android: not available inside Expo Go (SDK 53+); use a development build (`npx expo run:android`);
 *  - iOS: needs a paid Apple Developer account;
 *  - delivery is best effort, so SOS also opens an SMS to your contacts.
 */
export type PushSetupResult =
  | { ok: true; token: string }
  | { ok: false; reason: string };

export function configureNotifications(): void {
  const Notifications = notifications();
  if (!Notifications) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** When someone taps an SOS notification, open the shared location. */
export function listenForNotificationTaps(): () => void {
  const Notifications = notifications();
  if (!Notifications) return () => undefined;
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const url = response.notification.request.content.data?.shareUrl;
    if (typeof url === 'string' && url.startsWith('https://')) {
      void Linking.openURL(url);
    }
  });
  return () => subscription.remove();
}

export async function registerForPush(): Promise<PushSetupResult> {
  try {
    const Notifications = notifications();
    if (!Notifications) {
      return {
        ok: false,
        reason: 'Push notifications are not available in Expo Go on Android. Use a development build (see docs/DEPLOYMENT.md). SOS still sends an SMS.',
      };
    }
    if (!Device.isDevice) {
      return { ok: false, reason: 'Push notifications need a real phone, not a simulator.' };
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('sos', {
        name: 'Emergency alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 400, 200, 400],
        lightColor: '#C83E42',
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') {
      return { ok: false, reason: 'Notification permission was not granted.' };
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) {
      return {
        ok: false,
        reason: 'No Expo project id found. Run `npx eas init` once so push tokens can be created.',
      };
    }

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.put('/auth/device-token', { token });
    return { ok: true, token };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'Push setup failed.' };
  }
}
