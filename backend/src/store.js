import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  deriveFixedPairingCode,
  derivePhoneMerchantId,
  deriveQrMerchantId,
  findNearDuplicateTransaction,
  normalizeAccountLast4,
  normalizeAllowedPackages,
  normalizeAudioPrefs,
  normalizeBackgroundCapabilities,
  normalizeBackgroundStatus,
  normalizeOnboardingStep,
  normalizePairingCodeInput,
  normalizePermissionTelemetryStatus,
  normalizeSelectedApps,
  normalizeVpa,
  parseValidCustomPairingCode,
} from './qrHelpers.js';

function deriveDefaultBusinessName(idOrVpa) {
  const s = String(idOrVpa || '').trim();
  if (s.includes('@')) return s.split('@')[0] || 'Soundbox Shop';
  return 'Soundbox Shop';
}

function generateRandomPairingCode() {
  return String(crypto.randomInt(100000, 999999));
}

function escapeCsvCell(val) {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function createInitialData() {
  return {
    merchants: {},
    transactions: [],
    devices: {},
    pushTokens: {},
  };
}

function sanitizeMerchant(m) {
  if (!m) return null;
  const { ownerPinHash, ...rest } = m;
  return {
    ...rest,
    businessCategory: m.businessCategory || '',
    ownerName: m.ownerName || '',
    businessAddress: m.businessAddress || '',
    onboardingStep: m.onboardingStep || 'WELCOME',
    onboardingCompleted: Boolean(m.onboardingCompleted),
    pairingCodeExpiresAt: null,
    hasOwnerPin: Boolean(ownerPinHash),
  };
}

export class SoundboxStore {
  constructor(dbPath = null) {
    this.dbPath = dbPath;
    this.data = createInitialData();
    if (this.dbPath) {
      this._load();
    }
  }

  async ping() {
    return true;
  }

  async migrate() {
    return true;
  }

  async close() {
    return true;
  }

  _load() {
    try {
      if (fs.existsSync(this.dbPath)) {
        const raw = fs.readFileSync(this.dbPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.data = {
            merchants: parsed.merchants || {},
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            devices: parsed.devices || {},
            pushTokens: parsed.pushTokens || {},
          };
        }
      } else {
        this._save();
      }
    } catch {
      this.data = createInitialData();
      this._save();
    }
  }

  _save() {
    if (!this.dbPath) return;
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbPath);
  }

  _isPairingCodeTaken(code, excludeMerchantId = null) {
    return Object.values(this.data.merchants).some(
      (m) => m.pairingCode === code && m.merchantId !== excludeMerchantId
    );
  }

  _allocateFixedPairingCode(seed, excludeMerchantId = null) {
    for (let i = 0; i < 200; i += 1) {
      const candidate = deriveFixedPairingCode(seed, i);
      if (!this._isPairingCodeTaken(candidate, excludeMerchantId)) {
        return candidate;
      }
    }
    return this._allocateRandomFixedPairingCode(excludeMerchantId);
  }

  _allocateRandomFixedPairingCode(excludeMerchantId = null) {
    for (let i = 0; i < 200; i += 1) {
      const candidate = generateRandomPairingCode();
      if (!this._isPairingCodeTaken(candidate, excludeMerchantId)) {
        return candidate;
      }
    }
    return generateRandomPairingCode();
  }

  async getOrCreateMerchant(merchantId) {
    const id = String(merchantId || '').trim();
    if (!id) {
      throw new Error('merchantId is required');
    }
    if (!this.data.merchants[id]) {
      this.data.merchants[id] = {
        merchantId: id,
        businessName: deriveDefaultBusinessName(id),
        businessCategory: '',
        ownerName: '',
        businessAddress: '',
        vpa: '',
        merchantCode: '',
        language: 'en-IN',
        onboardingStep: 'WELCOME',
        onboardingCompleted: false,
        pairingCode: this._allocateFixedPairingCode(id, id),
        pairingCodeExpiresAt: null,
        ownerPinHash: null,
        ownerPhone: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this._save();
    }
    return sanitizeMerchant(this.data.merchants[id]);
  }

  async getMerchantAuthRecord(merchantId) {
    const raw = this.data.merchants[merchantId];
    if (!raw) return null;
    return {
      merchant_id: raw.merchantId,
      owner_pin_hash: raw.ownerPinHash,
      owner_phone: raw.ownerPhone,
    };
  }

  async updateMerchant(merchantId, updates = {}) {
    await this.getOrCreateMerchant(merchantId);
    const existing = this.data.merchants[merchantId];
    const allowed = ['businessName', 'vpa', 'merchantCode', 'language', 'ownerPhone'];
    for (const key of allowed) {
      if (typeof updates[key] === 'string' && updates[key].trim()) {
        existing[key] = updates[key].trim();
      }
    }
    const optionalStringFields = ['businessCategory', 'ownerName', 'businessAddress'];
    for (const key of optionalStringFields) {
      if (updates[key] !== undefined) {
        existing[key] = String(updates[key] || '').trim();
      }
    }
    if (updates.onboardingStep !== undefined) {
      const normalizedStep = normalizeOnboardingStep(updates.onboardingStep);
      if (normalizedStep) existing.onboardingStep = normalizedStep;
    }
    if (updates.onboardingCompleted !== undefined) {
      if (updates.onboardingCompleted === true) {
        const finalName = String(existing.businessName || '').trim();
        if (!finalName || finalName === 'Soundbox Shop' || finalName.startsWith('mob_')) {
          const err = new Error('Business name is required before completing onboarding');
          err.statusCode = 400;
          throw err;
        }
        existing.onboardingCompleted = true;
        existing.onboardingStep = 'COMPLETED';
      } else {
        existing.onboardingCompleted = false;
      }
    }
    if (updates.audioPrefs !== undefined) {
      const cleanAudio = normalizeAudioPrefs(updates.audioPrefs);
      if (cleanAudio) {
        existing.audioPrefs = { ...(existing.audioPrefs || {}), ...cleanAudio };
      }
    }
    if (updates.selectedApps !== undefined) {
      const cleanApps = normalizeSelectedApps(updates.selectedApps);
      if (cleanApps) existing.selectedApps = cleanApps;
    }
    if (updates.rawQrUri !== undefined) {
      const cleanRawQr = String(updates.rawQrUri || '').trim();
      if (cleanRawQr) {
        existing.rawQrUri = cleanRawQr;
      } else {
        delete existing.rawQrUri;
      }
    }
    if (updates.linkedAccountLast4 !== undefined) {
      const cleanLast4 = normalizeAccountLast4(updates.linkedAccountLast4);
      if (cleanLast4) {
        existing.linkedAccountLast4 = cleanLast4;
      } else {
        delete existing.linkedAccountLast4;
      }
    }
    if (updates.qrAllowedPackages !== undefined) {
      const cleanPkgs = normalizeAllowedPackages(updates.qrAllowedPackages);
      if (cleanPkgs && cleanPkgs.length > 0) {
        existing.qrAllowedPackages = cleanPkgs;
      } else {
        delete existing.qrAllowedPackages;
      }
    }
    if (typeof updates.ownerPinHash === 'string' && updates.ownerPinHash) {
      existing.ownerPinHash = updates.ownerPinHash;
    }
    if (updates.pairingCode !== undefined && String(updates.pairingCode).trim() !== '') {
      const customCode = parseValidCustomPairingCode(updates.pairingCode);
      if (this._isPairingCodeTaken(customCode, merchantId)) {
        const err = new Error('This pairing code is already used by another shop');
        err.statusCode = 409;
        throw err;
      }
      existing.pairingCode = customCode;
      existing.pairingCodeExpiresAt = null;
    } else if (updates.regeneratePairingCode) {
      existing.pairingCode = this._allocateRandomFixedPairingCode(merchantId);
      existing.pairingCodeExpiresAt = null;
    }
    existing.updatedAt = new Date().toISOString();
    this._save();
    return sanitizeMerchant(existing);
  }

  async findMerchantByOwnerPhone(ownerPhone) {
    const clean = String(ownerPhone || '').trim();
    if (!clean) return null;
    const match = Object.values(this.data.merchants).find(
      (m) => String(m.ownerPhone || '').trim() === clean
    );
    return sanitizeMerchant(match || null);
  }

  async resolveOrCreatePhoneMerchant({ ownerPhone, businessName = '', ownerName = '', merchantId }) {
    const cleanPhone = String(ownerPhone || '').trim();
    if (!cleanPhone) {
      throw new Error('Verified owner phone is required');
    }
    const existingByPhone = await this.findMerchantByOwnerPhone(cleanPhone);
    if (existingByPhone) {
      return { merchant: existingByPhone, created: false };
    }
    const targetId = String(merchantId || '').trim() || derivePhoneMerchantId(cleanPhone);
    const current = await this.getOrCreateMerchant(targetId);
    const isFreshPlaceholder =
      current.businessName === deriveDefaultBusinessName(targetId);
    if (isFreshPlaceholder) {
      this.data.merchants[targetId].businessName = '';
    }
    const updated = await this.updateMerchant(targetId, {
      ownerPhone: cleanPhone,
      businessName: businessName || undefined,
      ownerName: ownerName || undefined,
      onboardingStep: current.onboardingCompleted ? 'COMPLETED' : 'BUSINESS_PROFILE',
    });
    return { merchant: updated, created: true };
  }

  async findMerchantByPairingCode(pairingCode) {
    const code = normalizePairingCodeInput(pairingCode);
    if (!code) return null;
    const match = Object.values(this.data.merchants).find((m) => m.pairingCode === code);
    return sanitizeMerchant(match);
  }

  async findMerchantByVpa(vpa) {
    const clean = normalizeVpa(vpa);
    if (!clean || !clean.includes('@')) return null;
    const derivedId = deriveQrMerchantId(clean);
    if (this.data.merchants[derivedId]) {
      return sanitizeMerchant(this.data.merchants[derivedId]);
    }
    const match = Object.values(this.data.merchants).find(
      (m) => normalizeVpa(m.vpa) === clean
    );
    return sanitizeMerchant(match || null);
  }

  async resolveOrCreateQrMerchant({
    vpa,
    businessName,
    merchantCode = '',
    language = 'hi-IN',
    ownerPinHash = null,
    rawQrUri,
    linkedAccountLast4,
    qrAllowedPackages,
    pairingCode,
  }) {
    const clean = normalizeVpa(vpa);
    if (!clean || !clean.includes('@')) {
      throw new Error('Valid UPI ID (VPA) is required');
    }
    const existing = await this.findMerchantByVpa(clean);
    if (existing) {
      return { merchant: existing, created: false };
    }
    const merchantId = deriveQrMerchantId(clean);
    let fixedCode;
    if (pairingCode !== undefined && String(pairingCode).trim() !== '') {
      fixedCode = parseValidCustomPairingCode(pairingCode);
      if (this._isPairingCodeTaken(fixedCode, merchantId)) {
        const err = new Error('This pairing code is already used by another shop');
        err.statusCode = 409;
        throw err;
      }
    } else {
      fixedCode = this._allocateFixedPairingCode(clean, merchantId);
    }

    const cleanRawQr = rawQrUri !== undefined ? String(rawQrUri || '').trim() : '';
    const cleanLast4 = normalizeAccountLast4(linkedAccountLast4);
    const cleanPkgs = normalizeAllowedPackages(qrAllowedPackages);

    this.data.merchants[merchantId] = {
      merchantId,
      businessName: String(businessName || '').trim() || deriveDefaultBusinessName(vpa),
      vpa: String(vpa).trim(),
      merchantCode: String(merchantCode || '').trim(),
      language: String(language || 'hi-IN').trim() || 'hi-IN',
      pairingCode: fixedCode,
      pairingCodeExpiresAt: null,
      ownerPinHash: ownerPinHash || null,
      ownerPhone: null,
      ...(cleanRawQr ? { rawQrUri: cleanRawQr } : {}),
      ...(cleanLast4 ? { linkedAccountLast4: cleanLast4 } : {}),
      ...(cleanPkgs && cleanPkgs.length > 0 ? { qrAllowedPackages: cleanPkgs } : {}),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this._save();
    return { merchant: sanitizeMerchant(this.data.merchants[merchantId]), created: true };
  }

  async addTransaction(input) {
    const merchantId = String(input?.merchantId || '').trim();
    if (!merchantId) {
      throw new Error('merchantId is required');
    }
    await this.getOrCreateMerchant(merchantId);

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Transaction amount must be a positive number');
    }

    const externalId = input.externalId ? String(input.externalId) : null;
    const utr = input.utr
      ? String(input.utr)
      : `UTR${Date.now().toString().slice(-10)}${crypto.randomInt(10, 99)}`;

    const duplicate = findNearDuplicateTransaction(
      this.data.transactions.filter((t) => t.merchantId === merchantId).slice(0, 40),
      {
        amount,
        utr,
        externalId,
        source: input.source || 'webhook',
        appName: input.appName || 'UPI',
        payerName: input.payerName || 'Customer',
        rawText: input.rawText || '',
        createdAt: input.createdAt,
      }
    );
    if (duplicate) {
      return { transaction: duplicate, isDuplicate: true };
    }

    const tx = {
      id: `tx_${crypto.randomUUID()}`,
      merchantId,
      amount: Math.round(amount * 100) / 100,
      currency: input.currency || 'INR',
      payerName: input.payerName || 'Customer',
      payerVpa: input.payerVpa || '',
      appName: input.appName || 'UPI',
      source: input.source || 'webhook',
      utr,
      externalId: externalId || null,
      status: 'SUCCESS',
      rawText: input.rawText || '',
      createdAt: input.createdAt || new Date().toISOString(),
    };

    this.data.transactions.unshift(tx);
    this.data.transactions.sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)
    );
    if (this.data.transactions.length > 2000) {
      this.data.transactions = this.data.transactions.slice(0, 2000);
    }
    this._save();
    return { transaction: tx, isDuplicate: false };
  }

  async getTransactions(
    merchantId = DEFAULT_MERCHANT_ID,
    { limit = 50, cursor = null, appName, from, to, search } = {}
  ) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
    let list = this.data.transactions.filter((t) => t.merchantId === merchantId);

    if (appName && appName !== 'ALL') {
      const target = appName.toLowerCase();
      list = list.filter((t) => (t.appName || '').toLowerCase() === target);
    }
    if (from) {
      const fromIso = new Date(from).toISOString();
      list = list.filter((t) => t.createdAt >= fromIso);
    }
    if (to) {
      const toIso = new Date(to).toISOString();
      list = list.filter((t) => t.createdAt <= toIso);
    }
    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.payerName.toLowerCase().includes(q) ||
          t.utr.toLowerCase().includes(q) ||
          t.appName.toLowerCase().includes(q) ||
          String(t.amount).includes(q)
      );
    }
    if (cursor && cursor.includes('|')) {
      const [cursorTs, cursorId] = cursor.split('|');
      list = list.filter(
        (t) => t.createdAt < cursorTs || (t.createdAt === cursorTs && t.id < cursorId)
      );
    }

    const hasMore = list.length > safeLimit;
    const transactions = list.slice(0, safeLimit);
    const last = transactions[transactions.length - 1];
    const nextCursor = hasMore && last ? `${last.createdAt}|${last.id}` : null;

    return { transactions, nextCursor };
  }

  async exportTransactionsCsv(merchantId = DEFAULT_MERCHANT_ID, opts = {}) {
    const { transactions } = await this.getTransactions(merchantId, {
      ...opts,
      limit: 200,
    });
    const header =
      'id,created_at,amount,currency,app_name,payer_name,payer_vpa,utr,source,status';
    const lines = transactions.map((t) =>
      [
        t.id,
        t.createdAt,
        t.amount,
        t.currency,
        t.appName,
        t.payerName,
        t.payerVpa,
        t.utr,
        t.source,
        t.status,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    return [header, ...lines].join('\n');
  }

  async getDailySummary(merchantId = DEFAULT_MERCHANT_ID, now = new Date()) {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const startIso = startOfDay.toISOString();

    const merchantTx = this.data.transactions.filter((t) => t.merchantId === merchantId);
    const todayTx = merchantTx.filter((t) => t.createdAt >= startIso);

    const byApp = {};
    let todayTotal = 0;
    for (const tx of todayTx) {
      todayTotal += tx.amount;
      const key = tx.appName || 'UPI';
      byApp[key] = Math.round(((byApp[key] || 0) + tx.amount) * 100) / 100;
    }

    const allTimeTotal = merchantTx.reduce((sum, tx) => sum + tx.amount, 0);

    return {
      todayTotal: Math.round(todayTotal * 100) / 100,
      todayCount: todayTx.length,
      allTimeTotal: Math.round(allTimeTotal * 100) / 100,
      allTimeCount: merchantTx.length,
      byApp,
      latestTransaction: merchantTx[0] || null,
    };
  }

  async registerDevice({
    deviceId,
    merchantId,
    deviceName,
    role = 'cashier',
    platform = 'android',
    permissionStatus,
    backgroundStatus,
    backgroundCapabilities,
  }) {
    const id = deviceId || `dev_${crypto.randomUUID()}`;
    const prev = this.data.devices[id];
    const cleanPerm =
      permissionStatus !== undefined
        ? normalizePermissionTelemetryStatus(permissionStatus)
        : prev?.lastPermissionStatus || null;
    const cleanBg =
      backgroundStatus !== undefined
        ? normalizeBackgroundStatus(backgroundStatus)
        : prev?.backgroundStatus || null;
    const cleanCaps =
      backgroundCapabilities !== undefined
        ? normalizeBackgroundCapabilities(backgroundCapabilities) || null
        : prev?.backgroundCapabilities || null;
    const record = {
      deviceId: id,
      merchantId,
      deviceName: deviceName || prev?.deviceName || 'Phone',
      role,
      platform: platform || prev?.platform || 'android',
      revoked: false,
      lastPermissionStatus: cleanPerm,
      lastPermissionCheckedAt:
        permissionStatus !== undefined
          ? new Date().toISOString()
          : prev?.lastPermissionCheckedAt || null,
      backgroundStatus: cleanBg,
      backgroundCapabilities: cleanCaps,
      lastSeenAt: new Date().toISOString(),
    };
    this.data.devices[id] = record;
    this._save();
    return record;
  }

  async updateDeviceTelemetry(
    merchantId,
    deviceId,
    { platform, permissionStatus, backgroundStatus, backgroundCapabilities, deviceName } = {}
  ) {
    const prev = this.data.devices[deviceId];
    if (!prev || prev.merchantId !== merchantId) return null;
    if (typeof deviceName === 'string' && deviceName.trim()) {
      prev.deviceName = deviceName.trim();
    }
    if (typeof platform === 'string' && platform.trim()) {
      prev.platform = platform.trim().toLowerCase();
    }
    if (permissionStatus !== undefined) {
      prev.lastPermissionStatus = normalizePermissionTelemetryStatus(permissionStatus);
      prev.lastPermissionCheckedAt = new Date().toISOString();
    }
    if (backgroundStatus !== undefined) {
      prev.backgroundStatus = normalizeBackgroundStatus(backgroundStatus);
    }
    if (backgroundCapabilities !== undefined) {
      prev.backgroundCapabilities =
        normalizeBackgroundCapabilities(backgroundCapabilities) || null;
    }
    prev.lastSeenAt = new Date().toISOString();
    this._save();
    return prev;
  }

  async listDevices(merchantId) {
    return Object.values(this.data.devices).filter((d) => d.merchantId === merchantId);
  }

  async revokeDevice(merchantId, deviceId) {
    const dev = this.data.devices[deviceId];
    if (!dev || dev.merchantId !== merchantId) return false;
    dev.revoked = true;
    this._save();
    return true;
  }

  async isDeviceRevoked(deviceId) {
    return Boolean(this.data.devices[deviceId]?.revoked);
  }

  async registerPushToken(merchantId, token, deviceName = 'Phone') {
    if (!token) return;
    if (!this.data.pushTokens[merchantId]) {
      this.data.pushTokens[merchantId] = [];
    }
    const existing = this.data.pushTokens[merchantId].find((x) => x.token === token);
    if (existing) {
      existing.deviceName = deviceName;
      existing.updatedAt = new Date().toISOString();
    } else {
      this.data.pushTokens[merchantId].push({
        token,
        deviceName,
        updatedAt: new Date().toISOString(),
      });
    }
    this._save();
  }

  async getPushTokens(merchantId) {
    return this.data.pushTokens[merchantId] || [];
  }
}
