import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import WebView, { type WebViewMessageEvent } from 'react-native-webview';
import { buildMapHtml, DEFAULT_TILE_URL } from './leafletHtml';
import { toMapState } from './mapState';
import type { RouteMapProps } from './RouteMap';

// react-native-webview's bundled typings resolve its props to `never` with this React Native
// version, so we describe just the props we use.
type MapWebViewHandle = { injectJavaScript: (script: string) => void };
type MapWebViewProps = {
  ref?: React.Ref<MapWebViewHandle>;
  originWhitelist: string[];
  source: { html: string; baseUrl: string };
  userAgent: string;
  onMessage: (event: WebViewMessageEvent) => void;
  javaScriptEnabled: boolean;
  domStorageEnabled: boolean;
  style: StyleProp<ViewStyle>;
  nestedScrollEnabled: boolean;
  scrollEnabled: boolean;
  setSupportMultipleWindows: boolean;
};
const MapWebView = WebView as unknown as React.ComponentType<MapWebViewProps>;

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
  const webRef = useRef<MapWebViewHandle>(null);
  const [ready, setReady] = useState(false);
  const state = useMemo(
    () => toMapState({ origin, destination, routes, selectedRouteId, currentPosition, heatmap, photos }),
    [origin, destination, routes, selectedRouteId, currentPosition, heatmap, photos],
  );

  useEffect(() => {
    if (!ready) return;
    webRef.current?.injectJavaScript(`window.__update(${JSON.stringify(state)}); true;`);
  }, [ready, state]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message.type === 'ready') setReady(true);
      if (message.type === 'routeSelect' && typeof message.id === 'string') {
        onRouteSelect(message.id);
      }
      if (message.type === 'photoSelect' && typeof message.id === 'string') {
        onPhotoSelect?.(message.id);
      }
    } catch {
      // ignore malformed messages
    }
  };

  return (
    <View style={styles.container}>
      <MapWebView
        ref={webRef}
        originWhitelist={['*']}
        // A real https base URL gives tile servers a valid Referer, as the OSM tile policy requires
        source={{ html: HTML, baseUrl: 'https://saferoute.app/' }}
        userAgent="SafeRouteApp/1.0 (student project)"
        onMessage={handleMessage}
        javaScriptEnabled
        domStorageEnabled
        style={styles.map}
        // Let the map own pan/zoom gestures inside a ScrollView
        nestedScrollEnabled
        scrollEnabled={false}
        setSupportMultipleWindows={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 250, overflow: 'hidden', borderRadius: 18 },
  map: { flex: 1, backgroundColor: '#E9EFEC' },
});
