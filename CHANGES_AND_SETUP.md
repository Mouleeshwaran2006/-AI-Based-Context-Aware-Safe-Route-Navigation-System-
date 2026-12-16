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

## 5. Added in the second pass
- **Safety heatmap** (plan section 6): `GET /api/safety/heatmap` -> AI `/risk-grid`; a toggle on the map screen draws green->red cells under the routes. Only cells that have data are drawn.
- **Reviewer workflow in the app**: `Profile -> Review incident reports` (admin/responder only): start review, verify, reject. Make an admin with `cd backend && npm run make-admin -- you@example.com`.
- **Police stations and hospitals** (plan section 3.1): `python -m training.fetch_facilities --bbox south,west,north,east` downloads them from OpenStreetMap (free). Nearby help slightly lowers risk, the route shows "N police stations within 300 m", and two new ML features use the distances. They never count as "data coverage".
- Fabricated UI text removed (e.g. the "Good lighting and visibility reported" default on feedback with no comment).
- `render.yaml` (free-tier deployment of both services), `.github/workflows/ci.yml` (runs all tests on every push), stale Google-Maps READMEs rewritten, lean `requirements.txt` (ML packages split into `requirements-ml.txt`).

## Verified here
- **AI service: 30 pytest tests pass** (incl. a full clean -> cluster -> train -> save -> load-in-API run on *synthetic* data).
- **Backend: 45 tests pass against a real MongoDB 8** (owner isolation, review workflow, SOS idempotency, geo queries, authenticated sockets, deviation -> alternatives -> arrival, new report -> safer-route offer). Without a database the suite runs 32 and skips the 13 DB tests.
- The full chain (real AI service + real backend + mocked OpenStreetMap servers) was run end to end.
- The map page (Leaflet) was run in a simulated browser: routes, stretch colours, heatmap under routes (not redrawn on GPS ticks), pins, attribution, tap-to-select.
- Mobile: `tsc --noEmit` clean except 2 pre-existing template CSS-module errors.

## NOT verified (be honest in your report)
- The app has never been run on a real phone/emulator or against real Firebase, OSRM, Nominatim or Overpass servers (my sandbox cannot reach them).
- The CI workflow and `render.yaml` have not been executed.
- ML accuracy: nothing is known until you train on a real dataset.

## Still to do
1. **A real dataset** (biggest item): `ai-service/data/processed/incidents.csv`, then the cleaning/clustering/training commands in `ai-service/README.md`. Cite its source.
2. Create the Firebase project and MongoDB Atlas cluster; fill the three `.env` files; first run on a phone; `npx expo install --fix`.
3. Run `fetch_facilities` for your city and add the resulting file.
4. Photo evidence is still stored as local phone paths only (needs Firebase Storage/Cloudinary).
5. Push notifications to contacts who also use the app (expo-notifications + `PUT /api/auth/device-token`) are not wired on the phone; contacts get an SMS.
6. Walking mode (the public OSRM demo is car-only; self-host OSRM with a foot profile).
