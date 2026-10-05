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

Copy `.env.example` to `.env` and configure your API URL:

```bash
cp .env.example .env
```

Default settings:
```env
API_BASE_URL=http://localhost:3000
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
