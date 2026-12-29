import 'dotenv/config';
import dns from 'node:dns';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

dns.setDefaultResultOrder?.('ipv4first');
import { fileURLToPath } from 'node:url';
import Redis from 'ioredis';
import { SoundboxStore } from './store.js';
import { PostgresSoundboxStore } from './pgStore.js';
import { SoundboxWsHub } from './wsHub.js';
import { createApp } from './app.js';
import { signJwt, verifyJwt } from './auth.js';
import { OtpService } from './otpService.js';
import { logger } from './logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const isProduction = process.env.NODE_ENV === 'production';
const databaseUrl = process.env.DATABASE_URL || '';
const redisUrl = process.env.REDIS_URL || '';
const jwtSecret =
  process.env.JWT_SECRET || 'dev-fallback-secret-change-in-production';
const allowUnauthenticatedDemo =
  !isProduction && process.env.ALLOW_UNAUTHENTICATED_DEMO !== 'false';

if (isProduction && (!databaseUrl || jwtSecret === 'dev-fallback-secret-change-in-production')) {
  logger.fatal('DATABASE_URL and a strong JWT_SECRET are required in production.');
  process.exit(1);
}

const store = databaseUrl
  ? new PostgresSoundboxStore(databaseUrl)
  : new SoundboxStore(
      process.env.DB_PATH || path.join(__dirname, '..', 'data', 'soundbox-db.json')
    );

await store.migrate();

const otpRedis = redisUrl ? new Redis(redisUrl, { maxRetriesPerRequest: 3 }) : null;
const otpService = new OtpService({
  redis: otpRedis,
  msg91AuthKey: process.env.MSG91_AUTH_KEY || '',
  isProduction,
});

const wsHub = new SoundboxWsHub({ redisUrl });
await wsHub.initPubSub();

const app = createApp({
  store,
  wsHub,
  otpService,
  config: {
    isProduction,
    jwtSecret,
    allowUnauthenticatedDemo,
    requireOtpOnboarding: process.env.REQUIRE_OTP_ONBOARDING === 'true',
    enableTrialSubscriptions: process.env.ENABLE_SUBSCRIPTION_TRIAL !== 'false',
    enableDemoSimulator: !isProduction || process.env.ENABLE_DEMO_SIMULATOR === 'true',
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
    razorpayPlanMonthly: process.env.RAZORPAY_PLAN_MONTHLY || '',
    razorpayPlanQuarterly: process.env.RAZORPAY_PLAN_QUARTERLY || '',
    razorpayPlanAnnual: process.env.RAZORPAY_PLAN_ANNUAL || '',
    razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
    phonepeSaltKey: process.env.PHONEPE_SALT_KEY || '',
    phonepeSaltIndex: process.env.PHONEPE_SALT_INDEX || '1',
    genericWebhookSecret: process.env.GENERIC_WEBHOOK_SECRET || '',
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID || '',
    firebaseClientEmail: process.env.FIREBASE_CLIENT_EMAIL || '',
    firebasePrivateKey: process.env.FIREBASE_PRIVATE_KEY || '',
    expoExperienceId: process.env.EXPO_EXPERIENCE_ID || '@akash7890/soundbox-pay',
  },
});

const server = http.createServer(app);

const wsTouchCache = new Map();
wsHub.attach(server, {
  onDeviceTouch: (deviceId) => {
    if (!deviceId || typeof store.touchDevice !== 'function') return;
    const now = Date.now();
    if (now - (wsTouchCache.get(deviceId) || 0) < 60_000) return;
    wsTouchCache.set(deviceId, now);
    if (wsTouchCache.size > 5000) wsTouchCache.clear();
    void store.touchDevice(deviceId).catch(() => {});
  },
  authValidator: async ({ token, merchantId }) => {
    if (token) {
      const decoded = verifyJwt(token, jwtSecret);
      if (!decoded) {
        return { allowed: false, reason: 'Invalid or expired JWT' };
      }
      const liveDevice =
        decoded.deviceId && typeof store.getDeviceById === 'function'
          ? await store.getDeviceById(decoded.deviceId)
          : null;
      if (liveDevice?.revoked) {
        return { allowed: false, reason: 'Device has been revoked' };
      }
      if (!liveDevice && decoded.deviceId && (await store.isDeviceRevoked(decoded.deviceId))) {
        return { allowed: false, reason: 'Device has been revoked' };
      }
      const effectiveMerchantId =
        liveDevice?.role === 'cashier' ? liveDevice.merchantId : decoded.merchantId;
      if (effectiveMerchantId !== merchantId) {
        if (
          liveDevice?.role === 'cashier' &&
          decoded.merchantId === merchantId &&
          liveDevice.merchantId
        ) {
          const [merchant, subscription] = await Promise.all([
            store.getOrCreateMerchant(liveDevice.merchantId),
            typeof store.getMerchantSubscription === 'function'
              ? store.getMerchantSubscription(liveDevice.merchantId)
              : null,
          ]);
          const freshToken = signJwt(
            {
              merchantId: liveDevice.merchantId,
              deviceId: liveDevice.deviceId,
              role: 'cashier',
            },
            jwtSecret
          );
          return {
            allowed: true,
            merchantId: liveDevice.merchantId,
            deviceId: decoded.deviceId || liveDevice.deviceId,
            role: 'cashier',
            reassignedAssignment: {
              ok: true,
              merchant,
              device: liveDevice,
              token: freshToken,
              subscription,
            },
          };
        }
        return { allowed: false, reason: 'Merchant mismatch' };
      }
      return {
        allowed: true,
        merchantId: effectiveMerchantId,
        deviceId: decoded.deviceId,
        role: liveDevice?.role === 'cashier' ? 'cashier' : decoded.role,
      };
    }

    if (allowUnauthenticatedDemo) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Missing authentication token' };
  },
});

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  logger.info(
    {
      port: PORT,
      mode: isProduction ? 'production' : 'development',
      storage: databaseUrl ? 'neon-postgres' : 'local-json',
      redisPubSub: Boolean(redisUrl),
    },
    'Soundbox backend started'
  );
  console.log(`\n[Soundbox Backend] Listening on http://localhost:${PORT}`);
  for (const ip of getLanAddresses()) {
    console.log(`  LAN URL (Expo Go / Phone): http://${ip}:${PORT}`);
    console.log(`  WebSocket URL: ws://${ip}:${PORT}/ws`);
    if (!isProduction || process.env.ENABLE_DEMO_SIMULATOR === 'true') {
      console.log(`  Checkout URL pattern: http://${ip}:${PORT}/pay/<merchantId>`);
    }
  }
  console.log('');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down Soundbox backend');
  await wsHub.close();
  if (otpRedis) await otpRedis.quit().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  await store.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
