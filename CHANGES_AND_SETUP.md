# What changed, how to run it, what is still to do

## 1. Free maps (no Google, no billing)
| Need | Before | Now |
|---|---|---|
| Routes + turn-by-turn | Google Routes API (paid) | **OSRM** (OpenStreetMap data), `backend/src/services/maps.service.js` |
| Address search | Google Geocoding (paid) | **Nominatim** (cached, 1 req/s throttle, identifying User-Agent) |
| Map display | Google Maps SDK / JS loader | **Leaflet + OpenStreetMap tiles** inside a WebView (phone) / iframe (web) |
Fair-use note: the public OSRM and Nominatim servers are for demos and student projects. For real traffic, self-host them and only change `OSRM_BASE_URL` / `NOMINATIM_BASE_URL`. The public OSRM demo has a **car profile only**.

## 2. AI service (`ai-service/`) now follows the plan
- Routes are split into ~100 m segments; each is scored from nearby incidents (distance x severity x category x time-of-day x recency), K-Means hotspots, safe corridors and a night amplifier.
- Route score = mean + **peak** + **exposure** (a single dangerous stretch is no longer averaged away). Unknown areas get a neutral prior plus a "limited data" warning.
- Recommendation = lowest risk after a transparent detour penalty; absurd detours are rejected.
- `/assess-route`, `/risk-grid` (heatmap data), `/incidents`, `/model-info`. Optional shared secret `AI_SERVICE_API_KEY`.
- Data science pipeline: `app/preprocessing/cleaning.py` -> `training/train_clustering.py` (K-Means vs GMM + map HTML) -> `training/train_risk_model.py` (XGBoost vs Random Forest vs baseline, **time-based and spatial hold-out**, recall-targeted threshold, model card). The API auto-loads a trained model if present.
- The old hand-written 21 records are relabelled **"illustrative seed data (unverified)"**. Do not present them as official statistics.

## 3. Backend fixes
- **No guest access**: every private route needs a valid Firebase token (`ALLOW_INSECURE_DEV_AUTH` exists for local curl tests only and is ignored in production).
- **No fake routes / fake scores**: if OSRM fails you get an error; if the AI service is down routes come back with `safetyScore: null` and an explanation.
- **No silent in-memory fallback**: stateful endpoints return 503 when MongoDB is down.
- zod validation everywhere, per-route rate limits, CORS allow-list, anonymous public socket broadcasts, journeys/contacts/SOS scoped to the owner.
- Incident workflow: `PENDING -> UNDER_REVIEW -> VERIFIED/REJECTED` (admin/responder endpoints). Only **verified** reports and low-rated crowd feedback reach the AI. Duplicate/spam guard.
- **SOS**: saved on the server (idempotent), contacts returned, SMS prepared; push (FCM) to contacts who also use the app.
- **Live monitoring over Socket.IO** (authenticated): progress, arrival, deviation (needs several off-route fixes beyond max(60 m, 1.5 x GPS accuracy), so GPS drift is ignored), periodic reassessment of the stretch ahead, and immediate reassessment when a report lands near the route. It only *offers* safer alternatives.
- 21 empty placeholder files and the fake-data services were deleted.

## 4. Mobile app
- Free Leaflet map; the selected route is coloured stretch by stretch (green -> red).
- Journey screen: **real GPS tracking**, automatic turn advance, arrival detection, live risk of the road ahead, "switch to safer route" offers, SOS button, and a **Demo drive** (plus "Drift off route") for presentations without moving.
- Home screen hands off to the map (the hardcoded fake routes are gone). Safety screen has a real **incident report form** and **SOS**. SOS texts your contacts a map link from your own SIM (free) and works from cached contacts when offline.
- Honest labels everywhere (no fake 85/88 scores, no "MoRTH & Police Records" claim).

## Verified here
- AI service: 24 pytest tests pass (including a full train -> save -> load-in-API test on **synthetic** data).
- Backend: 31 tests pass (OSM clients, API, auth, validation, journey monitor). Full chain also run with the real AI service.
- Map page JavaScript: loaded with the real Leaflet library in jsdom (draws routes/segments/pins, taps select routes).
- Mobile: `tsc --noEmit` clean except 2 pre-existing template CSS-module errors.

## Run it
```bash
# 1. AI service
cd ai-service && pip install -r requirements.txt && python -m uvicorn app.main:app --port 8000
# 2. Backend  (copy .env.example -> .env and fill MONGODB_URI + Firebase Admin keys + GEOCODER_USER_AGENT)
cd backend && npm install && npm start
# 3. Mobile   (copy .env.example -> .env; set EXPO_PUBLIC_API_URL to your PC's LAN IP for a real phone)
cd mobile && npm install && npx expo install react-native-webview expo-sms && npx expo start
```
Note: Firebase packages in the mobile app require **Node >= 24.12**.

## Still to do (not done yet)
1. **Real dataset** (biggest item). Put a cleaned CSV at `ai-service/data/processed/incidents.csv`, then run the clustering and training scripts. Without it the app runs on sample data and says so.
2. Run on a **real phone/emulator** and test: I could only typecheck and test the map page in a simulated browser. Expect small UI fixes. Run `npx expo install --fix` to pin native package versions.
3. Create the Firebase project, MongoDB Atlas cluster, and set an admin: `db.users.updateOne({email:"you@x.com"},{$set:{role:"admin"}})` to review incidents (no admin UI yet).
4. Photo uploads: photos are stored as local phone paths only (needs a free storage service such as Firebase Storage/Cloudinary).
5. Police-station/hospital proximity feature (OpenStreetMap Overpass data) is not implemented.
6. FCM push on the phone (expo-notifications + `PUT /api/auth/device-token`) is not wired in the app yet; contacts get SMS.
7. Walking/auto profiles (public OSRM is car-only), a heatmap overlay using `/risk-grid`, deployment configs (render.yaml / netlify.toml / ecosystem.config.js still describe the old setup), and a rotated admin password if you ever reused one from the old `seedAdmin` files (that was in the *other* repo).
