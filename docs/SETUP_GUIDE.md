# Setup guide (free tiers only, no credit card)

Time needed: about 45 minutes. Run `cd backend && npm run check-env` at any point: it tells you what is
still missing or wrong.

## 1. Firebase (sign-in)
1. Create a Firebase project at https://console.firebase.google.com and turn Google Analytics off.
2. Enable Authentication -> Email/Password.
3. Register a Web app under Project settings -> General -> Your apps. Copy the Web config into `mobile/.env`:
   `apiKey`, `authDomain`, `projectId`, and `appId`.
4. Under Project settings -> Service accounts, generate a private key. Copy `project_id`,
   `client_email`, and `private_key` into `backend/.env`. Keep `private_key` on one line with `\n`
   sequences and keep the file private.

## 2. MongoDB Atlas
1. Create a free M0 cluster near your region.
2. Create a database user using letters and digits in its password.
3. Add your IP in Network Access (or `0.0.0.0/0` temporarily while developing).
4. Copy the Drivers connection string, add the database name before `?`, and set `MONGODB_URI`.

## 3. Start the services
```bash
cd ai-service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000

cd ../backend
npm install
copy .env.example .env
npm run check-env
npm run dev
```

Set `GEOCODER_USER_AGENT` to an identifying value such as `SafeRoute/1.0 (you@example.com)`.

## 4. Add police stations and hospitals
```bash
cd ai-service
python -m training.fetch_facilities --city chennai
# or:
python -m training.fetch_facilities --from-file stations.kml --type police
```
Restart the AI service. `GET http://localhost:8000/model-info` should show the facility count.

## 5. Start the mobile app
```bash
cd mobile
npm install
npx expo install --fix
copy .env.example .env
npx expo start
```
On a real phone, set `EXPO_PUBLIC_API_URL` to your PC LAN IP with port `5000`.

## 6. Create a reviewer account
Sign in once in the app, then:
```bash
cd backend
npm run make-admin -- you@example.com
```

## Troubleshooting
- MongoDB fails: add your IP to Atlas Network Access and verify the password.
- Firebase private key fails: re-copy it one line at a time with `\n`.
- A phone cannot connect: use the PC LAN IP, not `localhost`, and allow port `5000`.
- No safety score: ensure the AI service is running and `AI_SERVICE_URL` is correct.
