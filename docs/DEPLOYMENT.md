# Deployment: from your laptop to a phone anyone can install (free tiers)

You need: a GitHub account (have it), a free Render account, a free Expo account. No credit card.

## 1. Put the backend and AI service online (Render)
1. https://render.com -> **New -> Blueprint** -> choose this repo. It reads `render.yaml` and creates `saferoute-ai` and `saferoute-api`.
2. When asked for the secret values, enter the same ones you used in `backend/.env`
   (`MONGODB_URI`, `FIREBASE_*`, `GEOCODER_USER_AGENT`, `GEOCODER_CONTACT_EMAIL`).
   Set `AI_SERVICE_URL` to the public address Render gives `saferoute-ai` (e.g. `https://saferoute-ai.onrender.com`).
   `AI_SERVICE_API_KEY` is generated for you and shared automatically.
3. Atlas **Network Access**: Render's free tier has no fixed IP, so allow `0.0.0.0/0` and rely on a strong database password.
4. Check `https://<your-api>.onrender.com/health` shows `"database":"connected"`.
5. From your laptop, run the checker against production: put the production values in a temporary shell and run `npm run check-env`.

Free-tier behaviour to expect: services **sleep after ~15 minutes idle** and the first request then takes 30-60 seconds.
For a demo, open `/health` of both services a minute beforehand (or ping it every 10 minutes with a free monitor such as UptimeRobot).

## 2. Build the Android app (Expo EAS)
```bash
npm install -g eas-cli
cd mobile
eas login                 # free Expo account
eas init                  # creates the project id inside app.json: commit that change
```
EAS cloud builds do not read your local `.env`, so add the public values to EAS (they are not secrets):
```bash
eas env:create --name EXPO_PUBLIC_API_URL --value https://<your-api>.onrender.com --environment preview --visibility plaintext
# repeat for EXPO_PUBLIC_FIREBASE_API_KEY, _AUTH_DOMAIN, _PROJECT_ID, _APP_ID  (run `eas env:create --help` if flags differ in your version)
eas build -p android --profile preview      # installable APK; EAS gives you a download link / QR code
```
- **Push notifications and the camera/location prompts need a real build**, not Expo Go. Use `--profile development`
  once, install it, then `npx expo start --dev-client`.
- The free EAS plan has a monthly build quota: see https://expo.dev/pricing.
- iPhone builds need a paid Apple Developer account. A no-cost alternative for iPhone users is the web version:
  `npx expo export -p web`, host the `dist` folder (Netlify/GitHub Pages), and add its address to `FRONTEND_ORIGIN`.
  On web, SOS-by-SMS, push and GPS behave differently.

## 3. After deploying: ten-minute acceptance test
1. Register two accounts on two phones. Sign in on both.
2. Plan a route (Drive, then Walk). Check scores, the heatmap toggle and the "sample data" notice.
3. Start navigation, press **Demo drive**, then **Drift off route**: a safer-route offer should appear.
4. Save an emergency contact (use your own second number), press **SOS**: confirm the SMS opens with a map link.
5. On phone B save phone A's number in the profile, register push (dev build), then press SOS on A: B gets a notification.
6. Upload a photo; make yourself admin (`npm run make-admin -- you@example.com`); approve it; plan a route past it: it appears on the map.

## 4. Before you share the app with real people
- Rotate any key or password that was ever pasted into chat, email or a screenshot.
- `ALLOW_INSECURE_DEV_AUTH` must not be set. `NODE_ENV=production` on the API.
- Add a privacy notice (what you collect: location during a journey, photos, reports, contacts' phone numbers) and a
  line that **the app is not an emergency service: call 112**. Tell users scores are estimates from limited data.
- Decide how long you keep journeys and SOS records and be ready to delete a user's data on request.
- Keep photo review active: unreviewed photos are never public, but someone must do the reviewing.

## Known limits (state them in your report)
- Tracking works while the app is open and the screen is on (the app keeps the screen awake). It does not track in the background.
- Public OSRM, FOSSGIS and Nominatim servers are for light use. Self-host before serving many users.
- Free Atlas is 512 MB: the photo cap protects it.
