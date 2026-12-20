import React, { useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { auth } from '../../services/auth';
import { requestCurrentLocation } from '../../services/location';
import { PHOTO_PRIVACY_NOTE, pickPhoto, type PickedPhoto } from '../../services/pickPhoto';
import { uploadPhoto } from '../../services/photos';

/** "Add a photo of where you are": appears on route previews for others once a reviewer approves it. */
export default function PhotoUploadCard() {
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [caption, setCaption] = useState('');
  const [road, setRoad] = useState('');
  const [busy, setBusy] = useState(false);

  const choose = async (source: 'camera' | 'library') => {
    const picked = await pickPhoto(source);
    if (picked) setPhoto(picked);
  };

  const send = async () => {
    if (!photo) return;
    if (!auth.currentUser) {
      Alert.alert('Sign in to share photos', 'Photos need an account so we can prevent abuse.');
      return;
    }
    setBusy(true);
    try {
      const location = await requestCurrentLocation();
      const result = await uploadPhoto({
        base64: photo.base64,
        location,
        caption: caption.trim() || undefined,
        roadName: road.trim() || undefined,
      });
      setPhoto(null);
      setCaption('');
      setRoad('');
      Alert.alert('Photo received', result.message);
    } catch (error) {
      Alert.alert('Photo not sent', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Add a photo of this place</Text>
      <Text style={styles.desc}>
        Help others see what a road looks like before they walk or drive it: lighting, crowds, road
        condition. The photo is placed at your current location.
      </Text>
      <Text style={styles.privacy}>{PHOTO_PRIVACY_NOTE}</Text>

      <View style={styles.row}>
        <Pressable style={styles.pickButton} onPress={() => choose('camera')}>
          <Text style={styles.pickText}>📷 Take photo</Text>
        </Pressable>
        <Pressable style={styles.pickButton} onPress={() => choose('library')}>
          <Text style={styles.pickText}>🖼️ Choose photo</Text>
        </Pressable>
      </View>

      {photo ? (
        <View style={{ marginTop: 12 }}>
          <Image source={{ uri: photo.uri }} style={styles.preview} resizeMode="cover" />
          <TextInput style={styles.input} placeholder="Road or place name (optional)" placeholderTextColor="#82918A" value={road} onChangeText={setRoad} maxLength={200} />
          <TextInput style={styles.input} placeholder="What should people know? (optional)" placeholderTextColor="#82918A" value={caption} onChangeText={setCaption} maxLength={200} />
          <Pressable style={[styles.send, busy && { opacity: 0.6 }]} onPress={send} disabled={busy}>
            <Text style={styles.sendText}>{busy ? 'Uploading…' : 'Upload for review'}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18, marginBottom: 16, borderWidth: 1, borderColor: '#E0E9E5' },
  title: { color: '#183D34', fontSize: 16, fontWeight: '900' },
  desc: { color: '#70817B', fontSize: 13, lineHeight: 19, marginTop: 6 },
  privacy: { color: '#7A4B00', fontSize: 12, lineHeight: 17, marginTop: 8, backgroundColor: '#FFF7E8', padding: 10, borderRadius: 10 },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  pickButton: { flex: 1, backgroundColor: '#EAF2EF', borderRadius: 12, padding: 13, alignItems: 'center', borderWidth: 1, borderColor: '#CFE0D9' },
  pickText: { color: '#183D34', fontWeight: '800', fontSize: 13 },
  preview: { width: '100%', height: 180, borderRadius: 12, backgroundColor: '#EAF2EF' },
  input: { marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: '#E0E9E5', padding: 12, color: '#183D34', fontSize: 13 },
  send: { marginTop: 12, backgroundColor: '#087F6B', borderRadius: 12, padding: 14, alignItems: 'center' },
  sendText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
});
