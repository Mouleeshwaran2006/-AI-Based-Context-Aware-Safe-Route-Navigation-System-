import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

export type PickedPhoto = { uri: string; base64: string };

/**
 * Take or choose ONE photo. Only still images are accepted (no video), the quality is lowered
 * to keep uploads small, and the server removes all metadata (GPS, device info) anyway.
 */
export async function pickPhoto(source: 'camera' | 'library'): Promise<PickedPhoto | null> {
  try {
    const permission =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== 'granted') {
      Alert.alert(
        source === 'camera' ? 'Camera access needed' : 'Photo access needed',
        'Please allow access in your phone settings to add a photo.',
      );
      return null;
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.5,
      base64: true,
      exif: false,
    };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.assets?.[0];
    if (result.canceled || !asset?.uri || !asset.base64) return null;
    return { uri: asset.uri, base64: asset.base64 };
  } catch (error) {
    Alert.alert('Could not open the photo picker', error instanceof Error ? error.message : 'Please try again.');
    return null;
  }
}

export const PHOTO_PRIVACY_NOTE =
  'Please do not include faces or vehicle number plates. Photos are reviewed before anyone else can see them, and the location data inside the file is removed.';
