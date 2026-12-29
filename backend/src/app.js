import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import {
  verifyRazorpaySignature,
  parseRazorpayWebhook,
  parseRazorpaySubscriptionWebhook,
  verifyPhonePeChecksum,
  parsePhonePeWebhook,
  parseGenericWebhook,
} from './webhooks.js';
import {
  RAZORPAY_PLAN_CATALOG,
  RazorpayBillingClient,
  normalizePlanKey,
  verifyRazorpayOrderSignature,
  verifyRazorpaySubscriptionSignature,
} from './razorpayService.js';
import { renderCheckoutHtml } from './checkoutPage.js';
import { hashPin, signJwt, verifyJwt, verifyPin } from './auth.js';
import {
  normalizeMobileNumber,
  normalizePairingCodeInput,
  normalizeVpa,
  validateAdminRegistration,
} from './qrHelpers.js';
import { OtpService } from './otpService.js';
import { dispatchPushAlerts } from './pushService.js';
import { logger } from './logger.js';

export function createApp({ store, wsHub, otpService = null, config = {} }) {
  const isProduction = config.isProduction ?? process.env.NODE_ENV === 'production';
  const allowUnauthenticatedDemo =
    config.allowUnauthenticatedDemo ??
    (!isProduction && process.env.ALLOW_UNAUTHENTICATED_DEMO !== 'false');
  const enableDemoSimulator =
    config.enableDemoSimulator ??
    (!isProduction || process.env.ENABLE_DEMO_SIMULATOR === 'true');
  const requireOtpOnboarding =
    config.requireOtpOnboarding ?? process.env.REQUIRE_OTP_ONBOARDING === 'true';
  const jwtSecret =
    config.jwtSecret ||
    process.env.JWT_SECRET ||
    'dev-fallback-secret-change-in-production';

  const otp =
    otpService ||
    new OtpService({
      msg91AuthKey: config.msg91AuthKey || '',
      isProduction,
    });

  const razorpay =
    config.razorpayBilling ||
    new RazorpayBillingClient({
      keyId: config.razorpayKeyId ?? process.env.RAZORPAY_KEY_ID ?? '',
      keySecret: config.razorpayKeySecret ?? process.env.RAZORPAY_KEY_SECRET ?? '',
      planIds: {
        monthly: config.razorpayPlanMonthly ?? process.env.RAZORPAY_PLAN_MONTHLY,
        quarterly: config.razorpayPlanQuarterly ?? process.env.RAZORPAY_PLAN_QUARTERLY,
        annual: config.razorpayPlanAnnual ?? process.env.RAZORPAY_PLAN_ANNUAL,
      },
    });

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: enableDemoSimulator ? false : undefined,
    })
  );
  app.use(cors());

  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts, try again later.' },
  });

  app.use('/api/', apiLimiter);

  const deviceTouchCache = new Map();
  function touchDeviceThrottled(deviceId) {
    if (!deviceId || typeof store.touchDevice !== 'function') return;
    const now = Date.now();
    const prev = deviceTouchCache.get(deviceId) || 0;
    if (now - prev < 60_000) return;
    deviceTouchCache.set(deviceId, now);
    if (deviceTouchCache.size > 5000) {
      deviceTouchCache.clear();
    }
    void store.touchDevice(deviceId).catch(() => {});
  }

  async function resolveAuth(req) {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return null;
    const decoded = verifyJwt(token, jwtSecret);
    if (!decoded) return null;
    if (decoded.deviceId) {
      const liveDevice =
        typeof store.getDeviceById === 'function'
          ? await store.getDeviceById(decoded.deviceId)
          : null;
      if (liveDevice) {
        if (liveDevice.revoked) return null;
        touchDeviceThrottled(decoded.deviceId);
        if (liveDevice.role === 'cashier') {
          return {
            ...decoded,
            merchantId: liveDevice.merchantId,
            role: 'cashier',
            hideTotals: Boolean(liveDevice.hideTotals),
          };
        }
        return decoded;
      }
      if (await store.isDeviceRevoked(decoded.deviceId)) {
        return null;
      }
      touchDeviceThrottled(decoded.deviceId);
    }
    return decoded;
  }

  function isCashierTotalsHidden(req) {
    return Boolean(req.auth && req.auth.role === 'cashier' && req.auth.hideTotals);
  }

  function requireMerchantAccess(req, res, targetMerchantId, { ownerOnly = false } = {}) {
    if (req.auth) {
      if (req.auth.merchantId !== targetMerchantId) {
        res.status(403).json({ error: 'Forbidden for this merchant' });
        return false;
      }
      if (ownerOnly && req.auth.role !== 'owner') {
        res.status(403).json({ error: 'Owner permission required' });
        return false;
      }
      return true;
    }

    if (allowUnauthenticatedDemo) {
      return true;
    }

    res.status(401).json({ error: 'Authentication required' });
    return false;
  }

  app.use('/api', async (req, _res, next) => {
    try {
      req.auth = await resolveAuth(req);
      next();
    } catch (err) {
      next(err);
    }
  });

  async function ensureOrgSubscription(merchantId, { autopayAppId } = {}) {
    const id = String(merchantId || '').trim();
    if (!id) return null;

    const trialsEnabled = config.enableTrialSubscriptions !== false;
    let subscription = await store.getMerchantSubscription(id);
    if (!subscription && trialsEnabled && !id.startsWith('local_') && id !== 'demo-merchant') {
      const authRec = await store.getMerchantAuthRecord(id);
      if (authRec) {
        const cleanUpiApp = ['paytm', 'phonepe', 'gpay', 'upi'].includes(autopayAppId)
          ? autopayAppId
          : 'paytm';
        const nowMs = Date.now();
        const trialStartIso = new Date(nowMs).toISOString();
        const trialEndIso = new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString();
        subscription = await store.upsertMerchantSubscription(id, {
          planId: 'trial',
          status: 'trial',
          billingMode: 'autopay',
          preferredMethod: 'any',
          autopayAppId: cleanUpiApp,
          trialStartedAt: trialStartIso,
          trialEndsAt: trialEndIso,
          currentPeriodStart: trialStartIso,
          currentPeriodEnd: trialEndIso,
          autoRenew: true,
        });
      }
    }

    if (subscription) {
      if (trialsEnabled) {
        const nowMs = Date.now();
        const endIso =
          subscription.status === 'trial'
            ? subscription.trialEndsAt || subscription.currentPeriodEnd
            : subscription.currentPeriodEnd;
        const endMs = endIso ? new Date(endIso).getTime() : NaN;
        const shouldExpire =
          (subscription.status === 'trial' ||
            subscription.status === 'active' ||
            subscription.status === 'cancelled') &&
          Number.isFinite(endMs) &&
          nowMs >= endMs;
        if (shouldExpire) {
          subscription = await store.upsertMerchantSubscription(id, {
            status: 'expired',
            currentPeriodEnd: new Date(endMs).toISOString(),
            ...(subscription.status === 'cancelled' ? { autoRenew: false } : {}),
          });
        }
      }
      if (!subscription.merchantId) {
        subscription = { ...subscription, merchantId: id };
      }
    }

    return subscription;
  }

  app.get('/health', async (_req, res) => {
    try {
      await store.ping();
      res.json({
        ok: true,
        service: 'soundbox-backend',
        database: 'connected',
        mode: isProduction ? 'production' : 'development',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        ok: false,
        database: 'unreachable',
        error: err.message,
      });
    }
  });

  app.get('/ready', async (_req, res) => {
    try {
      await store.ping();
      res.json({ ready: true });
    } catch {
      res.status(503).json({ ready: false });
    }
  });

  app.get('/pay/:merchantId', async (req, res) => {
    if (!enableDemoSimulator) {
      return res.status(404).send('Demo checkout disabled in production');
    }
    const merchant = await store.getOrCreateMerchant(req.params.merchantId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderCheckoutHtml(merchant));
  });

  app.post('/api/auth/check-mobile', authLimiter, async (req, res) => {
    try {
      const normalized = normalizeMobileNumber(req.body?.phone);
      if (!normalized) {
        return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
      }
      const existing = await store.findMerchantByPhone(normalized);
      if (existing) {
        return res.status(409).json({
          available: false,
          error: 'This mobile number is already registered. Please Login as Admin.',
        });
      }
      res.json({ available: true, phone: normalized });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/auth/register', authLimiter, async (req, res) => {
    try {
      const {
        name,
        phone,
        password,
        language = 'en-IN',
        vpa,
        rawQrUri,
        merchantCode = '',
        autopayAppId,
        deviceName = 'Mobile Device',
        deviceId,
        installationId,
      } = req.body || {};

      const { cleanName, cleanPhone, cleanPassword, cleanVpa } = validateAdminRegistration({
        name,
        phone,
        password,
        vpa,
      });

      const passwordHash = hashPin(cleanPassword);
      const merchant = await store.registerAdminAccount({
        name: cleanName,
        phone: cleanPhone,
        passwordHash,
        language,
        vpa: cleanVpa,
        rawQrUri,
        merchantCode,
      });

      const subscription = await ensureOrgSubscription(merchant.merchantId, {
        autopayAppId,
      });

      const device = await store.registerDevice({
        deviceId: deviceId || undefined,
        installationId,
        merchantId: merchant.merchantId,
        deviceName,
        role: 'owner',
      });

      const token = signJwt(
        {
          merchantId: merchant.merchantId,
          deviceId: device.deviceId,
          role: 'owner',
        },
        jwtSecret
      );

      const ownedQrs = await buildOwnedQrsBundle({
        ownerPhone: cleanPhone,
        primaryMerchant: merchant,
        primaryDevice: device,
        primaryToken: token,
        installationId,
        deviceName,
      });

      res.status(201).json({ merchant, device, token, subscription, ownedQrs });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    try {
      const {
        phone,
        password,
        deviceName = 'Mobile Device',
        deviceId,
        installationId,
      } = req.body || {};

      const normalizedPhone = normalizeMobileNumber(phone);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
      }
      if (!password || String(password).length < 6) {
        return res.status(400).json({ error: 'Enter your password (min 6 characters)' });
      }

      const merchant = await store.findMerchantByPhone(normalizedPhone);
      if (!merchant) {
        return res.status(401).json({ error: 'Invalid mobile number or password' });
      }

      const authRec = await store.getMerchantAuthRecord(merchant.merchantId);
      if (!authRec?.owner_password_hash || !verifyPin(String(password), authRec.owner_password_hash)) {
        return res.status(401).json({ error: 'Invalid mobile number or password' });
      }

      const device = await store.registerDevice({
        deviceId: deviceId || undefined,
        installationId,
        merchantId: merchant.merchantId,
        deviceName,
        role: 'owner',
      });

      const subscription = await ensureOrgSubscription(merchant.merchantId);

      const token = signJwt(
        {
          merchantId: merchant.merchantId,
          deviceId: device.deviceId,
          role: 'owner',
        },
        jwtSecret
      );

      const ownedQrs = await buildOwnedQrsBundle({
        ownerPhone: normalizedPhone,
        primaryMerchant: merchant,
        primaryDevice: device,
        primaryToken: token,
        installationId,
        deviceName,
      });

      res.json({ merchant, device, token, subscription, ownedQrs });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/auth/forgot-password/request', authLimiter, async (req, res) => {
    try {
      const normalizedPhone = normalizeMobileNumber(req.body?.phone);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
      }
      const merchant = await store.findMerchantByPhone(normalizedPhone);
      if (!merchant) {
        return res.status(404).json({ error: 'No Admin account found for this mobile number' });
      }

      if (otp?.msg91AuthKey) {
        const result = await otp.requestOtp({
          phone: normalizedPhone,
          merchantId: merchant.merchantId,
        });
        return res.json({
          mode: 'otp',
          phone: normalizedPhone,
          expiresInSeconds: result.expiresInSeconds,
          ...(result.devOtpPreview ? { devOtpPreview: result.devOtpPreview } : {}),
        });
      }

      res.json({
        mode: 'vpa',
        phone: normalizedPhone,
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/auth/forgot-password/reset', authLimiter, async (req, res) => {
    try {
      const {
        phone,
        newPassword,
        otp: code,
        vpa,
        deviceName = 'Mobile Device',
        deviceId,
        installationId,
      } = req.body || {};

      const normalizedPhone = normalizeMobileNumber(phone);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
      }
      const cleanPassword = String(newPassword || '').trim();
      if (cleanPassword.length < 6 || cleanPassword.length > 100) {
        return res.status(400).json({ error: 'New password must be at least 6 characters' });
      }

      const merchant = await store.findMerchantByPhone(normalizedPhone);
      if (!merchant) {
        return res.status(401).json({ error: 'Invalid verification details for this mobile number' });
      }

      if (otp?.msg91AuthKey || (code && !vpa)) {
        const verified = await otp.verifyOtp({
          phone: normalizedPhone,
          otp: code,
          merchantId: merchant.merchantId,
        });
        if (!verified.valid) {
          return res.status(401).json({ error: verified.reason || 'Invalid or expired OTP' });
        }
      } else {
        const cleanVpa = normalizeVpa(vpa);
        if (!cleanVpa || !merchant.vpa || cleanVpa !== normalizeVpa(merchant.vpa)) {
          return res.status(401).json({ error: 'Registered Shop UPI ID did not match.' });
        }
      }

      const passwordHash = hashPin(cleanPassword);
      const updatedMerchant = await store.updateMerchant(merchant.merchantId, {
        ownerPasswordHash: passwordHash,
      });

      const device = await store.registerDevice({
        deviceId: deviceId || undefined,
        installationId,
        merchantId: updatedMerchant.merchantId,
        deviceName,
        role: 'owner',
      });

      const token = signJwt(
        {
          merchantId: updatedMerchant.merchantId,
          deviceId: device.deviceId,
          role: 'owner',
        },
        jwtSecret
      );

      const subscription = await ensureOrgSubscription(updatedMerchant.merchantId);
      res.json({ merchant: updatedMerchant, device, token, subscription });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/auth/otp/request', authLimiter, async (req, res) => {
    try {
      const { phone, merchantId } = req.body || {};
      const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
      if (!cleanMerchantId) {
        return res.status(400).json({ error: 'merchantId is required' });
      }
      if (req.auth && (req.auth.merchantId !== cleanMerchantId || req.auth.role !== 'owner')) {
        return res.status(403).json({ error: 'Forbidden for this merchant' });
      }
      const authRec = await store.getMerchantAuthRecord(cleanMerchantId);
      const normalized = normalizeMobileNumber(phone);
      if (authRec?.owner_phone && normalized && authRec.owner_phone !== normalized) {
        return res.status(403).json({
          error: 'This merchant ID is bound to a different owner mobile number',
        });
      }
      const result = await otp.requestOtp({ phone, merchantId: cleanMerchantId });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/auth/otp/verify', authLimiter, async (req, res) => {
    try {
      const {
        phone,
        otp: code,
        merchantId,
        ownerPin,
        deviceName = 'Mobile Device',
        deviceId,
        installationId,
      } = req.body || {};

      const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
      if (!cleanMerchantId) {
        return res.status(400).json({ error: 'merchantId is required' });
      }
      if (req.auth && (req.auth.merchantId !== cleanMerchantId || req.auth.role !== 'owner')) {
        return res.status(403).json({ error: 'Forbidden for this merchant' });
      }
      const verified = await otp.verifyOtp({
        phone,
        otp: code,
        merchantId: cleanMerchantId,
      });
      if (!verified.valid) {
        return res.status(401).json({ error: verified.reason });
      }

      const authRec = await store.getMerchantAuthRecord(cleanMerchantId);
      if (authRec?.owner_phone && authRec.owner_phone !== verified.phone) {
        return res.status(403).json({
          error: 'This merchant ID is bound to a different owner mobile number',
        });
      }

      const updates = { ownerPhone: verified.phone };
      if (ownerPin && String(ownerPin).length >= 4) {
        updates.ownerPinHash = hashPin(ownerPin);
      }

      const merchant = await store.updateMerchant(cleanMerchantId, updates);
      const device = await store.registerDevice({
        deviceId: deviceId || undefined,
        installationId,
        merchantId: cleanMerchantId,
        deviceName,
        role: 'owner',
      });

      const token = signJwt(
        {
          merchantId: cleanMerchantId,
          deviceId: device.deviceId,
          role: 'owner',
        },
        jwtSecret
      );

      res.json({ merchant, device, token });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/auth/session', authLimiter, async (req, res) => {
    try {
      const {
        merchantId,
        ownerPin,
        deviceName = 'Mobile Device',
        deviceId,
        installationId,
      } = req.body || {};

      const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
      if (!cleanMerchantId) {
        return res.status(400).json({ error: 'merchantId is required' });
      }
      if (!requireMerchantAccess(req, res, cleanMerchantId)) return;
      const authRec = await store.getMerchantAuthRecord(cleanMerchantId);

      if (requireOtpOnboarding && !authRec?.owner_phone) {
        return res.status(403).json({
          error: 'OTP onboarding required before claiming this merchant account',
        });
      }

      await store.getOrCreateMerchant(cleanMerchantId);

      if (authRec?.owner_pin_hash) {
        if (!verifyPin(ownerPin, authRec.owner_pin_hash)) {
          return res.status(401).json({ error: 'Invalid owner PIN' });
        }
      } else if (ownerPin && String(ownerPin).length >= 4) {
        await store.updateMerchant(cleanMerchantId, {
          ownerPinHash: hashPin(ownerPin),
        });
      }

      const merchant = await store.getOrCreateMerchant(cleanMerchantId);
      const device = await store.registerDevice({
        deviceId: deviceId || undefined,
        installationId,
        merchantId: cleanMerchantId,
        deviceName,
        role: 'owner',
      });

      const token = signJwt(
        {
          merchantId: cleanMerchantId,
          deviceId: device.deviceId,
          role: 'owner',
        },
        jwtSecret
      );

      res.json({ merchant, device, token });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  async function buildOwnedQrsBundle({
    ownerPhone,
    primaryMerchant = null,
    primaryDevice = null,
    primaryToken = null,
    installationId,
    deviceName = 'Mobile Device',
  }) {
    const cleanPhone = normalizeMobileNumber(ownerPhone);
    if (!cleanPhone || typeof store.listMerchantsByOwnerPhone !== 'function') {
      return [];
    }
    const ownedList = await store.listMerchantsByOwnerPhone(cleanPhone);
    const result = [];
    for (const m of ownedList) {
      if (primaryMerchant && m.merchantId === primaryMerchant.merchantId && primaryDevice && primaryToken) {
        result.push({ merchant: m, device: primaryDevice, token: primaryToken });
        continue;
      }
      const dev = await store.registerDevice({
        installationId,
        merchantId: m.merchantId,
        deviceName,
        role: 'owner',
      });
      const tok = signJwt(
        {
          merchantId: m.merchantId,
          deviceId: dev.deviceId,
          role: 'owner',
        },
        jwtSecret
      );
      result.push({ merchant: m, device: dev, token: tok });
    }
    return result;
  }

  app.get('/api/merchants/owned', async (req, res) => {
    if (!req.auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.auth.role !== 'owner') {
      return res.status(403).json({ error: 'Owner permission required' });
    }
    const callerAuth = await store.getMerchantAuthRecord(req.auth.merchantId);
    const installationId = req.query.installationId
      ? String(req.query.installationId).trim()
      : undefined;
    const deviceName = String(req.query.deviceName || 'Mobile Device').trim();
    if (!callerAuth?.owner_phone) {
      return res.json({ ownedQrs: [] });
    }
    const ownedQrs = await buildOwnedQrsBundle({
      ownerPhone: callerAuth.owner_phone,
      installationId,
      deviceName,
    });
    res.json({ ownedQrs });
  });

  app.post('/api/merchants/owned/link', async (req, res) => {
    if (!req.auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.auth.role !== 'owner') {
      return res.status(403).json({ error: 'Owner permission required' });
    }
    const { vpas, installationId, deviceName = 'Mobile Device' } = req.body || {};
    const callerAuth = await store.getMerchantAuthRecord(req.auth.merchantId);
    if (!callerAuth?.owner_phone) {
      return res.json({ ownedQrs: [] });
    }
    const normalizedOwnerPhone = normalizeMobileNumber(callerAuth.owner_phone);
    if (normalizedOwnerPhone && Array.isArray(vpas)) {
      for (const rawVpa of vpas.slice(0, 20)) {
        const cleanVpa = String(rawVpa || '').trim().toLowerCase();
        if (!cleanVpa || !cleanVpa.includes('@')) continue;
        const found = await store.findMerchantByVpa(cleanVpa);
        if (!found) continue;
        const targetAuth = await store.getMerchantAuthRecord(found.merchantId);
        if (
          !targetAuth?.owner_phone &&
          !targetAuth?.owner_password_hash &&
          !targetAuth?.owner_pin_hash
        ) {
          await store.updateMerchant(found.merchantId, {
            ownerPhone: normalizedOwnerPhone,
          });
        }
      }
    }
    const ownedQrs = await buildOwnedQrsBundle({
      ownerPhone: callerAuth.owner_phone,
      installationId,
      deviceName,
    });
    res.json({ ownedQrs });
  });

  app.get('/api/merchants/:merchantId', async (req, res) => {
    const merchantId = req.params.merchantId;
    if (!requireMerchantAccess(req, res, merchantId)) return;

    const merchant = await store.getOrCreateMerchant(merchantId);
    const connectedDevices = wsHub ? wsHub.getConnectedDevices(merchant.merchantId) : [];
    const registeredDevices = await store.listDevices(merchant.merchantId);
    res.json({ merchant, connectedDevices, registeredDevices });
  });

  app.post('/api/merchants/register', async (req, res) => {
    const {
      merchantId,
      businessName,
      vpa,
      merchantCode,
      language,
      regeneratePairingCode,
      pairingCode,
      ownerPin,
      rawQrUri,
      linkedAccountLast4,
      qrAllowedPackages,
      branchNote,
    } = req.body || {};

    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    if (!cleanMerchantId) {
      return res.status(400).json({ error: 'merchantId is required' });
    }
    if (!requireMerchantAccess(req, res, cleanMerchantId, { ownerOnly: true })) return;

    try {
      const merchant = await store.updateMerchant(cleanMerchantId, {
        businessName,
        vpa,
        merchantCode,
        language,
        regeneratePairingCode,
        pairingCode,
        rawQrUri,
        linkedAccountLast4,
        qrAllowedPackages,
        branchNote,
        ownerPinHash: ownerPin && String(ownerPin).length >= 4 ? hashPin(ownerPin) : undefined,
      });
      res.json({ merchant });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/merchants/resolve-qr', authLimiter, async (req, res) => {
    try {
      const {
        vpa,
        businessName,
        merchantCode = '',
        language = 'hi-IN',
        ownerPin,
        pairingCode,
        rawQrUri,
        linkedAccountLast4,
        qrAllowedPackages,
        branchNote,
        deviceName = 'Mobile Device',
        deviceId,
        installationId,
        updateMetadata = false,
      } = req.body || {};

      const cleanVpa = String(vpa || '').trim().toLowerCase();
      if (!cleanVpa || !cleanVpa.includes('@')) {
        return res.status(400).json({ error: 'Valid UPI ID (VPA) is required' });
      }

      const existing = await store.findMerchantByVpa(cleanVpa);
      const callerAuth =
        req.auth?.role === 'owner'
          ? await store.getMerchantAuthRecord(req.auth.merchantId)
          : null;
      const callerOwnerPhone = callerAuth?.owner_phone
        ? normalizeMobileNumber(callerAuth.owner_phone)
        : null;
      let merchant;
      let created = false;

      if (existing) {
        const authRec = await store.getMerchantAuthRecord(existing.merchantId);
        const alreadyOwnerOnThisMerchant =
          req.auth &&
          req.auth.merchantId === existing.merchantId &&
          req.auth.role === 'owner';
        const isSameOwnerAccount = Boolean(
          callerOwnerPhone &&
          authRec?.owner_phone &&
          normalizeMobileNumber(authRec.owner_phone) === callerOwnerPhone
        );

        if (!alreadyOwnerOnThisMerchant && !isSameOwnerAccount && authRec?.owner_password_hash) {
          if (!authRec?.owner_pin_hash || !ownerPin || !verifyPin(ownerPin, authRec.owner_pin_hash)) {
            return res.status(401).json({
              error: authRec?.owner_pin_hash
                ? ownerPin
                  ? 'Incorrect Owner PIN for this Shop Admin account'
                  : 'This UPI ID belongs to a registered Shop Admin. Enter Owner PIN or log in with Admin mobile & password.'
                : 'This UPI ID belongs to a registered Shop Admin. Please sign in with Admin mobile & password.',
              requiresPin: Boolean(authRec?.owner_pin_hash),
              requiresAdminLogin: !authRec?.owner_pin_hash,
              merchantId: existing.merchantId,
              businessName: existing.businessName,
            });
          }
        }

        if (authRec?.owner_pin_hash && !alreadyOwnerOnThisMerchant && !isSameOwnerAccount) {
          if (!ownerPin || !verifyPin(ownerPin, authRec.owner_pin_hash)) {
            return res.status(401).json({
              error: ownerPin
                ? 'Incorrect Owner PIN for this QR'
                : 'Owner PIN required to link to this QR',
              requiresPin: true,
              merchantId: existing.merchantId,
              businessName: existing.businessName,
            });
          }
        }

        const verifiedPinOwner = Boolean(
          authRec?.owner_pin_hash && ownerPin && verifyPin(ownerPin, authRec.owner_pin_hash)
        );
        const shouldAttachOwnerPhone = Boolean(
          callerOwnerPhone &&
          !authRec?.owner_phone &&
          !authRec?.owner_password_hash &&
          (!authRec?.owner_pin_hash || verifiedPinOwner)
        );
        const canUpdateExistingMetadata =
          alreadyOwnerOnThisMerchant ||
          isSameOwnerAccount ||
          (Boolean(updateMetadata) &&
            !authRec?.owner_password_hash &&
            (!authRec?.owner_pin_hash || verifiedPinOwner));

        if (
          (canUpdateExistingMetadata &&
            (updateMetadata ||
              ownerPin ||
              pairingCode !== undefined ||
              branchNote !== undefined ||
              linkedAccountLast4 !== undefined ||
              qrAllowedPackages !== undefined)) ||
          shouldAttachOwnerPhone
        ) {
          merchant = await store.updateMerchant(existing.merchantId, {
            businessName: businessName || undefined,
            merchantCode: merchantCode || undefined,
            language: language || undefined,
            pairingCode: pairingCode || undefined,
            rawQrUri,
            linkedAccountLast4,
            qrAllowedPackages,
            branchNote,
            ownerPhone: shouldAttachOwnerPhone ? callerOwnerPhone : undefined,
            ownerPinHash:
              ownerPin && String(ownerPin).length >= 4 ? hashPin(ownerPin) : undefined,
          });
        } else {
          merchant = existing;
        }
      } else {
        const result = await store.resolveOrCreateQrMerchant({
          vpa: String(vpa).trim(),
          businessName,
          merchantCode,
          language,
          pairingCode,
          rawQrUri,
          linkedAccountLast4,
          qrAllowedPackages,
          branchNote,
          ownerPhone: callerOwnerPhone,
          ownerPinHash:
            ownerPin && String(ownerPin).length >= 4 ? hashPin(ownerPin) : null,
        });
        merchant = result.merchant;
        created = result.created;
      }

      const device = await store.registerDevice({
        deviceId: deviceId || undefined,
        installationId,
        merchantId: merchant.merchantId,
        deviceName,
        role: 'owner',
      });

      const subscription = await ensureOrgSubscription(merchant.merchantId);

      const token = signJwt(
        {
          merchantId: merchant.merchantId,
          deviceId: device.deviceId,
          role: 'owner',
        },
        jwtSecret
      );

      res.json({ merchant, device, token, created, subscription });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/merchants/pair', authLimiter, async (req, res) => {
    const {
      pairingCode,
      cashierPhone,
      mobileNumber,
      phone,
      deviceName = 'Cashier Phone',
      deviceId,
      installationId,
    } = req.body || {};
    const rawPhone = cashierPhone || mobileNumber || phone;
    const cleanCode = normalizePairingCodeInput(pairingCode);

    let normalizedCashierPhone = null;
    if (rawPhone) {
      normalizedCashierPhone = normalizeMobileNumber(String(rawPhone));
      if (!normalizedCashierPhone) {
        return res.status(400).json({ error: 'Enter your valid 10-digit Indian mobile number' });
      }
    }

    if (cleanCode.length !== 6) {
      return res.status(400).json({ error: 'Enter a valid 6-character shop pairing code' });
    }

    const merchant = await store.findMerchantByPairingCode(cleanCode);
    if (!merchant) {
      return res.status(404).json({ error: 'Invalid pairing code' });
    }

    // Pairing code login MUST always grant strict cashier role (never admin/owner)
    const assignedRole = 'cashier';
    const device = await store.registerDevice({
      deviceId: deviceId || undefined,
      installationId,
      merchantId: merchant.merchantId,
      deviceName,
      role: assignedRole,
      cashierPhone: normalizedCashierPhone,
    });

    const subscription = await ensureOrgSubscription(merchant.merchantId);

    const token = signJwt(
      {
        merchantId: merchant.merchantId,
        deviceId: device.deviceId,
        role: assignedRole,
      },
      jwtSecret
    );

    res.json({ merchant, device, token, subscription });
  });

  app.get('/api/devices', async (req, res) => {
    const merchantId = String(req.query.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId)) return;

    const devices = await store.listDevices(merchantId);
    const connectedDevices = wsHub ? wsHub.getConnectedDevices(merchantId) : [];
    res.json({ devices, connectedDevices });
  });

  app.post('/api/devices/:deviceId/revoke', async (req, res) => {
    const merchantId = String(req.body?.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId, { ownerOnly: true })) return;

    const revoked = await store.revokeDevice(merchantId, req.params.deviceId);
    if (!revoked) {
      return res.status(404).json({ error: 'Device not found' });
    }
    if (wsHub) {
      wsHub.disconnectDevice(req.params.deviceId);
    }
    res.json({ ok: true });
  });

  app.post('/api/devices/:deviceId/assign-qr', async (req, res) => {
    const {
      merchantId,
      targetMerchantId,
      targetAuthToken,
    } = req.body || {};
    const cleanCurrentMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    const cleanTargetMerchantId = String(targetMerchantId || '').trim();
    const targetDeviceId = String(req.params.deviceId || '').trim();

    if (!cleanCurrentMerchantId || !cleanTargetMerchantId || !targetDeviceId) {
      return res.status(400).json({
        error: 'merchantId, targetMerchantId, and deviceId are required',
      });
    }
    if (!requireMerchantAccess(req, res, cleanCurrentMerchantId, { ownerOnly: true })) return;

    if (cleanTargetMerchantId !== cleanCurrentMerchantId) {
      let authorizedSameOwner = false;
      if (!targetAuthToken && req.auth?.role === 'owner') {
        const [currentAuthRec, targetAuthRec] = await Promise.all([
          store.getMerchantAuthRecord(cleanCurrentMerchantId),
          store.getMerchantAuthRecord(cleanTargetMerchantId),
        ]);
        const currentPhone = currentAuthRec?.owner_phone
          ? normalizeMobileNumber(currentAuthRec.owner_phone)
          : null;
        const targetPhone = targetAuthRec?.owner_phone
          ? normalizeMobileNumber(targetAuthRec.owner_phone)
          : null;
        if (currentPhone && targetPhone && currentPhone === targetPhone) {
          authorizedSameOwner = true;
        }
      }

      if (targetAuthToken) {
        const targetDecoded = verifyJwt(String(targetAuthToken).trim(), jwtSecret);
        if (
          !targetDecoded ||
          targetDecoded.role !== 'owner' ||
          targetDecoded.merchantId !== cleanTargetMerchantId ||
          (targetDecoded.deviceId && (await store.isDeviceRevoked(targetDecoded.deviceId)))
        ) {
          return res.status(403).json({
            error: 'Owner authorization required for the target QR',
          });
        }
      } else if (!authorizedSameOwner && (req.auth || !allowUnauthenticatedDemo)) {
        return res.status(403).json({
          error: 'Target QR owner authorization token is required',
        });
      }
    }

    const existingDevice =
      typeof store.getDeviceById === 'function'
        ? await store.getDeviceById(targetDeviceId)
        : null;
    if (
      !existingDevice ||
      existingDevice.revoked ||
      existingDevice.merchantId !== cleanCurrentMerchantId
    ) {
      return res.status(404).json({ error: 'Cashier device not found on this QR' });
    }
    if (existingDevice.role !== 'cashier') {
      return res.status(400).json({ error: 'Only cashier devices can be reassigned' });
    }

    const updatedDevice =
      cleanTargetMerchantId === cleanCurrentMerchantId
        ? existingDevice
        : await store.assignDeviceMerchant({
            deviceId: targetDeviceId,
            currentMerchantId: cleanCurrentMerchantId,
            targetMerchantId: cleanTargetMerchantId,
          });
    if (!updatedDevice) {
      return res.status(404).json({ error: 'Could not reassign cashier device' });
    }

    const [targetMerchant, subscription] = await Promise.all([
      store.getOrCreateMerchant(cleanTargetMerchantId),
      ensureOrgSubscription(cleanTargetMerchantId),
    ]);

    const token = signJwt(
      {
        merchantId: cleanTargetMerchantId,
        deviceId: updatedDevice.deviceId,
        role: 'cashier',
      },
      jwtSecret
    );

    const payload = {
      ok: true,
      merchant: targetMerchant,
      device: updatedDevice,
      token,
      subscription,
    };

    if (wsHub && cleanTargetMerchantId !== cleanCurrentMerchantId) {
      wsHub.notifyDeviceQrAssigned(updatedDevice.deviceId, payload);
    }

    res.json(payload);
  });

  app.post('/api/devices/:deviceId/settings', async (req, res) => {
    const { merchantId, hideTotals } = req.body || {};
    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    const targetDeviceId = String(req.params.deviceId || '').trim();
    if (!cleanMerchantId || !targetDeviceId) {
      return res.status(400).json({ error: 'merchantId and deviceId are required' });
    }
    if (!requireMerchantAccess(req, res, cleanMerchantId, { ownerOnly: true })) return;
    if (typeof hideTotals !== 'boolean') {
      return res.status(400).json({ error: 'hideTotals boolean is required' });
    }

    const existingDevice =
      typeof store.getDeviceById === 'function'
        ? await store.getDeviceById(targetDeviceId)
        : null;
    if (
      !existingDevice ||
      existingDevice.revoked ||
      existingDevice.merchantId !== cleanMerchantId
    ) {
      return res.status(404).json({ error: 'Cashier device not found on this QR' });
    }
    if (existingDevice.role !== 'cashier') {
      return res.status(400).json({ error: 'Only cashier device settings can be updated' });
    }

    const updatedDevice =
      typeof store.updateDeviceSettings === 'function'
        ? await store.updateDeviceSettings(cleanMerchantId, targetDeviceId, { hideTotals })
        : null;
    if (!updatedDevice) {
      return res.status(404).json({ error: 'Could not update cashier device settings' });
    }

    if (wsHub && typeof wsHub.notifyDeviceSettingsUpdated === 'function') {
      wsHub.notifyDeviceSettingsUpdated(updatedDevice.deviceId, {
        device: updatedDevice,
        hideTotals: Boolean(updatedDevice.hideTotals),
      });
    }

    res.json({ ok: true, device: updatedDevice });
  });

  app.get('/api/cashier/assignment', async (req, res) => {
    const deviceId = String(req.auth?.deviceId || req.query.deviceId || '').trim();
    if (!req.auth && !allowUnauthenticatedDemo) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!deviceId) {
      return res.status(400).json({ error: 'deviceId is required' });
    }
    const device =
      typeof store.getDeviceById === 'function'
        ? await store.getDeviceById(deviceId)
        : null;
    if (!device || device.revoked) {
      return res.status(401).json({ error: 'Device access revoked or unavailable' });
    }
    if (req.auth && req.auth.role !== 'cashier') {
      return res.status(403).json({ error: 'Cashier session required' });
    }

    const [merchant, subscription] = await Promise.all([
      store.getOrCreateMerchant(device.merchantId),
      ensureOrgSubscription(device.merchantId),
    ]);

    const token = signJwt(
      {
        merchantId: device.merchantId,
        deviceId: device.deviceId,
        role: 'cashier',
      },
      jwtSecret
    );

    res.json({ merchant, device, token, subscription });
  });

  app.post('/api/devices/test-ring', async (req, res) => {
    const merchantId = String(req.body?.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId, { ownerOnly: true })) return;

    const testTx = {
      id: `test_ring_${Date.now()}`,
      merchantId,
      amount: 1,
      currency: 'INR',
      payerName: 'Test Ring',
      payerVpa: '',
      appName: 'BOL PAISA',
      utr: `RING${Date.now().toString().slice(-8)}`,
      source: 'test-ring',
      status: 'SUCCESS',
      rawText: 'Test ₹1 ring from Admin',
      createdAt: new Date().toISOString(),
    };

    const deliveredDevices = wsHub ? wsHub.broadcastPayment(merchantId, testTx) : 0;
    const tokens = await store.getPushTokens(merchantId);
    if (config.enableExpoPush !== false && tokens.length > 0) {
      void dispatchPushAlerts(tokens, testTx, {
        ...config,
        onInvalidToken: (token) => store.deletePushToken?.(token).catch(() => {}),
      });
    }

    res.json({
      ok: true,
      deliveredDevices,
      pushTokenCount: tokens.length,
    });
  });

  app.post('/api/devices/push-token', async (req, res) => {
    const { merchantId, token, deviceName = 'Phone', deviceId } = req.body || {};
    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    if (!cleanMerchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, cleanMerchantId)) return;
    if (!token) {
      return res.status(400).json({ error: 'token is required' });
    }
    const cleanDeviceId = String(req.auth?.deviceId || deviceId || '').trim() || null;
    await store.registerPushToken(cleanMerchantId, token, deviceName, cleanDeviceId);
    res.json({ ok: true });
  });

  app.get('/api/transactions', async (req, res) => {
    const merchantId = String(req.query.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId)) return;

    const limit = Number(req.query.limit || 50);
    const cursor = req.query.cursor ? String(req.query.cursor) : null;
    const appName = req.query.appName ? String(req.query.appName) : 'ALL';
    const branchNote = req.query.branchNote ? String(req.query.branchNote) : 'ALL';
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;

    const totalsHidden = isCashierTotalsHidden(req);
    let effectiveFrom = from;
    let effectiveLimit = limit;
    let effectiveCursor = cursor;
    if (totalsHidden) {
      const minFromMs = Date.now() - 24 * 60 * 60 * 1000;
      const parsedFrom = from ? new Date(from).getTime() : NaN;
      effectiveFrom = new Date(
        Number.isFinite(parsedFrom) ? Math.max(parsedFrom, minFromMs) : minFromMs
      ).toISOString();
      effectiveLimit = Math.min(50, Math.max(1, limit || 50));
      effectiveCursor = null;
    }

    const [txResult, summary, registeredDevices] = await Promise.all([
      store.getTransactions(merchantId, {
        limit: effectiveLimit,
        cursor: effectiveCursor,
        appName,
        branchNote,
        from: effectiveFrom,
        to,
        search,
      }),
      totalsHidden ? Promise.resolve(null) : store.getDailySummary(merchantId),
      store.listDevices(merchantId),
    ]);
    const connectedDevices = wsHub ? wsHub.getConnectedDevices(merchantId) : [];
    const safeSummary = totalsHidden
      ? {
          todayTotal: 0,
          todayCount: 0,
          allTimeTotal: 0,
          allTimeCount: 0,
          byApp: {},
          latestTransaction: txResult.transactions[0] || null,
          totalsHidden: true,
        }
      : summary;
    res.json({
      transactions: txResult.transactions,
      nextCursor: totalsHidden ? null : txResult.nextCursor,
      summary: safeSummary,
      connectedDevices,
      registeredDevices,
    });
  });

  app.get('/api/transactions/export', async (req, res) => {
    const merchantId = String(req.query.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId)) return;
    if (isCashierTotalsHidden(req)) {
      return res.status(403).json({
        error: 'Payment export is restricted by the shop owner',
      });
    }

    const appName = req.query.appName ? String(req.query.appName) : 'ALL';
    const branchNote = req.query.branchNote ? String(req.query.branchNote) : 'ALL';
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;

    const csv = await store.exportTransactionsCsv(merchantId, {
      appName,
      branchNote,
      from,
      to,
      search,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="soundbox-${merchantId}-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    res.send(csv);
  });

  async function processIncomingTransaction(txInput) {
    if (txInput?.source === 'simulator') {
      const transaction = {
        id: `test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        merchantId: txInput.merchantId,
        amount: Number(txInput.amount) || 0,
        currency: 'INR',
        payerName: txInput.payerName || 'Customer',
        payerVpa: txInput.payerVpa || '',
        appName: txInput.appName || 'UPI',
        source: 'simulator',
        utr: txInput.utr || `TEST${Date.now().toString().slice(-9)}`,
        status: 'SUCCESS',
        createdAt: new Date().toISOString(),
        isTest: true,
      };
      const deliveredDevices = wsHub
        ? wsHub.broadcastPayment(transaction.merchantId, transaction)
        : 0;
      const tokens = await store.getPushTokens(transaction.merchantId);
      if (config.enableExpoPush !== false && tokens.length > 0) {
        void dispatchPushAlerts(tokens, transaction, {
          ...config,
          onInvalidToken: (token) => store.deletePushToken?.(token).catch(() => {}),
        });
      }
      return { transaction, isDuplicate: false, deliveredDevices };
    }
    const { transaction, isDuplicate } = await store.addTransaction(txInput);
    if (isDuplicate) {
      return { transaction, isDuplicate: true, deliveredDevices: 0 };
    }
    const deliveredDevices = wsHub
      ? wsHub.broadcastPayment(transaction.merchantId, transaction)
      : 0;
    const tokens = await store.getPushTokens(transaction.merchantId);
    if (config.enableExpoPush !== false && tokens.length > 0) {
      void dispatchPushAlerts(tokens, transaction, {
        ...config,
        onInvalidToken: (token) => store.deletePushToken?.(token).catch(() => {}),
      });
    }
    return { transaction, isDuplicate: false, deliveredDevices };
  }

  // Owner-authenticated Android Notification Listener sync -> DB + Cashier broadcast
  app.post('/api/transactions/ingest', async (req, res) => {
    const {
      merchantId,
      amount,
      payerName = 'Customer',
      payerVpa = '',
      appName = 'UPI',
      utr,
      rawText = '',
      branchNote,
      createdAt,
    } = req.body || {};

    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    if (!cleanMerchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, cleanMerchantId, { ownerOnly: true })) return;

    try {
      const result = await processIncomingTransaction({
        merchantId: cleanMerchantId,
        amount: Number(amount),
        payerName,
        payerVpa,
        appName,
        source: 'android-listener',
        utr,
        rawText,
        branchNote,
        createdAt,
      });
      res.status(result.isDuplicate ? 200 : 201).json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/payments/simulate', async (req, res) => {
    if (!enableDemoSimulator) {
      return res.status(404).json({ error: 'Simulator disabled in production' });
    }
    try {
      const {
        merchantId,
        amount = 100,
        payerName = 'Customer',
        payerVpa = '',
        appName = 'UPI',
        utr,
      } = req.body || {};

      const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
      if (!cleanMerchantId) {
        return res.status(400).json({ error: 'merchantId is required' });
      }
      if (!requireMerchantAccess(req, res, cleanMerchantId)) return;

      const result = await processIncomingTransaction({
        merchantId: cleanMerchantId,
        amount: Number(amount),
        payerName,
        payerVpa,
        appName,
        source: 'simulator',
        utr,
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/subscriptions/current', async (req, res) => {
    const merchantId = String(req.query.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId)) return;

    try {
      const subscription = await ensureOrgSubscription(merchantId);
      res.json({
        merchantId,
        subscription,
        trialEnabled: config.enableTrialSubscriptions !== false,
        razorpayConfigured: razorpay.isConfigured(),
        keyId: razorpay.isConfigured() ? razorpay.keyId : null,
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post('/api/subscriptions/razorpay/checkout', async (req, res) => {
    const {
      merchantId,
      planId = 'monthly',
      billingMode = 'autopay',
      preferredMethod = 'any',
      preferredUpiApp = 'paytm',
      startWithTrial = false,
      amountOverride,
      creditApplied = 0,
    } = req.body || {};

    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    if (!cleanMerchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, cleanMerchantId, { ownerOnly: true })) return;

    const cleanPlanKey = normalizePlanKey(planId);
    const cleanMode = billingMode === 'manual' ? 'manual' : 'autopay';
    const cleanMethod = ['any', 'upi', 'card', 'netbanking', 'wallet'].includes(preferredMethod)
      ? preferredMethod
      : 'any';
    const cleanUpiApp = ['paytm', 'phonepe', 'gpay', 'upi'].includes(preferredUpiApp)
      ? preferredUpiApp
      : 'paytm';

    try {
      const merchant = await store.getOrCreateMerchant(cleanMerchantId);
      const spec = RAZORPAY_PLAN_CATALOG[cleanPlanKey];

      let checkout;
      if (cleanMode === 'autopay') {
        checkout = await razorpay.createSubscription({
          planKey: cleanPlanKey,
          startWithTrial: Boolean(startWithTrial),
          merchantId: cleanMerchantId,
          preferredMethod: cleanMethod,
          preferredUpiApp: cleanUpiApp,
        });
      } else {
        checkout = await razorpay.createOneTimeOrder({
          planKey: cleanPlanKey,
          amountRupees: amountOverride,
          merchantId: cleanMerchantId,
          preferredMethod: cleanMethod,
          preferredUpiApp: cleanUpiApp,
          creditApplied,
        });
      }

      const subscription = await store.upsertMerchantSubscription(cleanMerchantId, {
        billingMode: cleanMode,
        preferredMethod: cleanMethod,
        autopayAppId: cleanUpiApp,
        gateway: 'razorpay',
        maxAmount: spec.amountRupees,
        ...(checkout.subscriptionId
          ? { gatewaySubscriptionId: checkout.subscriptionId }
          : {}),
        ...(checkout.orderId ? { gatewayOrderId: checkout.orderId } : {}),
      });

      res.json({
        ok: true,
        ...checkout,
        merchantName: merchant.businessName || 'BOL PAISA',
        ownerPhone: merchant.ownerPhone || '',
        subscription,
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
      });
    }
  });

  app.post('/api/subscriptions/razorpay/verify', async (req, res) => {
    const {
      merchantId,
      planId = 'monthly',
      billingMode = 'autopay',
      preferredMethod = 'any',
      preferredUpiApp = 'paytm',
      startWithTrial = false,
      amountRupees,
      creditApplied = 0,
      razorpay_payment_id: paymentId,
      razorpay_subscription_id: subscriptionId,
      razorpay_order_id: orderId,
      razorpay_signature: signature,
    } = req.body || {};

    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    if (!cleanMerchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, cleanMerchantId, { ownerOnly: true })) return;

    if (!paymentId || !signature || (!subscriptionId && !orderId)) {
      return res.status(400).json({ error: 'Missing Razorpay payment verification fields' });
    }

    const existingOrgSub = await store.getMerchantSubscription(cleanMerchantId);
    if (subscriptionId) {
      const subOwner =
        typeof store.findMerchantIdByGatewaySubscriptionId === 'function'
          ? await store.findMerchantIdByGatewaySubscriptionId(subscriptionId)
          : null;
      if (subOwner && subOwner !== cleanMerchantId) {
        return res.status(403).json({ error: 'Subscription belongs to another organization' });
      }
      if (
        existingOrgSub?.gatewaySubscriptionId &&
        existingOrgSub.gatewaySubscriptionId !== subscriptionId
      ) {
        return res.status(403).json({ error: 'Subscription does not match this shop checkout session' });
      }
    }
    if (orderId) {
      const orderOwner =
        typeof store.findMerchantIdByGatewayOrderId === 'function'
          ? await store.findMerchantIdByGatewayOrderId(orderId)
          : null;
      if (orderOwner && orderOwner !== cleanMerchantId) {
        return res.status(403).json({ error: 'Order belongs to another organization' });
      }
      if (existingOrgSub?.gatewayOrderId && existingOrgSub.gatewayOrderId !== orderId) {
        return res.status(403).json({ error: 'Order does not match this shop checkout session' });
      }
    }
    const paymentOwner =
      typeof store.findMerchantIdByExternalPaymentId === 'function'
        ? await store.findMerchantIdByExternalPaymentId(paymentId)
        : null;
    if (paymentOwner && paymentOwner !== cleanMerchantId) {
      return res.status(403).json({ error: 'Payment ID already belongs to another organization' });
    }

    const secret = razorpay.keySecret;
    const valid = subscriptionId
      ? verifyRazorpaySubscriptionSignature({
        paymentId,
        subscriptionId,
        signature,
        keySecret: secret,
      })
      : verifyRazorpayOrderSignature({
        orderId,
        paymentId,
        signature,
        keySecret: secret,
      });

    if (!valid) {
      return res.status(401).json({ error: 'Invalid Razorpay payment signature' });
    }

    const cleanPlanKey = normalizePlanKey(planId);
    const spec = RAZORPAY_PLAN_CATALOG[cleanPlanKey];
    const cleanMode = subscriptionId ? 'autopay' : billingMode === 'manual' ? 'manual' : 'autopay';
    const cleanMethod = ['any', 'upi', 'card', 'netbanking', 'wallet'].includes(preferredMethod)
      ? preferredMethod
      : 'any';
    const cleanUpiApp = ['paytm', 'phonepe', 'gpay', 'upi'].includes(preferredUpiApp)
      ? preferredUpiApp
      : 'paytm';

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const isTrialMandate = cleanMode === 'autopay' && Boolean(startWithTrial);
    const periodEndIso = new Date(
      nowMs + (isTrialMandate ? 7 : spec.durationDays) * 24 * 60 * 60 * 1000
    ).toISOString();

    const paidAmount = isTrialMandate
      ? 0
      : Number.isFinite(Number(amountRupees)) && Number(amountRupees) >= 0
        ? Math.round(Number(amountRupees))
        : spec.amountRupees;

    const methodLabel =
      cleanMethod === 'card'
        ? 'Card'
        : cleanMethod === 'netbanking'
          ? 'NetBanking'
          : cleanMethod === 'wallet'
            ? 'Wallet'
            : cleanUpiApp === 'phonepe'
              ? 'PhonePe'
              : cleanUpiApp === 'gpay'
                ? 'Google Pay'
                : cleanUpiApp === 'paytm'
                  ? 'Paytm'
                  : 'UPI';

    try {
      const subscription = await store.upsertMerchantSubscription(
        cleanMerchantId,
        {
          planId: isTrialMandate ? 'trial' : cleanPlanKey,
          status: isTrialMandate ? 'trial' : 'active',
          billingMode: cleanMode,
          preferredMethod: cleanMethod,
          autopayAppId: cleanUpiApp,
          gateway: 'razorpay',
          ...(subscriptionId ? { gatewaySubscriptionId: subscriptionId } : {}),
          ...(orderId ? { gatewayOrderId: orderId } : {}),
          gatewayPaymentId: paymentId,
          mandateStatus:
            cleanMode === 'manual'
              ? 'manual'
              : isTrialMandate
                ? 'authenticated'
                : 'active',
          maxAmount: spec.amountRupees,
          ...(isTrialMandate
            ? { trialStartedAt: nowIso, trialEndsAt: periodEndIso }
            : {}),
          currentPeriodStart: nowIso,
          currentPeriodEnd: periodEndIso,
          autoRenew: cleanMode === 'autopay',
          cancelledAt: null,
        },
        {
          externalPaymentId: paymentId,
          date: nowIso,
          title: isTrialMandate
            ? `7-Day Trial AutoPay Authorized (${spec.name})`
            : cleanMode === 'autopay'
              ? `${spec.name} AutoPay Activated`
              : `${spec.name} One-Time Payment`,
          planId: isTrialMandate ? 'trial' : cleanPlanKey,
          amount: paidAmount,
          creditApplied: Number(creditApplied) || 0,
          status: isTrialMandate ? 'TRIAL' : 'PAID',
          paymentMethod:
            cleanMode === 'autopay'
              ? `${methodLabel} AutoPay`
              : `${methodLabel} (Manual)`,
        }
      );

      res.json({ ok: true, subscription });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post('/api/subscriptions/preferences', async (req, res) => {
    const {
      merchantId,
      billingMode,
      preferredMethod,
      autopayAppId,
      reminderEnabled,
      action,
    } = req.body || {};

    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    if (!cleanMerchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, cleanMerchantId, { ownerOnly: true })) return;

    try {
      const existing = await store.getMerchantSubscription(cleanMerchantId);
      const updates = {};

      if (billingMode === 'autopay' || billingMode === 'manual') {
        updates.billingMode = billingMode;
        if (billingMode === 'manual' && !action) {
          updates.autoRenew = false;
        }
      }
      if (['any', 'upi', 'card', 'netbanking', 'wallet'].includes(preferredMethod)) {
        updates.preferredMethod = preferredMethod;
      }
      if (['paytm', 'phonepe', 'gpay', 'upi'].includes(autopayAppId)) {
        updates.autopayAppId = autopayAppId;
      }
      if (typeof reminderEnabled === 'boolean') {
        updates.reminderEnabled = reminderEnabled;
      }

      if (action === 'pause' || action === 'cancel') {
        if (existing?.gatewaySubscriptionId && razorpay.isConfigured()) {
          if (action === 'pause') {
            await razorpay.pauseSubscription(existing.gatewaySubscriptionId).catch(() => { });
          } else {
            await razorpay
              .cancelSubscription(existing.gatewaySubscriptionId, true)
              .catch(() => { });
          }
        }
        updates.status = existing?.status === 'expired' ? 'expired' : 'cancelled';
        updates.autoRenew = false;
        updates.mandateStatus = action === 'pause' ? 'paused' : 'cancelled';
        updates.cancelledAt = new Date().toISOString();
      } else if (action === 'resume') {
        if (existing?.gatewaySubscriptionId && razorpay.isConfigured()) {
          await razorpay.resumeSubscription(existing.gatewaySubscriptionId).catch(() => { });
        }
        if (existing?.status !== 'expired') {
          updates.status = existing?.planId === 'trial' ? 'trial' : 'active';
          updates.autoRenew = true;
          updates.billingMode = 'autopay';
          updates.mandateStatus = 'active';
          updates.cancelledAt = null;
        }
      }

      const subscription = await store.upsertMerchantSubscription(cleanMerchantId, updates);
      res.json({ ok: true, subscription });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post('/api/webhooks/razorpay', async (req, res) => {
    if (isProduction && !config.razorpayWebhookSecret) {
      return res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET not configured' });
    }
    const sig = req.get('x-razorpay-signature');
    if (!verifyRazorpaySignature(req.rawBody || '', sig, config.razorpayWebhookSecret)) {
      return res.status(401).json({ error: 'Invalid Razorpay signature' });
    }

    const subParsed = parseRazorpaySubscriptionWebhook(req.body);
    if (subParsed.handled) {
      const targetMerchantId =
        subParsed.merchantId ||
        (subParsed.subscriptionId
          ? await store.findMerchantIdByGatewaySubscriptionId(subParsed.subscriptionId)
          : '');
      if (!targetMerchantId) {
        return res.json({ ignored: true, reason: 'Merchant not found for subscription webhook' });
      }
      const cleanPlanKey = normalizePlanKey(subParsed.planKey);
      const spec = RAZORPAY_PLAN_CATALOG[cleanPlanKey];
      const nowIso = new Date().toISOString();
      let updates = {
        gateway: 'razorpay',
        ...(subParsed.subscriptionId ? { gatewaySubscriptionId: subParsed.subscriptionId } : {}),
        ...(subParsed.orderId ? { gatewayOrderId: subParsed.orderId } : {}),
        ...(subParsed.paymentId ? { gatewayPaymentId: subParsed.paymentId } : {}),
      };
      let invoice = null;

      if (subParsed.event === 'payment.captured') {
        const endIso = new Date(
          Date.now() + spec.durationDays * 24 * 60 * 60 * 1000
        ).toISOString();
        updates = {
          ...updates,
          planId: cleanPlanKey,
          status: 'active',
          billingMode: 'manual',
          mandateStatus: 'manual',
          autoRenew: false,
          currentPeriodStart: nowIso,
          currentPeriodEnd: endIso,
        };
        invoice = {
          externalPaymentId: subParsed.paymentId,
          date: nowIso,
          title: `${spec.name} One-Time Payment`,
          planId: cleanPlanKey,
          amount: subParsed.amountRupees ?? spec.amountRupees,
          creditApplied: subParsed.creditApplied || 0,
          status: 'PAID',
          paymentMethod: subParsed.paymentMethodLabel,
        };
      } else if (subParsed.event === 'subscription.authenticated') {
        const trialFuture =
          subParsed.startAtIso && new Date(subParsed.startAtIso).getTime() > Date.now();
        const defaultEndIso =
          subParsed.currentEndIso ||
          new Date(Date.now() + spec.durationDays * 24 * 60 * 60 * 1000).toISOString();
        updates = {
          ...updates,
          planId: trialFuture ? 'trial' : cleanPlanKey,
          status: trialFuture ? 'trial' : 'active',
          billingMode: 'autopay',
          mandateStatus: 'authenticated',
          autoRenew: true,
          cancelledAt: null,
          ...(trialFuture
            ? {
              trialStartedAt: nowIso,
              trialEndsAt: subParsed.startAtIso,
              currentPeriodStart: nowIso,
              currentPeriodEnd: subParsed.startAtIso,
            }
            : {
              currentPeriodStart: subParsed.currentStartIso || nowIso,
              currentPeriodEnd: defaultEndIso,
            }),
        };
      } else if (
        subParsed.event === 'subscription.activated' ||
        subParsed.event === 'subscription.charged'
      ) {
        const endIso =
          subParsed.currentEndIso ||
          new Date(Date.now() + spec.durationDays * 24 * 60 * 60 * 1000).toISOString();
        updates = {
          ...updates,
          planId: cleanPlanKey,
          status: 'active',
          billingMode: 'autopay',
          mandateStatus: 'active',
          autoRenew: true,
          cancelledAt: null,
          currentPeriodStart: subParsed.currentStartIso || nowIso,
          currentPeriodEnd: endIso,
        };
        if (subParsed.paymentId) {
          invoice = {
            externalPaymentId: subParsed.paymentId,
            date: nowIso,
            title:
              subParsed.event === 'subscription.activated'
                ? `${spec.name} AutoPay Activated`
                : `${spec.name} Auto-Renewal`,
            planId: cleanPlanKey,
            amount: subParsed.amountRupees ?? spec.amountRupees,
            status: 'PAID',
            paymentMethod: subParsed.paymentMethodLabel,
          };
        }
      } else if (
        subParsed.event === 'subscription.paused' ||
        subParsed.event === 'subscription.cancelled'
      ) {
        updates = {
          ...updates,
          status: 'cancelled',
          mandateStatus: subParsed.event === 'subscription.paused' ? 'paused' : 'cancelled',
          autoRenew: false,
          cancelledAt: nowIso,
        };
      } else if (subParsed.event === 'subscription.resumed') {
        updates = {
          ...updates,
          status: 'active',
          mandateStatus: 'active',
          autoRenew: true,
          cancelledAt: null,
        };
      } else if (
        subParsed.event === 'subscription.halted' ||
        subParsed.event === 'subscription.pending'
      ) {
        updates = {
          ...updates,
          mandateStatus: 'halted',
        };
      } else if (subParsed.event === 'subscription.completed') {
        updates = {
          ...updates,
          status: 'expired',
          autoRenew: false,
        };
      }

      const subscription = await store.upsertMerchantSubscription(
        targetMerchantId,
        updates,
        invoice
      );
      return res.json({ ok: true, subscriptionEvent: subParsed.event, subscription });
    }

    const parsed = parseRazorpayWebhook(req.body);
    if (parsed.ignored) {
      return res.json({ ignored: true, reason: parsed.reason });
    }
    const result = await processIncomingTransaction(parsed.transaction);
    res.json(result);
  });

  app.post('/api/webhooks/phonepe', async (req, res) => {
    if (isProduction && !config.phonepeSaltKey) {
      return res.status(503).json({ error: 'PHONEPE_SALT_KEY not configured' });
    }
    const xVerify = req.get('x-verify');
    const base64 = req.body?.response;
    if (
      config.phonepeSaltKey &&
      !verifyPhonePeChecksum(base64, xVerify, config.phonepeSaltKey, config.phonepeSaltIndex || '1')
    ) {
      return res.status(401).json({ error: 'Invalid PhonePe X-VERIFY checksum' });
    }
    try {
      const parsed = parsePhonePeWebhook(req.body);
      if (parsed.ignored) {
        return res.json({ ignored: true, reason: parsed.reason });
      }
      const result = await processIncomingTransaction(parsed.transaction);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: `Malformed PhonePe payload: ${err.message}` });
    }
  });

  app.post('/api/webhooks/generic', async (req, res) => {
    if (isProduction && !config.genericWebhookSecret) {
      return res.status(503).json({ error: 'GENERIC_WEBHOOK_SECRET not configured' });
    }
    const secret = config.genericWebhookSecret;
    if (secret && req.get('x-webhook-secret') !== secret) {
      return res.status(401).json({ error: 'Invalid webhook secret' });
    }
    const parsed = parseGenericWebhook(req.body);
    if (parsed.ignored) {
      return res.json({ ignored: true, reason: parsed.reason });
    }
    const result = await processIncomingTransaction(parsed.transaction);
    res.json(result);
  });

  app.use((err, _req, res, _next) => {
    logger.error({ err: err.message, stack: err.stack }, 'Unhandled API error');
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
