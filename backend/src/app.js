import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import {
  verifyRazorpaySignature,
  parseRazorpayWebhook,
  verifyPhonePeChecksum,
  parsePhonePeWebhook,
  parseGenericWebhook,
} from './webhooks.js';
import { renderCheckoutHtml } from './checkoutPage.js';
import { hashPin, signJwt, verifyJwt, verifyPin } from './auth.js';
import {
  normalizeMobileNumber,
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

  async function resolveAuth(req) {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return null;
    const decoded = verifyJwt(token, jwtSecret);
    if (!decoded) return null;
    if (decoded.deviceId && (await store.isDeviceRevoked(decoded.deviceId))) {
      return null;
    }
    return decoded;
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
        deviceName = 'Admin Phone',
        deviceId,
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

      const assignedDeviceId = deviceId || `dev_${crypto.randomUUID()}`;
      const device = await store.registerDevice({
        deviceId: assignedDeviceId,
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

      res.status(201).json({ merchant, device, token });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    try {
      const {
        phone,
        password,
        deviceName = 'Admin Phone',
        deviceId,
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

      const assignedDeviceId = deviceId || `dev_${crypto.randomUUID()}`;
      const device = await store.registerDevice({
        deviceId: assignedDeviceId,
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

      res.json({ merchant, device, token });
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
        deviceName = 'Admin Phone',
        deviceId,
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

      const assignedDeviceId = deviceId || `dev_${crypto.randomUUID()}`;
      const device = await store.registerDevice({
        deviceId: assignedDeviceId,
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

      res.json({ merchant: updatedMerchant, device, token });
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
        deviceName = 'Owner Phone',
        deviceId,
      } = req.body || {};

      const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
      if (!cleanMerchantId) {
        return res.status(400).json({ error: 'merchantId is required' });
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
      const assignedDeviceId = deviceId || `dev_${crypto.randomUUID()}`;
      const device = await store.registerDevice({
        deviceId: assignedDeviceId,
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
        deviceName = 'Owner Phone',
        deviceId,
      } = req.body || {};

      const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
      if (!cleanMerchantId) {
        return res.status(400).json({ error: 'merchantId is required' });
      }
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
      const assignedDeviceId = deviceId || `dev_${crypto.randomUUID()}`;
      const device = await store.registerDevice({
        deviceId: assignedDeviceId,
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
        deviceName = 'Soundbox Phone',
        deviceId,
        updateMetadata = false,
      } = req.body || {};

      const cleanVpa = String(vpa || '').trim().toLowerCase();
      if (!cleanVpa || !cleanVpa.includes('@')) {
        return res.status(400).json({ error: 'Valid UPI ID (VPA) is required' });
      }

      const existing = await store.findMerchantByVpa(cleanVpa);
      let merchant;
      let created = false;

      if (existing) {
        const authRec = await store.getMerchantAuthRecord(existing.merchantId);
        const alreadyOwnerOnThisMerchant =
          req.auth &&
          req.auth.merchantId === existing.merchantId &&
          req.auth.role === 'owner';

        if (authRec?.owner_pin_hash && !alreadyOwnerOnThisMerchant) {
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

        if (alreadyOwnerOnThisMerchant && (updateMetadata || ownerPin || pairingCode !== undefined)) {
          merchant = await store.updateMerchant(existing.merchantId, {
            businessName: businessName || undefined,
            merchantCode: merchantCode || undefined,
            language: language || undefined,
            pairingCode: pairingCode || undefined,
            rawQrUri,
            linkedAccountLast4,
            qrAllowedPackages,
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
          ownerPinHash:
            ownerPin && String(ownerPin).length >= 4 ? hashPin(ownerPin) : null,
        });
        merchant = result.merchant;
        created = result.created;
      }

      const assignedDeviceId = deviceId || `dev_${crypto.randomUUID()}`;
      const device = await store.registerDevice({
        deviceId: assignedDeviceId,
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

      res.json({ merchant, device, token, created });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/merchants/pair', authLimiter, async (req, res) => {
    const { pairingCode, deviceName = 'Cashier Phone', deviceId } = req.body || {};
    const merchant = await store.findMerchantByPairingCode(pairingCode);
    if (!merchant) {
      return res.status(404).json({ error: 'Invalid pairing code' });
    }

    // Pairing code login MUST always grant strict cashier role (never admin/owner)
    const assignedRole = 'cashier';
    const device = await store.registerDevice({
      deviceId: deviceId || `dev_${crypto.randomUUID()}`,
      merchantId: merchant.merchantId,
      deviceName,
      role: assignedRole,
    });

    const token = signJwt(
      {
        merchantId: merchant.merchantId,
        deviceId: device.deviceId,
        role: assignedRole,
      },
      jwtSecret
    );

    res.json({ merchant, device, token });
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
      source: 'test-ring',
      status: 'SUCCESS',
      rawText: 'Test ₹1 ring from Admin',
      createdAt: new Date().toISOString(),
    };

    const deliveredDevices = wsHub ? wsHub.broadcastPayment(merchantId, testTx) : 0;
    const tokens = await store.getPushTokens(merchantId);
    if (config.enableExpoPush !== false && tokens.length > 0) {
      void dispatchPushAlerts(tokens, testTx, config);
    }

    res.json({
      ok: true,
      deliveredDevices,
      pushTokenCount: tokens.length,
    });
  });

  app.post('/api/devices/push-token', async (req, res) => {
    const { merchantId, token, deviceName = 'Phone' } = req.body || {};
    const cleanMerchantId = String(merchantId || req.auth?.merchantId || '').trim();
    if (!cleanMerchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, cleanMerchantId)) return;
    if (!token) {
      return res.status(400).json({ error: 'token is required' });
    }
    await store.registerPushToken(cleanMerchantId, token, deviceName);
    res.json({ ok: true });
  });

  app.get('/api/transactions', async (req, res) => {
    const merchantId = String(req.query.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId)) return;

    const limit = Number(req.query.limit || 50);
    const cursor = req.query.cursor ? String(req.query.cursor) : null;
    const appName = req.query.appName ? String(req.query.appName) : 'ALL';
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;

    const [txResult, summary, registeredDevices] = await Promise.all([
      store.getTransactions(merchantId, { limit, cursor, appName, from, to, search }),
      store.getDailySummary(merchantId),
      store.listDevices(merchantId),
    ]);
    const connectedDevices = wsHub ? wsHub.getConnectedDevices(merchantId) : [];
    res.json({
      transactions: txResult.transactions,
      nextCursor: txResult.nextCursor,
      summary,
      connectedDevices,
      registeredDevices,
    });
  });

  app.get('/api/transactions/export', async (req, res) => {
    const merchantId = String(req.query.merchantId || req.auth?.merchantId || '').trim();
    if (!merchantId) return res.status(400).json({ error: 'merchantId is required' });
    if (!requireMerchantAccess(req, res, merchantId)) return;

    const appName = req.query.appName ? String(req.query.appName) : 'ALL';
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;

    const csv = await store.exportTransactionsCsv(merchantId, {
      appName,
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
    const { transaction, isDuplicate } = await store.addTransaction(txInput);
    if (isDuplicate) {
      return { transaction, isDuplicate: true, deliveredDevices: 0 };
    }
    const deliveredDevices = wsHub
      ? wsHub.broadcastPayment(transaction.merchantId, transaction)
      : 0;
    const tokens = await store.getPushTokens(transaction.merchantId);
    if (config.enableExpoPush !== false && tokens.length > 0) {
      void dispatchPushAlerts(tokens, transaction, config);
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

  app.post('/api/webhooks/razorpay', async (req, res) => {
    if (isProduction && !config.razorpayWebhookSecret) {
      return res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET not configured' });
    }
    const sig = req.get('x-razorpay-signature');
    if (!verifyRazorpaySignature(req.rawBody || '', sig, config.razorpayWebhookSecret)) {
      return res.status(401).json({ error: 'Invalid Razorpay signature' });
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
