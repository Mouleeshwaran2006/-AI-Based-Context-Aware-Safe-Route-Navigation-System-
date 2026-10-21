# Backend

Node.js API and real-time service for the safe route navigation system.

## Requirements

- Node.js 18 or newer
- npm

## Setup

```sh
npm install
```

Create a local `.env` file using `.env.example` as a template, then start the development server:

```sh
npm run dev
```

The API listens on `http://localhost:5000` by default. Check `GET /health` for service status. Socket.IO clients receive a `connection:ready` event when connected.

## Google Maps routes

Set `GOOGLE_MAPS_API_KEY` in the backend `.env` to a server-restricted key
with the Geocoding API and Routes API enabled. Do not expose this key in the
mobile app. Authenticated clients can use:

- `GET /api/routes/geocode?address=...` to resolve an address.
- `POST /api/routes` with `{ "source": { "latitude": 0, "longitude": 0 }, "destination": { "latitude": 0, "longitude": 0 } }` to request Google driving alternatives.

Route results currently have no safety assessment; the API returns
`safetyScore: null` and `riskLevel: "UNKNOWN"` until a validated model is
integrated.

When Google Geocoding rejects a request, the API response includes Google's
status and provider error detail to help diagnose API enablement, billing, or
server IP restriction issues. Never include the API key in logs or support
requests.

Run `npm test` for the mocked Maps provider tests and `npm run check` for a
backend syntax check.

Use `npm start` to run without the development watcher.
