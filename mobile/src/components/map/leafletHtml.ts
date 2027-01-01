/**
 * Free map: Leaflet + OpenStreetMap tiles. No API key, no billing, no native Google SDK.
 *
 * The same HTML runs inside a WebView (iOS/Android) and an <iframe> (web). The app sends the whole
 * map state with `window.__update(state)` (native) or a postMessage (web); the page sends back
 * `{type:'ready'}` and `{type:'routeSelect', id}`.
 *
 * OpenStreetMap's tile policy requires visible attribution (included) and light use. For heavy
 * use, switch to a provider that allows it via EXPO_PUBLIC_TILE_URL.
 */
export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export type MapStatePayload = {
  origin: { latitude: number; longitude: number } | null;
  destination: { latitude: number; longitude: number } | null;
  current: { latitude: number; longitude: number } | null;
  selectedRouteId: string | null;
  photos?: { key: string; items: Array<{ id: string; latitude: number; longitude: number }> } | null;
  heat?: {
    id: string;
    halfLat: number;
    halfLng: number;
    cells: Array<{ latitude: number; longitude: number; color: string }>;
  } | null;
  routes: Array<{
    id: string;
    color: string;
    coordinates: Array<{ latitude: number; longitude: number }>;
    segments: Array<{
      color: string;
      coordinates: Array<{ latitude: number; longitude: number }>;
    }>;
  }>;
};

export function buildMapHtml(tileUrl: string = DEFAULT_TILE_URL): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<style>
  html, body, #map { height: 100%; margin: 0; padding: 0; background: #E9EFEC; }
  .pin { width: 18px; height: 18px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.45); }
  .pin.origin { background: #087F6B; }
  .pin.dest { background: #C83E42; }
  .cam { width: 26px; height: 26px; line-height: 26px; text-align: center; font-size: 14px; background: #fff; border-radius: 50%; border: 2px solid #183D34; box-shadow: 0 1px 4px rgba(0,0,0,.4); }
  .pin.me { background: #0066FF; box-shadow: 0 0 0 6px rgba(0,102,255,.2), 0 1px 4px rgba(0,0,0,.45); }
  #msg { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 999; background: #fff; color: #183D34; font: 12px sans-serif; padding: 6px 10px; border-radius: 8px; display: none; box-shadow: 0 1px 4px rgba(0,0,0,.3); }
</style>
</head>
<body>
<div id="map"></div>
<div id="msg">Map could not load. Check your internet connection.</div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<script>
(function () {
  function send(msg) {
    var text = JSON.stringify(msg);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else if (window.parent && window.parent !== window) window.parent.postMessage(text, '*');
  }
  if (typeof L === 'undefined') {
    document.getElementById('msg').style.display = 'block';
    send({ type: 'error', message: 'leaflet failed to load' });
    return;
  }

  var map = L.map('map', { zoomControl: true, attributionControl: true }).setView([13.0827, 80.2707], 12);
  var tileErrors = 0;
  var layer = L.tileLayer(${JSON.stringify(tileUrl)}, {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  layer.on('tileerror', function () {
    tileErrors += 1;
    if (tileErrors > 6) document.getElementById('msg').style.display = 'block';
  });
  layer.on('tileload', function () { document.getElementById('msg').style.display = 'none'; });

  var heatLayer = L.layerGroup().addTo(map);
  var photoLayer = L.layerGroup().addTo(map);
  var lastPhotoKey = null;
  var overlay = L.layerGroup().addTo(map);
  var lastFitKey = null;
  var lastHeatId = null;

  function pin(latlng, cls) {
    return L.marker(latlng, { icon: L.divIcon({ className: '', html: '<div class="pin ' + cls + '"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false });
  }
  function ll(c) { return [c.latitude, c.longitude]; }

  // The heatmap can hold ~1000 rectangles, so only redraw it when its data actually changes
  function drawHeat(heat) {
    var id = heat ? heat.id : null;
    if (id === lastHeatId) return;
    lastHeatId = id;
    heatLayer.clearLayers();
    if (!heat) return;
    heat.cells.forEach(function (c) {
      L.rectangle(
        [[c.latitude - heat.halfLat, c.longitude - heat.halfLng], [c.latitude + heat.halfLat, c.longitude + heat.halfLng]],
        { stroke: false, fillColor: c.color, fillOpacity: 0.35, interactive: false }
      ).addTo(heatLayer);
    });
    // Keep the heatmap underneath the route lines
    heatLayer.eachLayer(function (layer) { layer.bringToBack(); });
  }

  // Camera pins for approved community photos; redrawn only when the set of photos changes
  function drawPhotos(photos) {
    var key = photos ? photos.key : null;
    if (key === lastPhotoKey) return;
    lastPhotoKey = key;
    photoLayer.clearLayers();
    if (!photos) return;
    photos.items.forEach(function (p) {
      var m = L.marker([p.latitude, p.longitude], {
        icon: L.divIcon({ className: '', html: '<div class="cam">\uD83D\uDCF7</div>', iconSize: [26, 26], iconAnchor: [13, 13] }),
        zIndexOffset: 500
      }).addTo(photoLayer);
      m.on('click', function () { send({ type: 'photoSelect', id: p.id }); });
    });
  }

  function update(state) {
    drawHeat(state.heat || null);
    drawPhotos(state.photos || null);
    overlay.clearLayers();
    var bounds = [];

    state.routes.forEach(function (route) {
      var selected = route.id === state.selectedRouteId;
      var pts = route.coordinates.map(ll);
      if (pts.length < 2) return;
      pts.forEach(function (p) { bounds.push(p); });

      // Wide invisible line so thin routes are easy to tap
      var hit = L.polyline(pts, { color: '#000', weight: 22, opacity: 0, lineCap: 'round' }).addTo(overlay);
      hit.on('click', function () { send({ type: 'routeSelect', id: route.id }); });

      if (selected && route.segments && route.segments.length) {
        // Colour the selected route stretch by stretch: this is the safety "heatmap" (green -> red)
        L.polyline(pts, { color: '#ffffff', weight: 10, opacity: 0.9, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(overlay);
        route.segments.forEach(function (seg) {
          L.polyline(seg.coordinates.map(ll), { color: seg.color, weight: 7, opacity: 1, lineCap: 'butt', lineJoin: 'round', interactive: false }).addTo(overlay);
        });
      } else {
        L.polyline(pts, { color: route.color, weight: selected ? 7 : 4, opacity: selected ? 1 : 0.65, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(overlay);
      }
    });

    if (state.origin) { pin(ll(state.origin), 'origin').addTo(overlay); bounds.push(ll(state.origin)); }
    if (state.destination) { pin(ll(state.destination), 'dest').addTo(overlay); bounds.push(ll(state.destination)); }
    if (state.current) pin(ll(state.current), 'me').addTo(overlay);

    // Only re-fit when the thing being shown changes, so the user can pan/zoom freely afterwards
    var key = [state.selectedRouteId, state.routes.length, state.origin && state.origin.latitude, state.destination && state.destination.latitude].join('|');
    if (key !== lastFitKey && bounds.length) {
      lastFitKey = key;
      if (bounds.length === 1) map.setView(bounds[0], 15);
      else map.fitBounds(bounds, { padding: [36, 36], maxZoom: 17 });
    } else if (state.current && !state.routes.length) {
      map.setView(ll(state.current), Math.max(map.getZoom(), 15));
    }
  }
  window.__update = update;

  function onMessage(event) {
    try {
      var data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (data && data.type === 'update') update(data.state);
    } catch (e) {}
  }
  window.addEventListener('message', onMessage);
  document.addEventListener('message', onMessage);

  setTimeout(function () { map.invalidateSize(); }, 200);
  send({ type: 'ready' });
})();
</script>
</body>
</html>`;
}

export function riskColor(score: number | null | undefined): string {
  if (score === null || score === undefined) return '#8A9690';
  if (score >= 80) return '#16865D';
  if (score >= 60) return '#D59A19';
  if (score >= 40) return '#D86B32';
  return '#C83E42';
}

export function levelColor(level: string): string {
  switch (level) {
    case 'LOWER':
      return '#16865D';
    case 'MODERATE':
      return '#D59A19';
    case 'ELEVATED':
      return '#D86B32';
    case 'HIGH':
      return '#C83E42';
    default:
      return '#8A9690';
  }
}
