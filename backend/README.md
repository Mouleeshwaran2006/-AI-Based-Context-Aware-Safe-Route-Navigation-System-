# Backend

Node.js / Express API with Socket.IO for the safe route navigation system.

## Requirements
- Node.js 18+ (20+ recommended)
- A free MongoDB Atlas cluster (or local MongoDB) and a free Firebase project (Authentication)
- The Python AI service running (see `../ai-service`)

## Setup
```sh
npm install
cp .env.example .env     # fill MONGODB_URI, Firebase Admin keys, GEOCODER_USER_AGENT
npm run dev
```
The API listens on `http://localhost:5000`. `GET /health` shows whether the database is connected.

## Free maps (no API key, no billing)
Routing uses **OSRM** and address search uses **Nominatim** (OpenStreetMap data).
The public servers are for light, fair use; Nominatim requires an identifying
`GEOCODER_USER_AGENT` (put your own name/email in `.env`). For heavy traffic, self-host
them and change `OSRM_BASE_URL` / `NOMINATIM_BASE_URL`. The public OSRM demo only has a car profile.

If a map provider fails, the API returns an error. It never invents routes.

## Main endpoints
| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/routes/geocode?address=` | optional | address -> coordinates |
| `POST /api/routes` | optional | alternatives + AI safety scores |
| `POST/PATCH/GET /api/journeys` | required | owner-only journeys |
| `POST/GET /api/reports` | POST required | road feedback (author never exposed) |
| `POST /api/incidents` | required | report an incident (starts `pending`) |
| `GET /api/incidents/review/queue`, `PATCH /api/incidents/:id/review` | admin/responder | verify or reject |
| `POST/PATCH/GET /api/sos` | required | emergency alerts |
| `/api/emergency-contacts` | required | contacts |
| `PUT /api/auth/device-token` | required | Expo (or FCM) push token for SOS alerts |
| `GET /api/safety/heatmap` | optional | risk grid for the map heatmap |
| `POST /api/photos` | required | upload a photo (base64): resized, metadata stripped, starts `pending` |
| `POST /api/photos/along-route` | optional | approved photos near a route |
| `GET /api/photos/:id/thumb`, `/image` | public if approved | binary images (owner/reviewer only while pending) |
| `POST /api/photos/:id/flag`, `DELETE /api/photos/:id` | required | report abuse / delete own photo |
| `/api/photos/review/queue`, `PATCH /api/photos/:id/review` | admin/responder | moderate photos |

`POST /api/routes` accepts `travelMode: "DRIVE" | "WALK"`. Walking uses OSM's foot routing server
(`OSRM_FOOT_BASE_URL`); the public demo server only has cars.

When the AI service is down, routes come back with `safetyScore: null` and
`riskLevel: "UNKNOWN"`. Stateful endpoints return **503** when MongoDB is down.

## Live journey monitoring (Socket.IO)
Connect with `auth: { token: <Firebase ID token> }`, emit `journey:join {journeyId}`, then
`location:update {journeyId, latitude, longitude, accuracy}`. The server emits
`journey:progress`, `route:risk_update`, `route:deviation`, `route:alternatives`, `journey:arrived`.

## Making someone an admin (to review incident reports)
```sh
npm run make-admin -- you@example.com
```

## Check your configuration
```sh
npm run check-env
```

## Tests
```sh
npm test                                   # unit + HTTP tests (no database needed)
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/saferoute_test npm test   # adds real-DB integration tests (wipes that DB!)
```
