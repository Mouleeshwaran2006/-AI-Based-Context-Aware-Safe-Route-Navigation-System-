import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as SMS from 'expo-sms';
import { Alert, Linking } from 'react-native';
import api from './api';
import { auth } from './auth';
import type { Coordinate } from '../types/route';

type SosContact = { name: string; phone: string };

type SosApiResponse = {
  success: boolean;
  alreadyActive: boolean;
  noContacts?: boolean;
  sos: { _id: string };
  contacts: SosContact[];
  smsBody: string;
  shareUrl: string;
};

export type SosOutcome = {
  saved: boolean; // alert recorded on the server
  smsOpened: boolean; // SMS composer opened for the contacts
  contactsFound: number;
  sosId?: string;
};

const CONTACTS_CACHE_KEY = 'saferoute.sos.contacts.v1';

export async function cacheContacts(contacts: SosContact[]): Promise<void> {
  try {
    await AsyncStorage.setItem(CONTACTS_CACHE_KEY, JSON.stringify(contacts));
  } catch {
    // caching is best effort
  }
}

async function cachedContacts(): Promise<SosContact[]> {
  try {
    const raw = await AsyncStorage.getItem(CONTACTS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as SosContact[]) : [];
  } catch {
    return [];
  }
}

const shareUrl = ({ latitude, longitude }: Coordinate) =>
  `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;

async function bestLocation(): Promise<{ coordinate: Coordinate; accuracy?: number }> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new Error('Location permission is needed to share where you are.');
  }
  try {
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return {
      coordinate: { latitude: fix.coords.latitude, longitude: fix.coords.longitude },
      accuracy: fix.coords.accuracy ?? undefined,
    };
  } catch {
    const last = await Location.getLastKnownPositionAsync();
    if (!last) throw new Error('Could not get your location. Move to an open area and try again.');
    return {
      coordinate: { latitude: last.coords.latitude, longitude: last.coords.longitude },
      accuracy: last.coords.accuracy ?? undefined,
    };
  }
}

async function openSmsComposer(contacts: SosContact[], body: string): Promise<boolean> {
  const numbers = contacts.map((contact) => contact.phone);
  if (numbers.length === 0) return false;
  try {
    if (await SMS.isAvailableAsync()) {
      await SMS.sendSMSAsync(numbers, body);
      return true;
    }
  } catch {
    // fall through to the sms: link
  }
  try {
    await Linking.openURL(`sms:${numbers.join(',')}?body=${encodeURIComponent(body)}`);
    return true;
  } catch {
    return false;
  }
}

/**
 * 1) get the best available location  2) record the SOS on the server  3) open the phone's SMS
 * composer addressed to the emergency contacts with a map link.
 * If the server is unreachable we still build the SMS from cached contacts so a network problem
 * never blocks the alert.
 */
export async function sendSos(journeyId?: string | null): Promise<SosOutcome> {
  const { coordinate, accuracy } = await bestLocation();

  if (auth.currentUser) {
    try {
      const response = await api.post<SosApiResponse>('/sos', {
        location: { ...coordinate, ...(accuracy !== undefined ? { accuracyMeters: accuracy } : {}) },
        ...(journeyId ? { journeyId } : {}),
      });
      const { contacts, smsBody, sos } = response.data;
      await cacheContacts(contacts);
      const smsOpened = await openSmsComposer(contacts, smsBody);
      return { saved: true, smsOpened, contactsFound: contacts.length, sosId: sos._id };
    } catch {
      // network/server problem: fall back to an on-device alert below
    }
  }

  const contacts = await cachedContacts();
  const body = `EMERGENCY! I need help. My last known location: ${shareUrl(coordinate)}. Please call me or contact the police (112).`;
  const smsOpened = await openSmsComposer(contacts, body);
  return { saved: false, smsOpened, contactsFound: contacts.length };
}

/** Confirmation + result messaging shared by every screen that has an SOS button. */
export function confirmAndSendSos(journeyId?: string | null): void {
  Alert.alert(
    'Send emergency alert?',
    'This shares your live location with your emergency contacts by SMS. In immediate danger, call 112.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Call 112', onPress: () => void Linking.openURL('tel:112') },
      {
        text: 'Send SOS',
        style: 'destructive',
        onPress: async () => {
          try {
            const outcome = await sendSos(journeyId);
            if (outcome.contactsFound === 0) {
              Alert.alert(
                'No emergency contacts',
                'Add at least one emergency contact in your Profile so SOS can reach someone. If you are in danger, call 112 now.',
                [{ text: 'Call 112', onPress: () => void Linking.openURL('tel:112') }, { text: 'OK' }],
              );
              return;
            }
            Alert.alert(
              outcome.smsOpened ? 'Review and press send' : 'SMS could not be opened',
              outcome.saved
                ? 'Your alert is recorded. Press SEND in the message window so your contacts receive your location.'
                : 'We could not reach the server, so the alert is not recorded online. Press SEND in the message window so your contacts get your location.',
            );
          } catch (error) {
            Alert.alert(
              'SOS could not be sent',
              `${error instanceof Error ? error.message : 'Unknown problem.'}\n\nIf you are in danger, call 112.`,
              [{ text: 'Call 112', onPress: () => void Linking.openURL('tel:112') }, { text: 'OK' }],
            );
          }
        },
      },
    ],
  );
}
