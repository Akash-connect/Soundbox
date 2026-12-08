import crypto from 'node:crypto';
import pg from 'pg';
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

const { Pool } = pg;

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

function mapMerchantRow(row) {
  if (!row) return null;
  const parsedPackages = row.qr_allowed_packages
    ? normalizeAllowedPackages(row.qr_allowed_packages)
    : undefined;
  const parsedAudioPrefs = row.audio_prefs_json
    ? normalizeAudioPrefs(row.audio_prefs_json)
    : undefined;
  const parsedSelectedApps = row.selected_apps_json
    ? normalizeSelectedApps(row.selected_apps_json)
    : undefined;
  return {
    merchantId: row.merchant_id,
    businessName: row.business_name,
    businessCategory: row.business_category || '',
    ownerName: row.owner_name || '',
    businessAddress: row.business_address || '',
    vpa: row.vpa,
    merchantCode: row.merchant_code,
    language: row.language,
    onboardingStep: row.onboarding_step || 'WELCOME',
    onboardingCompleted: Boolean(row.onboarding_completed),
    pairingCode: row.pairing_code,
    pairingCodeExpiresAt: null,
    ownerPhone: row.owner_phone || null,
    hasOwnerPin: Boolean(row.owner_pin_hash),
    ...(row.raw_qr_uri ? { rawQrUri: row.raw_qr_uri } : {}),
    ...(row.linked_account_last4 ? { linkedAccountLast4: row.linked_account_last4 } : {}),
    ...(parsedPackages && parsedPackages.length > 0 ? { qrAllowedPackages: parsedPackages } : {}),
    ...(parsedAudioPrefs ? { audioPrefs: parsedAudioPrefs } : {}),
    ...(parsedSelectedApps ? { selectedApps: parsedSelectedApps } : {}),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapTransactionRow(row) {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    amount: Number(row.amount),
    currency: row.currency,
    payerName: row.payer_name,
    payerVpa: row.payer_vpa || '',
    appName: row.app_name,
    source: row.source,
    utr: row.utr,
    externalId: row.external_id || null,
    status: row.status,
    rawText: row.raw_text || '',
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class PostgresSoundboxStore {
  constructor(databaseUrl) {
    const needsSsl =
      databaseUrl.includes('sslmode=verify-full') ||
      databaseUrl.includes('sslmode=require');

    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 15,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      ssl: needsSsl ? { rejectUnauthorized: true } : undefined,
    });
    this._merchantWriteLocks = new Map();
  }

  _withMerchantWriteLock(merchantId, task) {
    const prev = this._merchantWriteLocks.get(merchantId) || Promise.resolve();
    const run = prev.catch(() => {}).then(task);
    const cleanup = run.finally(() => {
      if (this._merchantWriteLocks.get(merchantId) === cleanup) {
        this._merchantWriteLocks.delete(merchantId);
      }
    });
    this._merchantWriteLocks.set(merchantId, cleanup);
    return run;
  }

  async ping() {
    await this.pool.query('SELECT 1');
    return true;
  }

  async close() {
    await this.pool.end();
  }

  async migrate() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS merchants (
        merchant_id TEXT PRIMARY KEY,
        business_name TEXT NOT NULL,
        vpa TEXT NOT NULL,
        merchant_code TEXT NOT NULL DEFAULT '',
        language TEXT NOT NULL DEFAULT 'hi-IN',
        pairing_code TEXT NOT NULL,
        pairing_code_expires_at TIMESTAMPTZ,
        owner_pin_hash TEXT,
        owner_phone TEXT,
        raw_qr_uri TEXT,
        linked_account_last4 TEXT,
        qr_allowed_packages TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS owner_phone TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS raw_qr_uri TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS linked_account_last4 TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS qr_allowed_packages TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS business_category TEXT NOT NULL DEFAULT '';
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS owner_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS business_address TEXT NOT NULL DEFAULT '';
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS onboarding_step TEXT NOT NULL DEFAULT 'WELCOME';
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS audio_prefs_json TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS selected_apps_json TEXT;
      ALTER TABLE merchants ALTER COLUMN pairing_code_expires_at DROP NOT NULL;
      ALTER TABLE merchants ALTER COLUMN merchant_code SET DEFAULT '';

      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        merchant_id TEXT NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
        amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
        currency TEXT NOT NULL DEFAULT 'INR',
        payer_name TEXT NOT NULL DEFAULT 'Customer',
        payer_vpa TEXT NOT NULL DEFAULT '',
        app_name TEXT NOT NULL DEFAULT 'UPI',
        source TEXT NOT NULL DEFAULT 'webhook',
        utr TEXT NOT NULL,
        external_id TEXT,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        raw_text TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_merchant_utr
        ON transactions (merchant_id, utr);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_merchant_external
        ON transactions (merchant_id, external_id)
        WHERE external_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_tx_merchant_created_id
        ON transactions (merchant_id, created_at DESC, id DESC);

      CREATE TABLE IF NOT EXISTS devices (
        device_id TEXT PRIMARY KEY,
        merchant_id TEXT NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
        device_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'cashier',
        platform TEXT NOT NULL DEFAULT 'android',
        last_permission_status TEXT,
        last_permission_checked_at TIMESTAMPTZ,
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE devices ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'android';
      ALTER TABLE devices ADD COLUMN IF NOT EXISTS last_permission_status TEXT;
      ALTER TABLE devices ADD COLUMN IF NOT EXISTS last_permission_checked_at TIMESTAMPTZ;
      ALTER TABLE devices ADD COLUMN IF NOT EXISTS background_status TEXT;
      ALTER TABLE devices ADD COLUMN IF NOT EXISTS background_capabilities_json TEXT;

      CREATE TABLE IF NOT EXISTS push_tokens (
        id SERIAL PRIMARY KEY,
        merchant_id TEXT NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
        token TEXT NOT NULL,
        device_name TEXT NOT NULL DEFAULT 'Phone',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (merchant_id, token)
      );
    `);
  }

  async isPairingCodeTaken(code, excludeMerchantId = null) {
    const res = await this.pool.query(
      excludeMerchantId
        ? 'SELECT 1 FROM merchants WHERE pairing_code = $1 AND merchant_id <> $2 LIMIT 1'
        : 'SELECT 1 FROM merchants WHERE pairing_code = $1 LIMIT 1',
      excludeMerchantId ? [code, excludeMerchantId] : [code]
    );
    return Boolean(res.rows[0]);
  }

  async allocateFixedPairingCode(seed, excludeMerchantId = null) {
    for (let i = 0; i < 200; i += 1) {
      const candidate = deriveFixedPairingCode(seed, i);
      if (!(await this.isPairingCodeTaken(candidate, excludeMerchantId))) {
        return candidate;
      }
    }
    return this.allocateRandomFixedPairingCode(excludeMerchantId);
  }

  async allocateRandomFixedPairingCode(excludeMerchantId = null) {
    for (let i = 0; i < 200; i += 1) {
      const candidate = generateRandomPairingCode();
      if (!(await this.isPairingCodeTaken(candidate, excludeMerchantId))) {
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
    const existing = await this.pool.query(
      'SELECT * FROM merchants WHERE merchant_id = $1',
      [id]
    );
    if (existing.rows[0]) {
      return mapMerchantRow(existing.rows[0]);
    }

    const pairingCode = await this.allocateFixedPairingCode(id, id);
    const businessName = deriveDefaultBusinessName(id);
    const vpa = '';
    const language = 'en-IN';

    const inserted = await this.pool.query(
      `INSERT INTO merchants (
        merchant_id, business_name, vpa, merchant_code, language, pairing_code, pairing_code_expires_at
      ) VALUES ($1, $2, $3, '', $4, $5, NULL)
      ON CONFLICT (merchant_id) DO UPDATE SET updated_at = merchants.updated_at
      RETURNING *`,
      [id, businessName, vpa, language, pairingCode]
    );
    return mapMerchantRow(inserted.rows[0]);
  }

  async getMerchantAuthRecord(merchantId) {
    const res = await this.pool.query(
      'SELECT * FROM merchants WHERE merchant_id = $1',
      [merchantId]
    );
    return res.rows[0] || null;
  }

  async updateMerchant(merchantId, updates = {}) {
    const existing = await this.getOrCreateMerchant(merchantId);

    const fields = [];
    const values = [];
    let idx = 1;

    if (typeof updates.businessName === 'string' && updates.businessName.trim()) {
      fields.push(`business_name = $${idx++}`);
      values.push(updates.businessName.trim());
    } else if (updates.clearPlaceholderBusinessName) {
      fields.push(`business_name = $${idx++}`);
      values.push('');
    }
    if (typeof updates.vpa === 'string' && updates.vpa.trim()) {
      fields.push(`vpa = $${idx++}`);
      values.push(updates.vpa.trim());
    }
    if (typeof updates.merchantCode === 'string' && updates.merchantCode.trim()) {
      fields.push(`merchant_code = $${idx++}`);
      values.push(updates.merchantCode.trim());
    }
    if (typeof updates.language === 'string' && updates.language.trim()) {
      fields.push(`language = $${idx++}`);
      values.push(updates.language.trim());
    }
    if (updates.businessCategory !== undefined) {
      fields.push(`business_category = $${idx++}`);
      values.push(String(updates.businessCategory || '').trim());
    }
    if (updates.ownerName !== undefined) {
      fields.push(`owner_name = $${idx++}`);
      values.push(String(updates.ownerName || '').trim());
    }
    if (updates.businessAddress !== undefined) {
      fields.push(`business_address = $${idx++}`);
      values.push(String(updates.businessAddress || '').trim());
    }
    if (updates.onboardingStep !== undefined) {
      const normalizedStep = normalizeOnboardingStep(updates.onboardingStep);
      if (normalizedStep) {
        fields.push(`onboarding_step = $${idx++}`);
        values.push(normalizedStep);
      }
    }
    if (updates.onboardingCompleted !== undefined) {
      if (updates.onboardingCompleted === true) {
        const effectiveName = String(
          (typeof updates.businessName === 'string' && updates.businessName.trim())
            ? updates.businessName
            : existing.businessName || ''
        ).trim();
        if (!effectiveName || effectiveName === 'Soundbox Shop' || effectiveName.startsWith('mob_')) {
          const err = new Error('Business name is required before completing onboarding');
          err.statusCode = 400;
          throw err;
        }
        fields.push(`onboarding_completed = $${idx++}`);
        values.push(true);
        fields.push(`onboarding_step = $${idx++}`);
        values.push('COMPLETED');
      } else {
        fields.push(`onboarding_completed = $${idx++}`);
        values.push(false);
      }
    }
    if (updates.audioPrefs !== undefined) {
      const cleanAudio = normalizeAudioPrefs(updates.audioPrefs);
      if (cleanAudio) {
        const mergedAudio = { ...(existing.audioPrefs || {}), ...cleanAudio };
        fields.push(`audio_prefs_json = $${idx++}`);
        values.push(JSON.stringify(mergedAudio));
      }
    }
    if (updates.selectedApps !== undefined) {
      const cleanApps = normalizeSelectedApps(updates.selectedApps);
      if (cleanApps) {
        fields.push(`selected_apps_json = $${idx++}`);
        values.push(JSON.stringify(cleanApps));
      }
    }
    if (updates.rawQrUri !== undefined) {
      const cleanRawQr = String(updates.rawQrUri || '').trim();
      fields.push(`raw_qr_uri = $${idx++}`);
      values.push(cleanRawQr || null);
    }
    if (updates.linkedAccountLast4 !== undefined) {
      const cleanLast4 = normalizeAccountLast4(updates.linkedAccountLast4);
      fields.push(`linked_account_last4 = $${idx++}`);
      values.push(cleanLast4 || null);
    }
    if (updates.qrAllowedPackages !== undefined) {
      const cleanPkgs = normalizeAllowedPackages(updates.qrAllowedPackages);
      fields.push(`qr_allowed_packages = $${idx++}`);
      values.push(cleanPkgs && cleanPkgs.length > 0 ? JSON.stringify(cleanPkgs) : null);
    }
    if (typeof updates.ownerPinHash === 'string' && updates.ownerPinHash) {
      fields.push(`owner_pin_hash = $${idx++}`);
      values.push(updates.ownerPinHash);
    }
    if (typeof updates.ownerPhone === 'string' && updates.ownerPhone.trim()) {
      fields.push(`owner_phone = $${idx++}`);
      values.push(updates.ownerPhone.trim());
    }
    if (updates.pairingCode !== undefined && String(updates.pairingCode).trim() !== '') {
      const customCode = parseValidCustomPairingCode(updates.pairingCode);
      if (await this.isPairingCodeTaken(customCode, merchantId)) {
        const err = new Error('This pairing code is already used by another shop');
        err.statusCode = 409;
        throw err;
      }
      fields.push(`pairing_code = $${idx++}`);
      values.push(customCode);
      fields.push(`pairing_code_expires_at = NULL`);
    } else if (updates.regeneratePairingCode) {
      const nextCode = await this.allocateRandomFixedPairingCode(merchantId);
      fields.push(`pairing_code = $${idx++}`);
      values.push(nextCode);
      fields.push(`pairing_code_expires_at = NULL`);
    }

    fields.push(`updated_at = NOW()`);
    values.push(merchantId);

    const res = await this.pool.query(
      `UPDATE merchants SET ${fields.join(', ')} WHERE merchant_id = $${idx} RETURNING *`,
      values
    );
    return mapMerchantRow(res.rows[0]);
  }

  async findMerchantByOwnerPhone(ownerPhone) {
    const clean = String(ownerPhone || '').trim();
    if (!clean) return null;
    const res = await this.pool.query(
      `SELECT * FROM merchants WHERE owner_phone = $1 ORDER BY updated_at DESC LIMIT 1`,
      [clean]
    );
    return mapMerchantRow(res.rows[0]);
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
    const updated = await this.updateMerchant(targetId, {
      ownerPhone: cleanPhone,
      businessName: businessName || undefined,
      clearPlaceholderBusinessName: !businessName && isFreshPlaceholder,
      ownerName: ownerName || undefined,
      onboardingStep: current.onboardingCompleted ? 'COMPLETED' : 'BUSINESS_PROFILE',
    });
    return { merchant: updated, created: true };
  }

  async findMerchantByPairingCode(pairingCode) {
    const code = normalizePairingCodeInput(pairingCode);
    if (!code) return null;
    const res = await this.pool.query(
      `SELECT * FROM merchants
       WHERE pairing_code = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [code]
    );
    return mapMerchantRow(res.rows[0]);
  }

  async findMerchantByVpa(vpa) {
    const clean = normalizeVpa(vpa);
    if (!clean || !clean.includes('@')) return null;
    const derivedId = deriveQrMerchantId(clean);
    const direct = await this.pool.query(
      'SELECT * FROM merchants WHERE merchant_id = $1 LIMIT 1',
      [derivedId]
    );
    if (direct.rows[0]) {
      return mapMerchantRow(direct.rows[0]);
    }
    const byVpa = await this.pool.query(
      `SELECT * FROM merchants
       WHERE LOWER(TRIM(vpa)) = $1
       ORDER BY created_at ASC
       LIMIT 1`,
      [clean]
    );
    return mapMerchantRow(byVpa.rows[0]);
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
      if (await this.isPairingCodeTaken(fixedCode, merchantId)) {
        const err = new Error('This pairing code is already used by another shop');
        err.statusCode = 409;
        throw err;
      }
    } else {
      fixedCode = await this.allocateFixedPairingCode(clean, merchantId);
    }

    const cleanRawQr = rawQrUri !== undefined ? String(rawQrUri || '').trim() || null : null;
    const cleanLast4 = normalizeAccountLast4(linkedAccountLast4) || null;
    const cleanPkgs = normalizeAllowedPackages(qrAllowedPackages);
    const pkgsJson = cleanPkgs && cleanPkgs.length > 0 ? JSON.stringify(cleanPkgs) : null;

    const inserted = await this.pool.query(
      `INSERT INTO merchants (
        merchant_id, business_name, vpa, merchant_code, language,
        pairing_code, pairing_code_expires_at, owner_pin_hash,
        raw_qr_uri, linked_account_last4, qr_allowed_packages
      ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9, $10)
      ON CONFLICT (merchant_id) DO UPDATE SET updated_at = merchants.updated_at
      RETURNING *`,
      [
        merchantId,
        String(businessName || '').trim() || deriveDefaultBusinessName(vpa),
        String(vpa).trim(),
        String(merchantCode || '').trim(),
        String(language || 'hi-IN').trim() || 'hi-IN',
        fixedCode,
        ownerPinHash || null,
        cleanRawQr,
        cleanLast4,
        pkgsJson,
      ]
    );
    return { merchant: mapMerchantRow(inserted.rows[0]), created: true };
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

    const roundedAmount = Math.round(amount * 100) / 100;
    const externalId = input.externalId ? String(input.externalId) : null;
    const utr = input.utr
      ? String(input.utr)
      : `UTR${Date.now().toString().slice(-10)}${crypto.randomInt(10, 99)}`;

    return this._withMerchantWriteLock(merchantId, async () => {
      const dup = await this.pool.query(
        `SELECT * FROM transactions
         WHERE merchant_id = $1
           AND (utr = $2 OR ($3::text IS NOT NULL AND external_id = $3))
         LIMIT 1`,
        [merchantId, utr, externalId]
      );

      if (dup.rows[0]) {
        return { transaction: mapTransactionRow(dup.rows[0]), isDuplicate: true };
      }

      const recentRes = await this.pool.query(
        `SELECT * FROM transactions
         WHERE merchant_id = $1
           AND created_at >= NOW() - INTERVAL '90 seconds'
         ORDER BY created_at DESC, id DESC
         LIMIT 25`,
        [merchantId]
      );
      const nearDup = findNearDuplicateTransaction(
        recentRes.rows.map(mapTransactionRow),
        {
          amount: roundedAmount,
          utr,
          externalId,
          source: input.source || 'webhook',
          appName: input.appName || 'UPI',
          payerName: input.payerName || 'Customer',
          rawText: input.rawText || '',
          createdAt: input.createdAt,
        }
      );
      if (nearDup) {
        return { transaction: nearDup, isDuplicate: true };
      }

      const id = `tx_${crypto.randomUUID()}`;
      const createdAt = input.createdAt ? new Date(input.createdAt) : new Date();

      const inserted = await this.pool.query(
        `INSERT INTO transactions (
          id, merchant_id, amount, currency, payer_name, payer_vpa, app_name,
          source, utr, external_id, status, raw_text, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SUCCESS',$11,$12)
        ON CONFLICT DO NOTHING
        RETURNING *`,
        [
          id,
          merchantId,
          roundedAmount,
          input.currency || 'INR',
          input.payerName || 'Customer',
          input.payerVpa || '',
          input.appName || 'UPI',
          input.source || 'webhook',
          utr,
          externalId,
          input.rawText || '',
          createdAt,
        ]
      );

      if (!inserted.rows[0]) {
        const existing = await this.pool.query(
          `SELECT * FROM transactions WHERE merchant_id = $1 AND utr = $2 LIMIT 1`,
          [merchantId, utr]
        );
        return { transaction: mapTransactionRow(existing.rows[0]), isDuplicate: true };
      }

      return { transaction: mapTransactionRow(inserted.rows[0]), isDuplicate: false };
    });
  }

  async getTransactions(
    merchantId,
    { limit = 50, cursor = null, appName, from, to, search } = {}
  ) {
    if (!String(merchantId || '').trim()) {
      throw new Error('merchantId is required');
    }
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
    const conditions = ['merchant_id = $1'];
    const params = [merchantId];
    let idx = 2;

    if (appName && appName !== 'ALL') {
      conditions.push(`LOWER(app_name) = LOWER($${idx++})`);
      params.push(appName);
    }
    if (from) {
      conditions.push(`created_at >= $${idx++}`);
      params.push(new Date(from));
    }
    if (to) {
      conditions.push(`created_at <= $${idx++}`);
      params.push(new Date(to));
    }
    if (search && String(search).trim()) {
      const q = `%${String(search).trim()}%`;
      conditions.push(
        `(payer_name ILIKE $${idx} OR utr ILIKE $${idx} OR app_name ILIKE $${idx} OR CAST(amount AS TEXT) ILIKE $${idx})`
      );
      params.push(q);
      idx += 1;
    }
    if (cursor && cursor.includes('|')) {
      const [cursorTs, cursorId] = cursor.split('|');
      conditions.push(`(created_at, id) < ($${idx++}, $${idx++})`);
      params.push(new Date(cursorTs), cursorId);
    }

    params.push(safeLimit + 1);

    const res = await this.pool.query(
      `SELECT * FROM transactions
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT $${idx}`,
      params
    );

    const hasMore = res.rows.length > safeLimit;
    const rows = hasMore ? res.rows.slice(0, safeLimit) : res.rows;
    const transactions = rows.map(mapTransactionRow);
    const last = transactions[transactions.length - 1];
    const nextCursor = hasMore && last ? `${last.createdAt}|${last.id}` : null;

    return { transactions, nextCursor };
  }

  async exportTransactionsCsv(merchantId, opts = {}) {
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

  async getDailySummary(merchantId, now = new Date()) {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const [totalsRes, byAppRes, latestRes] = await Promise.all([
      this.pool.query(
        `SELECT
           COALESCE(SUM(CASE WHEN created_at >= $2 THEN amount ELSE 0 END), 0) AS today_total,
           COUNT(CASE WHEN created_at >= $2 THEN 1 END)::int AS today_count,
           COALESCE(SUM(amount), 0) AS all_time_total,
           COUNT(*)::int AS all_time_count
         FROM transactions
         WHERE merchant_id = $1`,
        [merchantId, startOfDay]
      ),
      this.pool.query(
        `SELECT app_name, COALESCE(SUM(amount), 0) AS total
         FROM transactions
         WHERE merchant_id = $1 AND created_at >= $2
         GROUP BY app_name`,
        [merchantId, startOfDay]
      ),
      this.pool.query(
        `SELECT * FROM transactions
         WHERE merchant_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [merchantId]
      ),
    ]);

    const t = totalsRes.rows[0];
    const byApp = {};
    for (const row of byAppRes.rows) {
      byApp[row.app_name] = Number(row.total);
    }

    return {
      todayTotal: Number(t.today_total),
      todayCount: t.today_count,
      allTimeTotal: Number(t.all_time_total),
      allTimeCount: t.all_time_count,
      byApp,
      latestTransaction: latestRes.rows[0] ? mapTransactionRow(latestRes.rows[0]) : null,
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
    const cleanPerm =
      permissionStatus !== undefined
        ? normalizePermissionTelemetryStatus(permissionStatus)
        : null;
    const cleanBg =
      backgroundStatus !== undefined
        ? normalizeBackgroundStatus(backgroundStatus)
        : null;
    const cleanCaps = normalizeBackgroundCapabilities(backgroundCapabilities);
    const capsJson = cleanCaps ? JSON.stringify(cleanCaps) : null;
    const res = await this.pool.query(
      `INSERT INTO devices (
         device_id, merchant_id, device_name, role, platform,
         last_permission_status, last_permission_checked_at,
         background_status, background_capabilities_json, revoked, last_seen_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         CASE WHEN $6 IS NOT NULL THEN NOW() ELSE NULL END,
         $7, $8, FALSE, NOW()
       )
       ON CONFLICT (device_id) DO UPDATE SET
         device_name = EXCLUDED.device_name,
         role = EXCLUDED.role,
         platform = EXCLUDED.platform,
         last_permission_status = COALESCE(EXCLUDED.last_permission_status, devices.last_permission_status),
         last_permission_checked_at = CASE
           WHEN EXCLUDED.last_permission_status IS NOT NULL THEN NOW()
           ELSE devices.last_permission_checked_at
         END,
         background_status = COALESCE(EXCLUDED.background_status, devices.background_status),
         background_capabilities_json = COALESCE(EXCLUDED.background_capabilities_json, devices.background_capabilities_json),
         last_seen_at = NOW()
       RETURNING *`,
      [id, merchantId, deviceName || 'Phone', role, platform || 'android', cleanPerm, cleanBg, capsJson]
    );
    const row = res.rows[0];
    return {
      deviceId: row.device_id,
      merchantId: row.merchant_id,
      deviceName: row.device_name,
      role: row.role,
      platform: row.platform || 'android',
      revoked: row.revoked,
      lastPermissionStatus: row.last_permission_status || null,
      lastPermissionCheckedAt: row.last_permission_checked_at
        ? new Date(row.last_permission_checked_at).toISOString()
        : null,
      backgroundStatus: row.background_status || null,
      backgroundCapabilities: row.background_capabilities_json
        ? normalizeBackgroundCapabilities(row.background_capabilities_json) || null
        : null,
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
    };
  }

  async updateDeviceTelemetry(
    merchantId,
    deviceId,
    { platform, permissionStatus, backgroundStatus, backgroundCapabilities, deviceName } = {}
  ) {
    const fields = ['last_seen_at = NOW()'];
    const values = [];
    let idx = 1;
    if (typeof deviceName === 'string' && deviceName.trim()) {
      fields.push(`device_name = $${idx++}`);
      values.push(deviceName.trim());
    }
    if (typeof platform === 'string' && platform.trim()) {
      fields.push(`platform = $${idx++}`);
      values.push(platform.trim().toLowerCase());
    }
    if (permissionStatus !== undefined) {
      fields.push(`last_permission_status = $${idx++}`);
      values.push(normalizePermissionTelemetryStatus(permissionStatus));
      fields.push(`last_permission_checked_at = NOW()`);
    }
    if (backgroundStatus !== undefined) {
      fields.push(`background_status = $${idx++}`);
      values.push(normalizeBackgroundStatus(backgroundStatus));
    }
    if (backgroundCapabilities !== undefined) {
      const normalizedCaps = normalizeBackgroundCapabilities(backgroundCapabilities);
      fields.push(`background_capabilities_json = $${idx++}`);
      values.push(normalizedCaps ? JSON.stringify(normalizedCaps) : null);
    }
    values.push(merchantId, deviceId);
    const res = await this.pool.query(
      `UPDATE devices SET ${fields.join(', ')}
       WHERE merchant_id = $${idx++} AND device_id = $${idx}
       RETURNING *`,
      values
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      deviceId: row.device_id,
      merchantId: row.merchant_id,
      deviceName: row.device_name,
      role: row.role,
      platform: row.platform || 'android',
      revoked: row.revoked,
      lastPermissionStatus: row.last_permission_status || null,
      lastPermissionCheckedAt: row.last_permission_checked_at
        ? new Date(row.last_permission_checked_at).toISOString()
        : null,
      backgroundStatus: row.background_status || null,
      backgroundCapabilities: row.background_capabilities_json
        ? normalizeBackgroundCapabilities(row.background_capabilities_json) || null
        : null,
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
    };
  }

  async listDevices(merchantId) {
    const res = await this.pool.query(
      `SELECT * FROM devices WHERE merchant_id = $1 ORDER BY last_seen_at DESC`,
      [merchantId]
    );
    return res.rows.map((row) => ({
      deviceId: row.device_id,
      merchantId: row.merchant_id,
      deviceName: row.device_name,
      role: row.role,
      platform: row.platform || 'android',
      revoked: row.revoked,
      lastPermissionStatus: row.last_permission_status || null,
      lastPermissionCheckedAt: row.last_permission_checked_at
        ? new Date(row.last_permission_checked_at).toISOString()
        : null,
      backgroundStatus: row.background_status || null,
      backgroundCapabilities: row.background_capabilities_json
        ? normalizeBackgroundCapabilities(row.background_capabilities_json) || null
        : null,
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
    }));
  }

  async revokeDevice(merchantId, deviceId) {
    const res = await this.pool.query(
      `UPDATE devices SET revoked = TRUE
       WHERE merchant_id = $1 AND device_id = $2
       RETURNING *`,
      [merchantId, deviceId]
    );
    return Boolean(res.rows[0]);
  }

  async isDeviceRevoked(deviceId) {
    if (!deviceId) return false;
    const res = await this.pool.query(
      'SELECT revoked FROM devices WHERE device_id = $1',
      [deviceId]
    );
    return Boolean(res.rows[0]?.revoked);
  }

  async registerPushToken(merchantId, token, deviceName = 'Phone') {
    if (!token) return;
    await this.getOrCreateMerchant(merchantId);
    await this.pool.query(
      `INSERT INTO push_tokens (merchant_id, token, device_name, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (merchant_id, token) DO UPDATE SET
         device_name = EXCLUDED.device_name,
         updated_at = NOW()`,
      [merchantId, token, deviceName]
    );
  }

  async getPushTokens(merchantId) {
    const res = await this.pool.query(
      'SELECT token, device_name, updated_at FROM push_tokens WHERE merchant_id = $1',
      [merchantId]
    );
    return res.rows.map((r) => ({
      token: r.token,
      deviceName: r.device_name,
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }
}
