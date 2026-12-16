import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { getReviewQueue, reviewIncident, type ReviewIncident } from '../services/routes';

type Tab = 'pending' | 'under_review';

const label = (category: string) => category.replace(/_/g, ' ');

export default function ReviewScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('pending');
  const [items, setItems] = useState<ReviewIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (status: Tab) => {
    setLoading(true);
    setError(null);
    try {
      setItems(await getReviewQueue(status));
    } catch (e) {
      setItems([]);
      setError(e instanceof Error ? e.message : 'Could not load reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  const act = async (id: string, status: 'under_review' | 'verified' | 'rejected') => {
    setBusyId(id);
    try {
      await reviewIncident(id, status);
      // Verified/rejected leave the queue; "under review" leaves the pending tab
      setItems((current) => current.filter((item) => item._id !== id));
    } catch (e) {
      Alert.alert('Could not update', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmVerify = (item: ReviewIncident) =>
    Alert.alert(
      'Verify this report?',
      'Verified reports raise the risk score of nearby routes for everyone. Only verify what you can confirm.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Verify', onPress: () => void act(item._id, 'verified') },
      ],
    );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Pressable onPress={() => router.back()}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.heading}>Review incident reports</Text>
        <Text style={styles.sub}>
          Reports are unconfirmed until you verify them. Only verified reports change safety scores.
        </Text>

        <View style={styles.tabs}>
          {(['pending', 'under_review'] as Tab[]).map((t) => (
            <Pressable key={t} style={[styles.tab, tab === t && styles.tabActive]} onPress={() => setTab(t)}>
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                {t === 'pending' ? 'Pending' : 'Under review'}
              </Text>
            </Pressable>
          ))}
        </View>

        {loading ? <ActivityIndicator color="#087F6B" style={{ marginTop: 24 }} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!loading && !error && items.length === 0 ? (
          <Text style={styles.empty}>Nothing waiting here. 🎉</Text>
        ) : null}

        {items.map((item) => {
          const [lng, lat] = item.location.coordinates;
          const busy = busyId === item._id;
          return (
            <View key={item._id} style={styles.card}>
              <Text style={styles.category}>{label(item.category).toUpperCase()}</Text>
              <Text style={styles.desc}>{item.description || 'No description provided.'}</Text>
              <Text style={styles.meta}>
                {new Date(item.createdAt).toLocaleString()} · {lat.toFixed(4)}, {lng.toFixed(4)}
              </Text>
              <Pressable
                onPress={() =>
                  void Linking.openURL(`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`)
                }
              >
                <Text style={styles.link}>View location on map</Text>
              </Pressable>
              <View style={[styles.actions, busy && { opacity: 0.5 }]}>
                {tab === 'pending' ? (
                  <Pressable disabled={busy} style={styles.btnNeutral} onPress={() => void act(item._id, 'under_review')}>
                    <Text style={styles.btnNeutralText}>Start review</Text>
                  </Pressable>
                ) : null}
                <Pressable disabled={busy} style={styles.btnReject} onPress={() => void act(item._id, 'rejected')}>
                  <Text style={styles.btnRejectText}>Reject</Text>
                </Pressable>
                <Pressable disabled={busy} style={styles.btnVerify} onPress={() => confirmVerify(item)}>
                  <Text style={styles.btnVerifyText}>Verify</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F5F8F7' },
  container: { padding: 20, paddingBottom: 60 },
  back: { color: '#087F6B', fontWeight: '800', fontSize: 15, marginBottom: 12 },
  heading: { color: '#183D34', fontSize: 24, fontWeight: '900' },
  sub: { color: '#70817B', fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 16 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  tab: { flex: 1, padding: 12, borderRadius: 12, backgroundColor: '#EAF2EF', alignItems: 'center' },
  tabActive: { backgroundColor: '#087F6B' },
  tabText: { color: '#183D34', fontWeight: '800', fontSize: 13 },
  tabTextActive: { color: '#FFFFFF' },
  error: { color: '#812E2D', backgroundColor: '#FFF0EF', padding: 12, borderRadius: 12, marginTop: 8 },
  empty: { color: '#70817B', textAlign: 'center', marginTop: 28 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#E0E9E5' },
  category: { color: '#C83E42', fontWeight: '900', fontSize: 12, letterSpacing: 0.5 },
  desc: { color: '#183D34', fontSize: 14, lineHeight: 20, marginTop: 6 },
  meta: { color: '#82918A', fontSize: 11, marginTop: 8 },
  link: { color: '#087F6B', fontWeight: '700', fontSize: 12, marginTop: 6 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  btnNeutral: { flex: 1, padding: 11, borderRadius: 10, backgroundColor: '#EAF2EF', alignItems: 'center' },
  btnNeutralText: { color: '#183D34', fontWeight: '800', fontSize: 12 },
  btnReject: { flex: 1, padding: 11, borderRadius: 10, backgroundColor: '#FFF0EF', alignItems: 'center' },
  btnRejectText: { color: '#C83E42', fontWeight: '800', fontSize: 12 },
  btnVerify: { flex: 1, padding: 11, borderRadius: 10, backgroundColor: '#087F6B', alignItems: 'center' },
  btnVerifyText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
});
