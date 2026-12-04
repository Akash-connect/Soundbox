# Soundbox Pay — Production UPI Soundbox (Expo + Neon PostgreSQL + Node.js)

Replaces a physical merchant Soundbox (like **PhonePe SmartSpeaker / PhonePe Business Voice Alerts**) with an Android/iOS mobile phone using **React Native (Expo)**, **Neon PostgreSQL**, **JWT-authenticated WebSockets**, and a **Native Android Foreground + Notification Listener** service.

---

## Production Architecture

1. **Neon PostgreSQL + Hardened Node.js Backend (`backend/`)**
   - **Database**: Neon PostgreSQL (`DATABASE_URL` in `backend/.env`, never committed). Enforces `UNIQUE(merchant_id, utr)` and `UNIQUE(merchant_id, external_id)` idempotency indexes so duplicate webhooks never double-announce.
   - **Security**: Helmet headers, rate limiting (`express-rate-limit`), scrypt-hashed Owner PINs, HMAC-SHA256 JWT sessions (`owner` & `cashier` roles), 15-minute TTL pairing codes, and remote cashier device revocation (immediately closes active WebSockets).
   - **Webhooks**: Razorpay (`X-Razorpay-Signature`), PhonePe PG (`X-VERIFY`), and Generic (`x-webhook-secret`), strictly enforced when `NODE_ENV=production`.
   - **Health Checks**: `GET /health` and `GET /ready` actively run `SELECT 1` against Neon PostgreSQL.

2. **Android Native Background Survival (`mobile/plugins/withUpiNotificationListener.js`)**
   - **`SoundboxForegroundService.kt`**: Persistent `mediaPlayback` foreground service notification so Android Doze mode does not kill the Soundbox.
   - **`UpiNotificationListenerService.kt` + `UpiTextParser.kt`**: Intercepts PhonePe, PhonePe Business, Google Pay, Paytm, and BHIM credit notifications. If the React Native JS bridge is killed, parses and speaks natively via Android `TextToSpeech` + `AudioManager` focus and queues the transaction in `SharedPreferences` for sync on next launch.
   - **Google Play Compliance**: Prominent in-app disclosure modal in Settings before requesting Notification Access, plus media volume warning and battery optimization whitelist prompt.

---

## Setup & Running

### 1. Backend (Neon PostgreSQL)
`backend/.env` is already configured with your `DATABASE_URL`. Run:
```powershell
cd backend
npm install
npm run migrate
npm start
```
To run in strict production mode, set `NODE_ENV=production`, a strong `JWT_SECRET`, `ALLOW_UNAUTHENTICATED_DEMO=false`, `ENABLE_DEMO_SIMULATOR=false`, and your gateway webhook secrets in `backend/.env`.

### 2. Mobile App (Expo Go or Production Build)
```powershell
cd mobile
npm install
npx expo start
```
For full native Android Notification Listening, Foreground Service, and killed-state TTS:
```powershell
cd mobile
npx expo prebuild --platform android
npx expo run:android
```
Or build release APKs / Play Store AABs using **EAS Build** (`mobile/eas.json`):
```powershell
npx eas build --platform android --profile preview
npx eas build --platform android --profile production
```
