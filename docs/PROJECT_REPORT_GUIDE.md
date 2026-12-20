# Project report guide

Facts, diagrams and honest wording you can reuse. Everything here matches the code in this repository.

## 1. Architecture
```mermaid
flowchart LR
  subgraph Phone["Mobile app (Expo / React Native)"]
    UI[Screens] --- GPS[GPS tracking]
    UI --- MAP["Leaflet map (OpenStreetMap tiles)"]
  end
  Phone -- "REST + Socket.IO (Firebase ID token)" --> API["Backend (Node, Express)"]
  API --> DB[("MongoDB Atlas<br/>users, journeys, reports, photos, SOS")]
  API -- "alternatives, steps" --> OSRM["OSRM car / foot servers<br/>(OpenStreetMap data)"]
  API -- "address search" --> NOM[Nominatim]
  API -- "routes + community data" --> AI["AI service (Python, FastAPI)"]
  AI --> DATA[("Incident dataset, hotspots,<br/>police/hospital points")]
  API -- push --> EXPO[Expo push service]
  Phone -. "SMS from the user's SIM" .-> Contacts((Emergency contacts))
```

## 2. What each part does (and the technique used)
| Module | Technique |
|---|---|
| Route alternatives | OSRM on OpenStreetMap data (car and pedestrian profiles) |
| Safety score | Routes cut into ~100 m segments; each scored from nearby incidents (Gaussian distance kernel x severity x category weight x time-of-day relevance x recency x source trust), K-Means hotspots, police/hospital proximity, night amplifier; walking re-weights hazards |
| Route score | mean + peak + exposure (a single dangerous stretch cannot be averaged away); unknown areas get a neutral prior and a "limited data" flag |
| Recommendation | lowest risk after a transparent detour penalty (each +10% time must buy >= 2 risk points; detours above 1.6x rejected) |
| Hotspots | K-Means (silhouette-chosen k) with a Gaussian Mixture comparison |
| Risk model (optional) | XGBoost vs Random Forest vs a "count nearby incidents" baseline; labels = future high-harm cells (features use only the past); evaluated on later months and on unseen map areas; threshold chosen for recall |
| Live monitoring | Socket.IO; deviation needs several consecutive off-route fixes beyond max(60 m, 1.5 x GPS accuracy); re-assessment every 30 s or immediately when a report appears near the route; alternatives are only *offered* |
| Community data | incident reports go PENDING -> UNDER REVIEW -> VERIFIED/REJECTED; only verified reports and low ratings reach the model; duplicate/spam guards |
| Photos | resized, metadata stripped, reviewed before public; abuse reports hide a photo |
| SOS | server record (idempotent) + SMS to contacts from the user's phone + push to contacts who use the app |

## 3. Testing you can cite
- Automated: 59 backend tests (real MongoDB), 43 AI-service tests, strict TypeScript check of the mobile app, and CI on every push.
- Behaviours proven by tests: owner-only data, no guest access, pending content hidden, metadata really removed from photos, GPS-drift tolerance, safer-route offer after a new report, push token clean-up, travel-mode handling.
- **Not** covered by automated tests: the real phone UI, real Firebase/OSRM/Nominatim servers, push delivery to a real device. State this, and describe your manual acceptance test (`docs/DEPLOYMENT.md`, section 3).

## 4. Evaluation: what you can honestly report now
- System behaviour on sample data: run a set of origin-destination pairs and report how often the recommended route differs from the fastest, the average extra time, and the average safety gain. Label it "illustrative: sample data".
- Pipeline validation on open data from another city (see `docs/DATA_SOURCES.md`): quote `model_card.json` exactly, including whether the baseline wins.
- Pilot with volunteers: usability (task completion, SUS questionnaire), not accuracy of crime prediction.

## 5. Limitations and ethics (include all of these)
- **Data**: no public street-level crime data for Tamil Nadu. If you use the news-based dataset (`NEWS_DATA_GUIDE.md`), say it is *media-reported* incidents: unreported crime is missing, coverage is uneven, locations are approximate, and reviewer agreement (kappa) was measured; scores are not validated. Reported crime also reflects *reporting rates*, so areas with less reporting can look safer than they are.
- **False reassurance**: a high score is not a guarantee. The app says so and always shows the 112 shortcut.
- **Privacy**: location during journeys, photos, and contacts' phone numbers are personal data. Minimise, explain, secure, and allow deletion.
- **Misuse**: a live location link can be abused (stalking); SOS links are one-time shares of the last position, not continuous tracking. Reports can defame an area or person: hence review, no free-text names, flagging.
- **Photos**: risk of faces and number plates: warning shown before upload, mandatory review, easy removal.
- **Fairness**: do not label neighbourhoods as "dangerous" on thin data; the UI says "estimated risk" and shows data coverage.
- Tracking works only while the app is open; walking routes depend on OpenStreetMap footpath completeness.

## 6. Future work
Real street-level data via police partnership or audits; background tracking; Tamil language; trusted-contact live sharing with consent; self-hosted routing; web admin console; evaluation with end users.
