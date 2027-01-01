import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { buildMapHtml, DEFAULT_TILE_URL } from './leafletHtml';
import { toMapState } from './mapState';
import type { RouteMapProps } from './RouteMap';

const HTML = buildMapHtml(process.env.EXPO_PUBLIC_TILE_URL || DEFAULT_TILE_URL);

export default function RouteMap({
  origin,
  destination,
  routes,
  selectedRouteId,
  onRouteSelect,
  currentPosition,
  heatmap,
  photos,
  onPhotoSelect,
}: RouteMapProps) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const state = useMemo(
    () => toMapState({ origin, destination, routes, selectedRouteId, currentPosition, heatmap, photos }),
    [origin, destination, routes, selectedRouteId, currentPosition, heatmap, photos],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      try {
        const message = JSON.parse(String(event.data));
        if (message.type === 'ready') setReady(true);
        if (message.type === 'routeSelect' && typeof message.id === 'string') {
          onRouteSelect(message.id);
        }
        if (message.type === 'photoSelect' && typeof message.id === 'string') {
          onPhotoSelect?.(message.id);
        }
      } catch {
        // ignore messages that are not ours
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onRouteSelect, onPhotoSelect]);

  useEffect(() => {
    if (!ready) return;
    frameRef.current?.contentWindow?.postMessage(JSON.stringify({ type: 'update', state }), '*');
  }, [ready, state]);

  return (
    <View style={styles.container}>
      <iframe
        ref={frameRef}
        title="Route map"
        srcDoc={HTML}
        style={{ border: 0, width: '100%', height: '100%', minHeight: 250 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 250, overflow: 'hidden', borderRadius: 18 },
});
