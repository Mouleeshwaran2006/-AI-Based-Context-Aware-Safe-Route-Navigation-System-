# Mobile Application (Frontend)

React Native mobile client for the AI-Based Context-Aware Safe Route Navigation System.

## Technology Stack

- **Framework**: React Native
- **Language**: TypeScript
- **State Management / Navigation**: React Navigation
- **Maps & Geolocation**: Google Maps Platform / MapLibre

## Getting Started

### Prerequisites

- Node.js (v18 or higher)
- npm or yarn
- Android Studio (for Android emulator) or Xcode (for iOS simulator, macOS only)

### Installation

```bash
cd mobile
npm install
```

### Environment Configuration

Copy `.env.example` to `.env` and configure the Firebase client settings,
backend URL, and map keys. Do not commit `.env`.

```bash
cp .env.example .env
```

The web map reads `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`; restrict this client key
to the Maps JavaScript API and your development/production website referrers.
Android native maps read `GOOGLE_MAPS_ANDROID_API_KEY` at Expo config time;
restrict that key to the Android Maps SDK and the app package/signing
certificate. The backend's `GOOGLE_MAPS_API_KEY` is server-side and must only
be configured in `backend/.env`, restricted to the Geocoding API and Routes
API. Enable billing and the Maps JavaScript API, Maps SDK for Android,
Geocoding API, and Routes API in the Google Cloud project.

Routes and geocoding are requested through authenticated backend endpoints.
The route UI currently requests driving alternatives and labels the safety
assessment as unavailable until the AI service is integrated.

Default settings:
```env
EXPO_PUBLIC_API_URL=http://localhost:5000/api
```

### Running the App

Start the Metro bundler:

```bash
npm start
```

Run on Android emulator/device:

```bash
npm run android
```

Run on iOS simulator:

```bash
npm run ios
```
