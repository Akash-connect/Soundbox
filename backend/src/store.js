import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_MERCHANT_ID = 'demo-merchant';
const PAIRING_TTL_MS = 15 * 60 * 1000;

function generatePairingCode() {
  return String(crypto.randomInt(100000, 999999));
}

export function normalizeVpa(vpa) {
  return String(vpa || '').trim().toLowerCase();
}

export function deriveQrMerchantId(vpa) {
  const clean = normalizeVpa(vpa);
  return `qr_${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16)}`;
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
    merchants: {
      [DEFAULT_MERCHANT_ID]: {
        merchantId: DEFAULT_MERCHANT_ID,
        businessName: 'Sri Lakshmi General Store',
        vpa: 'lakshmistore@ybl',
        merchantCode: '5411',
        language: 'hi-IN',
        pairingCode: '482910',
        pairingCodeExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
        ownerPinHash: null,
        ownerPhone: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    },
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

  async getOrCreateMerchant(merchantId = DEFAULT_MERCHANT_ID) {
    const id = String(merchantId || DEFAULT_MERCHANT_ID).trim();
    if (!this.data.merchants[id]) {
      this.data.merchants[id] = {
        merchantId: id,
        businessName: 'My Soundbox Store',
        vpa: `${id}@ybl`,
        merchantCode: '5411',
        language: 'en-IN',
        pairingCode: generatePairingCode(),
        pairingCodeExpiresAt: new Date(Date.now() + PAIRING_TTL_MS).toISOString(),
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
    if (typeof updates.ownerPinHash === 'string' && updates.ownerPinHash) {
      existing.ownerPinHash = updates.ownerPinHash;
    }
    if (updates.regeneratePairingCode) {
      existing.pairingCode = generatePairingCode();
      existing.pairingCodeExpiresAt = new Date(Date.now() + PAIRING_TTL_MS).toISOString();
    }
    existing.updatedAt = new Date().toISOString();
    this._save();
    return sanitizeMerchant(existing);
  }

  async findMerchantByPairingCode(pairingCode) {
    const code = String(pairingCode || '').trim();
    if (!code) return null;
    const now = Date.now();
    const match = Object.values(this.data.merchants).find(
      (m) =>
        m.pairingCode === code &&
        (!m.pairingCodeExpiresAt || new Date(m.pairingCodeExpiresAt).getTime() > now)
    );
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
      (m) => m.merchantId !== DEFAULT_MERCHANT_ID && normalizeVpa(m.vpa) === clean
    );
    return sanitizeMerchant(match || null);
  }

  async resolveOrCreateQrMerchant({
    vpa,
    businessName,
    merchantCode = '5411',
    language = 'hi-IN',
    ownerPinHash = null,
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
    this.data.merchants[merchantId] = {
      merchantId,
      businessName: String(businessName || '').trim() || 'My Soundbox Store',
      vpa: String(vpa).trim(),
      merchantCode: String(merchantCode || '5411').trim() || '5411',
      language: String(language || 'hi-IN').trim() || 'hi-IN',
      pairingCode: generatePairingCode(),
      pairingCodeExpiresAt: new Date(Date.now() + PAIRING_TTL_MS).toISOString(),
      ownerPinHash: ownerPinHash || null,
      ownerPhone: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this._save();
    return { merchant: sanitizeMerchant(this.data.merchants[merchantId]), created: true };
  }

  async addTransaction(input) {
    const merchantId = input.merchantId || DEFAULT_MERCHANT_ID;
    await this.getOrCreateMerchant(merchantId);

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Transaction amount must be a positive number');
    }

    const externalId = input.externalId ? String(input.externalId) : null;
    const utr = input.utr
      ? String(input.utr)
      : `UTR${Date.now().toString().slice(-10)}${crypto.randomInt(10, 99)}`;

    const duplicate = this.data.transactions.find(
      (t) =>
        t.merchantId === merchantId &&
        (t.utr === utr || (externalId && t.externalId === externalId))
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

  async registerDevice({ deviceId, merchantId, deviceName, role = 'cashier' }) {
    const id = deviceId || `dev_${crypto.randomUUID()}`;
    const record = {
      deviceId: id,
      merchantId,
      deviceName: deviceName || 'Phone',
      role,
      revoked: false,
      lastSeenAt: new Date().toISOString(),
    };
    this.data.devices[id] = record;
    this._save();
    return record;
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
