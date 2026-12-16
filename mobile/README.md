# Mobile application

Expo / React Native client for the AI-Based Context-Aware Safe Route Navigation System.

## Stack
- Expo (React Native, TypeScript), Expo Router
- **Maps: Leaflet + OpenStreetMap tiles** (free, no API key) shown in a WebView on phones and an iframe on web
- Firebase Authentication (free Spark plan) for sign-in
- Socket.IO for live journey monitoring

## Setup
Requires a recent Node.js (some Expo/Firebase packages need Node 24.12+).

```bash
cd mobile
npm install
npx expo install react-native-webview expo-sms   # pins the versions that match your Expo SDK
cp .env.example .env                              # backend URL + Firebase web config
npx expo start
```
On a real phone set `EXPO_PUBLIC_API_URL` to your computer's LAN address (e.g. `http://192.168.1.20:5000`);
`localhost` only works in an emulator/browser.

## Features
- Plan a trip, see alternatives coloured by safety, tap a route to select it
- Live navigation with real GPS, automatic turn advance, arrival detection
- Alerts offering a safer route when you leave the route, risk ahead rises, or a new report appears nearby
- **SOS**: texts your emergency contacts a map link from your own SIM (you press send); works from cached contacts offline
- Report unsafe places (reviewed before they can affect scores)
- *Demo drive* button on the journey screen replays the route for presentations without moving

## Map tile policy
OpenStreetMap's public tile server is for light use and requires the visible attribution (included).
For heavy use set `EXPO_PUBLIC_TILE_URL` to a provider that allows your usage.
