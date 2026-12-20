import React, { useState } from 'react';
import { Alert, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { absoluteUrl, flagPhoto, type RoutePhoto } from '../../services/photos';

type Props = {
  photo: RoutePhoto | null;
  onClose: () => void;
};

export default function PhotoViewer({ photo, onClose }: Props) {
  const [busy, setBusy] = useState(false);

  const report = async () => {
    if (!photo) return;
    setBusy(true);
    try {
      Alert.alert('Reported', await flagPhoto(photo._id));
      onClose();
    } catch (error) {
      Alert.alert('Could not report', error instanceof Error ? error.message : 'Please sign in and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={!!photo} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {photo ? (
          <View style={styles.card}>
            <Image source={{ uri: absoluteUrl(photo.imageUrl) }} style={styles.image} resizeMode="contain" />
            <Text style={styles.road}>{photo.roadName || 'Road photo'}</Text>
            {photo.caption ? <Text style={styles.caption}>{photo.caption}</Text> : null}
            <Text style={styles.meta}>
              Shared by a community member · {new Date(photo.createdAt).toLocaleDateString()}
              {photo.distanceMeters !== undefined ? ` · ${photo.distanceMeters} m from your route` : ''}
            </Text>
            <Text style={styles.note}>Photos show conditions at the time they were taken and may be out of date.</Text>
            <View style={styles.row}>
              <Pressable style={styles.report} onPress={report} disabled={busy}>
                <Text style={styles.reportText}>{busy ? 'Reporting…' : '⚑ Report this photo'}</Text>
              </Pressable>
              <Pressable style={styles.close} onPress={onClose}>
                <Text style={styles.closeText}>Close</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 14 },
  image: { width: '100%', height: 320, borderRadius: 12, backgroundColor: '#EAF2EF' },
  road: { color: '#183D34', fontSize: 16, fontWeight: '900', marginTop: 12 },
  caption: { color: '#3C5A52', fontSize: 14, lineHeight: 20, marginTop: 4 },
  meta: { color: '#70817B', fontSize: 11, marginTop: 8 },
  note: { color: '#82918A', fontSize: 11, fontStyle: 'italic', marginTop: 4 },
  row: { flexDirection: 'row', gap: 10, marginTop: 14 },
  report: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: '#F0D9D7', padding: 12, alignItems: 'center' },
  reportText: { color: '#C83E42', fontWeight: '800', fontSize: 12 },
  close: { flex: 1, borderRadius: 12, backgroundColor: '#087F6B', padding: 12, alignItems: 'center' },
  closeText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
});
