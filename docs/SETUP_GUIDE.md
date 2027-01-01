# Setup guide (free tiers only, no credit card)

Time needed: about 45 minutes. Run `cd backend && npm run check-env` at any point: it tells you what is
still missing or wrong.

## 1. Firebase (sign-in)
1. https://console.firebase.google.com -> **Add project** (turn Google Analytics off).
2. **Build -> Authentication -> Get started -> Email/Password -> Enable.**
3. **Project settings (gear) -> General -> Your apps -> Web (`</>`)** -> register an app. Copy the config values into `mobile/.env`:
   `apiKey` -> `EXPO_PUBLIC_FIREBASE_API_KEY`, `authDomain` -> `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`, `projectId` -> `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `appId` -> `EXPO_PUBLIC_FIREBASE_APP_ID`.
4. **Project settings -> Service accounts -> Generate new private key.** From the downloaded JSON copy into `backend/.env`:
   `project_id` -> `FIREBASE_PROJECT_ID`, `client_email` -> `FIREBASE_CLIENT_EMAIL`, `private_key` -> `FIREBASE_PRIVATE_KEY`.
   Keep the key in **double quotes on one line** with the `\n` sequences exactly as in the file.
   Never commit this file or paste it anywhere public.
You do **not** need Firebase Storage or Cloud Messaging: photos go to MongoDB and push uses Expo.

## 2. MongoDB Atlas (database)
1. https://www.mongodb.com/cloud/atlas -> create a free **M0** cluster (pick a region near you, e.g. Mumbai).
2. **Database Access** -> add a database user with a password (use letters and digits to avoid URL-encoding problems).
3. **Network Access** -> add your IP address (or `0.0.0.0/0` while developing; tighten it before real use).
4. **Connect -> Drivers** -> copy the connection string, put the database name before the `?`, e.g.
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/saferoute?retryWrites=true&w=majority`
   -> `MONGODB_URI` in `backend/.env`.
The free tier has 512 MB. Photos are about 150 KB each after resizing, so the app caps them (`MAX_PHOTOS`, default 3000).

## 3. Backend and AI service
```bash
cd ai-service && python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000        # leave running

cd ../backend && npm install && cp .env.example .env     # then fill it in
# set GEOCODER_USER_AGENT to e.g. "SafeRoute/1.0 (you@example.com)" - the address search service requires it
npm run check-env       # everything should be green (the sample-data warning is expected)
npm run dev
```

## 4. Police stations and hospitals (once per city)
```bash
cd ai-service
python -m training.fetch_facilities --city chennai          # downloads from OpenStreetMap
# or import an official list: python -m training.fetch_facilities --from-file stations.kml --type police
```
Restart the AI service. `GET http://localhost:8000/model-info` should now show the facility count.

## 5. Mobile app
```bash
cd mobile && npm install
npx expo install --fix            # aligns native package versions with your Expo SDK
cp .env.example .env              # EXPO_PUBLIC_API_URL: on a real phone use your PC's LAN IP, e.g. http://192.168.1.20:5000
npx expo start
```
Your phone and PC must be on the same Wi-Fi. Some packages need Node 24.12 or newer.

## 6. Reviewer account
Sign in once in the app with the account you want, then: `cd backend && npm run make-admin -- you@example.com`.
Profile now shows **Review incident reports** (reports and photos).

## 7. Push notifications (optional)
SOS always opens an SMS to your contacts. Push to contacts who also use the app works only in a **development build**:
- Android: not available in Expo Go. Run `npx eas init` once (creates the project id), then `npx expo run:android`.
- iPhone: needs a paid Apple Developer account.
- The contact must have saved the **same phone number** in their own profile.

## 8. Install on a phone and go public
See `docs/DEPLOYMENT.md` (Render for the servers, EAS for the Android app, acceptance test, privacy checklist).
For your written report see `docs/PROJECT_REPORT_GUIDE.md`.

## Troubleshooting
| Symptom | Fix |
|---|---|
| `check-env`: MongoDB fails | Add your IP in Atlas Network Access; check the password |
| `check-env`: Firebase fails to parse | Re-copy the private key, one line, in quotes |
| App cannot reach the server | Use the LAN IP (not `localhost`) on a phone; allow port 5000 in the firewall |
| Routes show no safety score | The AI service is not running or `AI_SERVICE_URL` is wrong |
| Walking routes error | The public foot server may be busy; retry, or self-host OSRM |
| `expo start` says it needs a development build | The project includes `expo-dev-client`. For a quick first test use Expo Go: `npx expo start --go` (push alerts will be skipped there; everything else works) |
| Android **emulator** cannot reach the server | `localhost` is the emulator itself: use `http://10.0.2.2:5000` as `EXPO_PUBLIC_API_URL` |
| Map is blank | Check internet access; OpenStreetMap tiles need a connection |
