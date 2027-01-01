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

## 8. Fifth pass: news-based data collection (2025-2026)
- **Toolkit** (`ai-service/training/news_*.py`, guide: `docs/NEWS_DATA_GUIDE.md`): `news_collect` reads publisher feeds (The Hindu, Times of India, DT Next verified; YouTube/TV channel feeds and an optional Google News month-by-month backfill supported) -> candidates with suggested category/area (English + Tamil) -> **a person reviews every article** -> `news_build` validates, geocodes at the precision actually known, protects sensitive reports (area-level only), merges duplicates, and writes the dataset plus a dataset card -> `news_agreement` measures reviewer agreement (Cohen's kappa).
- **Safety rules built in**: robots.txt honoured, headlines/links only (no article text), no names, possible duplicates are flagged not deleted, a lookup outage stops the build instead of writing an empty dataset, existing datasets are never overwritten without `--force`.
- **The AI model now understands approximate locations** (vague reports spread wider and count less per point; routes show "location is approximate"); provenance flows to the app, which labels the data "Media reports" with an honest caveat.
- 25 new tests (AI service now 66, backend 60 with a database).

## 9. Sixth pass: focus on Chennai, Kancheepuram and Chengalpattu districts
- **Region config + district-aware tools**: `regions.json`; `build_gazetteer` (every locality of the three districts from OpenStreetMap, with Tamil names, coordinates, district); statewide feeds filtered to the districts; builder refuses places outside them and sets precision by kind of place; records carry a `district`.
- **Coverage report** (`news_coverage`): per district, which places have data and which do not. No data is shown as "limited data", never as safe.
- **More website types**: news sitemaps; district-specific Google News backfill queries (off by default).
- **Social media is deliberately not scraped** (terms, privacy law, bad data). The permitted route is a **community report form** + `community_import` (consent required, free text never copied, still human-reviewed).
- Tests: AI service now 83 (new: 18 for the district layer and importer).

## 10. Seventh pass: why so few candidates, and backfill
- Your first run: 1,069 places built from OpenStreetMap (so the live download works), 5 candidates, 0 covered places (expected before any incident is built).
- A live feed only shows the latest stories, so reaching 2025-2026 needs backfill. New: a per-feed **funnel table** after every run, `--wayback` (Internet Archive copies of publisher feeds, in bounded date chunks), `--backfill` (Google News month searches, off by default).
- Correction: my earlier advice to "run weekly to cover 2026" was wrong this late in December 2026.
- Tests: AI service now 90.

## 7. Fourth pass (after you set up Firebase and Atlas)
Built on top of your `main` (including your severity fix and the WebView pin).
- **Phone-build readiness**: location/camera/photo permission texts (iOS needs them), exact Android permissions (microphone explicitly removed), iOS bundle id, proper app name/scheme (`saferoute`), `eas.json` build profiles, `expo-dev-client`, screen stays awake while navigating.
- Push setup skips itself cleanly in Android Expo Go (otherwise the library prints a large error).
- TypeScript is now fully clean (0 errors); CI also type-checks the mobile app.
- New docs: `docs/DEPLOYMENT.md` (Render + EAS + acceptance test + privacy checklist) and `docs/PROJECT_REPORT_GUIDE.md` (architecture diagram, techniques, tests, evaluation, limitations/ethics).

## 6. Third pass: walking, photos on the map, push, data tooling
- **Walking mode** (Drive/Walk toggle). The public OSRM demo only routes cars and silently returns car routes for walking, so walking uses OSM's FOSSGIS foot server (`OSRM_FOOT_BASE_URL`). The AI model weights hazards for pedestrians (lighting, isolated stretches and pedestrian hazards count more, vehicle crash blackspots less, night raises risk more). Live monitoring keeps the mode when it looks for alternatives.
- **Community photos on the map** (what you asked for in item 4). Users take or choose a photo (Safety screen, or inside the turn-feedback popup). The server re-encodes it, applies rotation and **strips all metadata (GPS, device, text)**, and stores it in MongoDB (free tier, no card; Firebase Storage now needs a paid plan). Photos start *pending*; after a reviewer approves, they appear as camera pins on the route map and in a "Photos along this route" strip; tapping opens the photo with a "Report this photo" button (3 independent reports hide it again). Limits: 20 uploads/day per user, global cap.
- **Push notifications**: the phone registers an Expo push token after sign-in; SOS pushes to contacts who saved the same phone number in their app profile; dead tokens are cleaned up; SMS fallback always remains.
- **Setup helpers**: `npm run check-env` (tests MongoDB, Firebase key, AI service, car+foot routing, address search and says how to fix each) and `docs/SETUP_GUIDE.md`.
- **Facilities**: `fetch_facilities --city chennai` presets and import of official CSV/KML station lists.
- **Data**: `docs/DATA_SOURCES.md` (what public data exists and what it cannot do) and `training/import_open_data.py` to validate the ML pipeline on a real open dataset.

## Verified here
- **AI service: 41 pytest tests pass** (incl. a full clean -> cluster -> train -> save -> load-in-API run on *synthetic* data).
- **Backend: 59 tests pass against a real MongoDB 8** (owner isolation, review workflow, SOS + push with a mock Expo server, photo upload/processing/moderation with real image files, geo queries, authenticated sockets, deviation -> alternatives -> arrival). 37 of them run with no database.
- `check-env` was run against six good/broken configurations.
- The map page (Leaflet) was run in a simulated browser: routes, stretch colours, heatmap, camera pins (tap opens a photo, not redrawn on GPS ticks).
- Mobile: `tsc --noEmit` is clean (0 errors); it caught a real bug during an earlier pass. Expo config was resolved offline and the generated iOS/Android permissions inspected.

## NOT verified (say so in your report)
- The app has never run on a phone/emulator or against real Firebase, OSRM, FOSSGIS, Nominatim or Overpass servers (my sandbox cannot reach them), nor has push been delivered to a real device.
- The CI workflow and `render.yaml` have not been executed.
- ML accuracy is unknown until real data exists (see `docs/DATA_SOURCES.md`).

## Still to do (needs you)
1. Create the Firebase project and Atlas cluster and fill the `.env` files (`docs/SETUP_GUIDE.md`), then `npx expo install --fix` and a first run on a phone.
2. Run `fetch_facilities --city chennai` once (needs internet).
3. Decide how to get street-level data (`docs/DATA_SOURCES.md`): audits with the app, an RTI request, and/or validating on open data from another city.
4. Push on a real phone needs a development build (not Expo Go) and, on iPhone, a paid Apple account.
5. Self-host OSRM if you outgrow the public servers.
