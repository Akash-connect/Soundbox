import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  deriveFixedPairingCode,
  deriveQrMerchantId,
  findNearDuplicateTransaction,
  normalizeAccountLast4,
  normalizeAllowedPackages,
  normalizeBranchNote,
  normalizeMobileNumber,
  normalizePairingCodeInput,
  normalizeVpa,
  parseValidCustomPairingCode,
} from './qrHelpers.js';

function deriveDefaultBusinessName(idOrVpa) {
  const s = String(idOrVpa || '').trim();
  if (s.includes('@')) return s.split('@')[0] || 'Soundbox Shop';
  return 'Soundbox Shop';
}

function generateRandomPairingCode(nameHint = '') {
  const letters = String(nameHint || '')
    .replace(/[^a-zA-Z]/g, '')
    .toLowerCase()
    .slice(0, 2)
    .padEnd(2, 'x');
  return `${letters}${crypto.randomInt(1000, 9999)}`;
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
    subscriptions: {},
  };
}

function sanitizeMerchant(m) {
  if (!m) return null;
  const { ownerPinHash, ownerPasswordHash, ...rest } = m;
  return {
    ...rest,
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
            subscriptions: parsed.subscriptions || {},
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

  _allocateFixedPairingCode(seed, excludeMerchantId = null, nameHint = '') {
    for (let i = 0; i < 200; i += 1) {
      const candidate = deriveFixedPairingCode(seed, i, nameHint);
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
        vpa: '',
        merchantCode: '',
        language: 'en-IN',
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
      owner_password_hash: raw.ownerPasswordHash || null,
      owner_phone: raw.ownerPhone,
    };
  }

  async findMerchantByPhone(phone) {
    const normalized = normalizeMobileNumber(phone);
    if (!normalized) return null;
    const matches = Object.values(this.data.merchants).filter(
      (m) => m.ownerPhone && (m.ownerPhone === normalized || normalizeMobileNumber(m.ownerPhone) === normalized)
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => {
      const aPwd = a.ownerPasswordHash ? 1 : 0;
      const bPwd = b.ownerPasswordHash ? 1 : 0;
      if (aPwd !== bPwd) return bPwd - aPwd;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });
    return sanitizeMerchant(matches[0]);
  }

  async listMerchantsByOwnerPhone(phone) {
    const normalized = normalizeMobileNumber(phone);
    if (!normalized) return [];
    const matches = Object.values(this.data.merchants).filter(
      (m) => m.ownerPhone && (m.ownerPhone === normalized || normalizeMobileNumber(m.ownerPhone) === normalized)
    );
    matches.sort((a, b) => {
      const aPwd = a.ownerPasswordHash ? 1 : 0;
      const bPwd = b.ownerPasswordHash ? 1 : 0;
      if (aPwd !== bPwd) return bPwd - aPwd;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
    return matches.map((m) => sanitizeMerchant(m));
  }

  async registerAdminAccount({
    name,
    phone,
    passwordHash,
    language = 'en-IN',
    vpa,
    merchantCode = '',
    rawQrUri,
  }) {
    const normalizedPhone = normalizeMobileNumber(phone);
    if (!normalizedPhone) {
      const err = new Error('Enter a valid 10-digit Indian mobile number');
      err.statusCode = 400;
      throw err;
    }
    const existingPhone = await this.findMerchantByPhone(normalizedPhone);
    if (existingPhone) {
      const err = new Error('This mobile number is already registered. Please Login as Admin.');
      err.statusCode = 409;
      throw err;
    }

    const cleanVpaNorm = normalizeVpa(vpa);
    const existingVpa = await this.findMerchantByVpa(cleanVpaNorm);
    if (existingVpa) {
      const authRec = await this.getMerchantAuthRecord(existingVpa.merchantId);
      if (authRec?.owner_password_hash || authRec?.owner_phone) {
        const err = new Error('This UPI ID is already registered. Please Login as Admin.');
        err.statusCode = 409;
        throw err;
      }
      const target = this.data.merchants[existingVpa.merchantId];
      target.businessName = String(name).trim();
      target.ownerPhone = normalizedPhone;
      target.ownerPasswordHash = passwordHash;
      target.language = String(language || 'en-IN').trim() || 'en-IN';
      if (rawQrUri) target.rawQrUri = String(rawQrUri).trim();
      if (merchantCode) target.merchantCode = String(merchantCode).trim();
      target.updatedAt = new Date().toISOString();
      this._save();
      return sanitizeMerchant(target);
    }

    const merchantId = deriveQrMerchantId(cleanVpaNorm);
    const fixedCode = this._allocateFixedPairingCode(cleanVpaNorm, merchantId, name);
    const cleanRawQr = rawQrUri ? String(rawQrUri).trim() : '';

    this.data.merchants[merchantId] = {
      merchantId,
      businessName: String(name).trim(),
      vpa: String(vpa).trim(),
      merchantCode: String(merchantCode || '').trim(),
      language: String(language || 'en-IN').trim() || 'en-IN',
      pairingCode: fixedCode,
      pairingCodeExpiresAt: null,
      ownerPinHash: null,
      ownerPasswordHash: passwordHash,
      ownerPhone: normalizedPhone,
      ...(cleanRawQr ? { rawQrUri: cleanRawQr } : {}),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this._save();
    return sanitizeMerchant(this.data.merchants[merchantId]);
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
    if (updates.branchNote !== undefined) {
      const cleanNote = normalizeBranchNote(updates.branchNote);
      if (cleanNote) {
        existing.branchNote = cleanNote;
      } else {
        delete existing.branchNote;
      }
    }
    if (typeof updates.ownerPinHash === 'string' && updates.ownerPinHash) {
      existing.ownerPinHash = updates.ownerPinHash;
    }
    if (typeof updates.ownerPasswordHash === 'string' && updates.ownerPasswordHash) {
      existing.ownerPasswordHash = updates.ownerPasswordHash;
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
    ownerPhone = null,
    rawQrUri,
    linkedAccountLast4,
    qrAllowedPackages,
    branchNote,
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
      fixedCode = this._allocateFixedPairingCode(clean, merchantId, businessName);
    }

    const cleanRawQr = rawQrUri !== undefined ? String(rawQrUri || '').trim() : '';
    const cleanLast4 = normalizeAccountLast4(linkedAccountLast4);
    const cleanPkgs = normalizeAllowedPackages(qrAllowedPackages);
    const cleanBranchNote = normalizeBranchNote(branchNote);
    const cleanOwnerPhone = ownerPhone ? normalizeMobileNumber(ownerPhone) : null;

    this.data.merchants[merchantId] = {
      merchantId,
      businessName: String(businessName || '').trim() || deriveDefaultBusinessName(vpa),
      vpa: String(vpa).trim(),
      merchantCode: String(merchantCode || '').trim(),
      language: String(language || 'hi-IN').trim() || 'hi-IN',
      pairingCode: fixedCode,
      pairingCodeExpiresAt: null,
      ownerPinHash: ownerPinHash || null,
      ownerPhone: cleanOwnerPhone,
      ...(cleanRawQr ? { rawQrUri: cleanRawQr } : {}),
      ...(cleanLast4 ? { linkedAccountLast4: cleanLast4 } : {}),
      ...(cleanPkgs && cleanPkgs.length > 0 ? { qrAllowedPackages: cleanPkgs } : {}),
      ...(cleanBranchNote ? { branchNote: cleanBranchNote } : {}),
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

    const merchantRecord = this.data.merchants[merchantId];
    const resolvedBranchNote =
      normalizeBranchNote(input.branchNote) ||
      normalizeBranchNote(merchantRecord?.branchNote) ||
      '';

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
      ...(resolvedBranchNote ? { branchNote: resolvedBranchNote } : {}),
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
    { limit = 50, cursor = null, appName, branchNote, from, to, search } = {}
  ) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
    let list = this.data.transactions.filter((t) => t.merchantId === merchantId);

    if (appName && appName !== 'ALL') {
      const target = appName.toLowerCase();
      list = list.filter((t) => (t.appName || '').toLowerCase() === target);
    }
    if (branchNote && branchNote !== 'ALL') {
      const targetBranch = String(branchNote).trim().toLowerCase();
      list = list.filter(
        (t) => (t.branchNote || '').trim().toLowerCase() === targetBranch
      );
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
          (t.branchNote || '').toLowerCase().includes(q) ||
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
      'id,created_at,amount,currency,app_name,payer_name,payer_vpa,utr,source,status,branch_note';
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
        t.branchNote || '',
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
    installationId = null,
    merchantId,
    deviceName,
    role = 'cashier',
    cashierPhone = null,
  }) {
    const cleanName = String(deviceName || '').trim() || 'Mobile Device';
    const cleanRole = role === 'owner' ? 'owner' : 'cashier';
    const cleanInstallId = installationId ? String(installationId).trim() || null : null;
    const cleanCashierPhone = cashierPhone ? String(cashierPhone).trim() || null : null;

    let existing = null;
    if (cleanInstallId) {
      existing = Object.values(this.data.devices).find(
        (d) =>
          d.merchantId === merchantId &&
          d.installationId === cleanInstallId &&
          d.role === cleanRole &&
          !d.revoked
      );
    }
    if (!existing && deviceId) {
      const candidate = this.data.devices[deviceId];
      if (candidate && candidate.merchantId === merchantId && !candidate.revoked) {
        existing = candidate;
      }
    }
    if (!existing && cleanRole === 'cashier' && cleanCashierPhone) {
      existing = Object.values(this.data.devices).find(
        (d) =>
          d.merchantId === merchantId &&
          d.role === 'cashier' &&
          d.cashierPhone === cleanCashierPhone &&
          !d.revoked
      );
    }
    if (!existing && cleanInstallId) {
      existing = Object.values(this.data.devices).find(
        (d) =>
          d.merchantId === merchantId &&
          d.role === cleanRole &&
          !d.revoked &&
          !d.installationId &&
          [cleanName.toLowerCase(), 'counter android', 'counter iphone', 'soundbox phone', 'admin phone', 'owner phone', 'cashier phone'].includes(
            String(d.deviceName || '').trim().toLowerCase()
          )
      );
    }

    const id = existing?.deviceId || deviceId || `dev_${crypto.randomUUID()}`;
    const prev = this.data.devices[id];
    const record = {
      deviceId: id,
      merchantId,
      deviceName: cleanName,
      role: cleanRole,
      cashierPhone: cleanCashierPhone || prev?.cashierPhone || null,
      installationId: cleanInstallId || prev?.installationId || null,
      hideTotals: Boolean(prev?.hideTotals),
      revoked: false,
      lastSeenAt: new Date().toISOString(),
    };
    this.data.devices[id] = record;
    this._save();
    return record;
  }

  async touchDevice(deviceId) {
    if (!deviceId) return;
    const dev = this.data.devices[deviceId];
    if (dev && !dev.revoked) {
      dev.lastSeenAt = new Date().toISOString();
      this._save();
    }
  }

  async listDevices(merchantId) {
    return Object.values(this.data.devices)
      .filter((d) => d.merchantId === merchantId)
      .map((d) => ({ ...d, hideTotals: Boolean(d.hideTotals) }));
  }

  async getDeviceById(deviceId) {
    const id = String(deviceId || '').trim();
    if (!id) return null;
    const dev = this.data.devices[id];
    if (!dev) return null;
    return { ...dev, hideTotals: Boolean(dev.hideTotals) };
  }

  async updateDeviceSettings(merchantId, deviceId, { hideTotals } = {}) {
    const dev = this.data.devices[deviceId];
    if (!dev || dev.merchantId !== merchantId || dev.revoked || dev.role !== 'cashier') {
      return null;
    }
    if (typeof hideTotals === 'boolean') {
      dev.hideTotals = hideTotals;
    }
    dev.lastSeenAt = new Date().toISOString();
    this._save();
    return { ...dev, hideTotals: Boolean(dev.hideTotals) };
  }

  async assignDeviceMerchant({ deviceId, currentMerchantId = null, targetMerchantId }) {
    const cleanDeviceId = String(deviceId || '').trim();
    const cleanTargetMerchantId = String(targetMerchantId || '').trim();
    if (!cleanDeviceId || !cleanTargetMerchantId) {
      throw new Error('deviceId and targetMerchantId are required');
    }
    await this.getOrCreateMerchant(cleanTargetMerchantId);
    const dev = this.data.devices[cleanDeviceId];
    if (!dev || dev.revoked) return null;
    if (currentMerchantId && dev.merchantId !== currentMerchantId) return null;

    const prevMerchantId = dev.merchantId;
    dev.merchantId = cleanTargetMerchantId;
    dev.lastSeenAt = new Date().toISOString();

    if (prevMerchantId && prevMerchantId !== cleanTargetMerchantId) {
      const oldList = this.data.pushTokens[prevMerchantId] || [];
      const moved = [];
      const remaining = [];
      for (const entry of oldList) {
        if (entry.deviceId && entry.deviceId === cleanDeviceId) {
          moved.push(entry);
        } else {
          remaining.push(entry);
        }
      }
      this.data.pushTokens[prevMerchantId] = remaining;
      if (!this.data.pushTokens[cleanTargetMerchantId]) {
        this.data.pushTokens[cleanTargetMerchantId] = [];
      }
      for (const entry of moved) {
        const exists = this.data.pushTokens[cleanTargetMerchantId].find(
          (x) => x.token === entry.token
        );
        if (exists) {
          exists.deviceId = cleanDeviceId;
          exists.updatedAt = new Date().toISOString();
        } else {
          this.data.pushTokens[cleanTargetMerchantId].push({
            ...entry,
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }

    this._save();
    return dev;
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

  async registerPushToken(merchantId, token, deviceName = 'Phone', deviceId = null) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) return;
    const cleanDeviceId = deviceId ? String(deviceId).trim() || null : null;
    const isExpoToken = cleanToken.startsWith('ExponentPushToken[');

    for (const [mId, list] of Object.entries(this.data.pushTokens)) {
      if (mId === merchantId || !Array.isArray(list)) continue;
      this.data.pushTokens[mId] = list.filter(
        (x) => x.token !== cleanToken && (!cleanDeviceId || x.deviceId !== cleanDeviceId)
      );
    }
    if (!this.data.pushTokens[merchantId]) {
      this.data.pushTokens[merchantId] = [];
    }
    if (cleanDeviceId) {
      this.data.pushTokens[merchantId] = this.data.pushTokens[merchantId].filter((x) => {
        if (x.deviceId !== cleanDeviceId || x.token === cleanToken) return true;
        const xIsExpo = typeof x.token === 'string' && x.token.startsWith('ExponentPushToken[');
        return xIsExpo !== isExpoToken;
      });
    }
    const existing = this.data.pushTokens[merchantId].find((x) => x.token === cleanToken);
    if (existing) {
      existing.deviceName = deviceName;
      if (cleanDeviceId) existing.deviceId = cleanDeviceId;
      existing.updatedAt = new Date().toISOString();
    } else {
      this.data.pushTokens[merchantId].push({
        token: cleanToken,
        deviceName,
        ...(cleanDeviceId ? { deviceId: cleanDeviceId } : {}),
        updatedAt: new Date().toISOString(),
      });
    }
    this._save();
  }

  async getPushTokens(merchantId) {
    return this.data.pushTokens[merchantId] || [];
  }

  async deletePushToken(token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) return;
    let changed = false;
    for (const [mId, list] of Object.entries(this.data.pushTokens)) {
      if (!Array.isArray(list)) continue;
      const filtered = list.filter((entry) => entry.token !== cleanToken);
      if (filtered.length !== list.length) {
        this.data.pushTokens[mId] = filtered;
        changed = true;
      }
    }
    if (changed) this._save();
  }

  async getMerchantSubscription(merchantId) {
    const id = String(merchantId || '').trim();
    if (!id) return null;
    return this.data.subscriptions[id] || null;
  }

  async findMerchantIdByGatewaySubscriptionId(gatewaySubscriptionId) {
    const subId = String(gatewaySubscriptionId || '').trim();
    if (!subId) return null;
    const match = Object.values(this.data.subscriptions).find(
      (s) => s.gatewaySubscriptionId === subId
    );
    return match?.merchantId || null;
  }

  async findMerchantIdByGatewayOrderId(gatewayOrderId) {
    const orderId = String(gatewayOrderId || '').trim();
    if (!orderId) return null;
    const match = Object.values(this.data.subscriptions).find(
      (s) => s.gatewayOrderId === orderId
    );
    return match?.merchantId || null;
  }

  async findMerchantIdByExternalPaymentId(externalPaymentId) {
    const payId = String(externalPaymentId || '').trim();
    if (!payId) return null;
    const match = Object.values(this.data.subscriptions).find(
      (s) =>
        s.gatewayPaymentId === payId ||
        (Array.isArray(s.invoices) &&
          s.invoices.some((inv) => inv.externalPaymentId === payId))
    );
    return match?.merchantId || null;
  }

  async upsertMerchantSubscription(merchantId, updates = {}, invoice = null) {
    const id = String(merchantId || '').trim();
    if (!id) throw new Error('merchantId is required');
    await this.getOrCreateMerchant(id);

    const nowIso = new Date().toISOString();
    const existing = this.data.subscriptions[id] || {
      merchantId: id,
      planId: 'trial',
      status: 'trial',
      billingMode: 'autopay',
      preferredMethod: 'any',
      autopayAppId: 'paytm',
      gateway: 'razorpay',
      gatewaySubscriptionId: null,
      gatewayOrderId: null,
      gatewayPaymentId: null,
      mandateStatus: 'pending',
      maxAmount: 79,
      trialStartedAt: nowIso,
      trialEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      currentPeriodStart: nowIso,
      currentPeriodEnd: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      autoRenew: true,
      reminderEnabled: true,
      cancelledAt: null,
      updatedAt: nowIso,
      invoices: [],
    };

    const nextInvoices = Array.isArray(existing.invoices) ? [...existing.invoices] : [];
    if (invoice) {
      const extId = invoice.externalPaymentId || null;
      const alreadyExists = extId
        ? nextInvoices.some((inv) => inv.externalPaymentId === extId)
        : nextInvoices.some((inv) => inv.id === invoice.id);
      if (!alreadyExists) {
        nextInvoices.unshift({
          id: invoice.id || `inv_${crypto.randomUUID()}`,
          date: invoice.date || nowIso,
          title: invoice.title || 'Subscription Payment',
          planId: invoice.planId || updates.planId || existing.planId,
          amount: Number(invoice.amount) || 0,
          ...(invoice.creditApplied ? { creditApplied: Number(invoice.creditApplied) } : {}),
          status: invoice.status || 'PAID',
          paymentMethod: invoice.paymentMethod || 'Razorpay',
          ...(extId ? { externalPaymentId: extId } : {}),
        });
      }
    }

    const definedUpdates = Object.fromEntries(
      Object.entries(updates).filter(([, v]) => v !== undefined)
    );

    const merged = {
      ...existing,
      ...definedUpdates,
      merchantId: id,
      updatedAt: nowIso,
      invoices: nextInvoices.slice(0, 30),
    };

    this.data.subscriptions[id] = merged;
    this._save();
    return merged;
  }
}
