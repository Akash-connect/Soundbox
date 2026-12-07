import crypto from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;

const DEFAULT_MERCHANT_ID = 'demo-merchant';
const PAIRING_TTL_MS = 15 * 60 * 1000;

function generatePairingCode() {
  return String(crypto.randomInt(100000, 999999));
}

function normalizeVpa(vpa) {
  return String(vpa || '').trim().toLowerCase();
}

function deriveQrMerchantId(vpa) {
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

function mapMerchantRow(row) {
  if (!row) return null;
  return {
    merchantId: row.merchant_id,
    businessName: row.business_name,
    vpa: row.vpa,
    merchantCode: row.merchant_code,
    language: row.language,
    pairingCode: row.pairing_code,
    pairingCodeExpiresAt: row.pairing_code_expires_at
      ? new Date(row.pairing_code_expires_at).toISOString()
      : null,
    ownerPhone: row.owner_phone || null,
    hasOwnerPin: Boolean(row.owner_pin_hash),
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
        merchant_code TEXT NOT NULL DEFAULT '5411',
        language TEXT NOT NULL DEFAULT 'hi-IN',
        pairing_code TEXT NOT NULL,
        pairing_code_expires_at TIMESTAMPTZ NOT NULL,
        owner_pin_hash TEXT,
        owner_phone TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS owner_phone TEXT;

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
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS push_tokens (
        id SERIAL PRIMARY KEY,
        merchant_id TEXT NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
        token TEXT NOT NULL,
        device_name TEXT NOT NULL DEFAULT 'Phone',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (merchant_id, token)
      );
    `);

    await this.getOrCreateMerchant(DEFAULT_MERCHANT_ID);
  }

  async getOrCreateMerchant(merchantId = DEFAULT_MERCHANT_ID) {
    const id = String(merchantId || DEFAULT_MERCHANT_ID).trim();
    const existing = await this.pool.query(
      'SELECT * FROM merchants WHERE merchant_id = $1',
      [id]
    );
    if (existing.rows[0]) {
      return mapMerchantRow(existing.rows[0]);
    }

    const pairingCode = id === DEFAULT_MERCHANT_ID ? '482910' : generatePairingCode();
    const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
    const businessName =
      id === DEFAULT_MERCHANT_ID ? 'Sri Lakshmi General Store' : 'My Soundbox Store';
    const vpa = id === DEFAULT_MERCHANT_ID ? 'lakshmistore@ybl' : `${id}@ybl`;
    const language = id === DEFAULT_MERCHANT_ID ? 'hi-IN' : 'en-IN';

    const inserted = await this.pool.query(
      `INSERT INTO merchants (
        merchant_id, business_name, vpa, merchant_code, language, pairing_code, pairing_code_expires_at
      ) VALUES ($1, $2, $3, '5411', $4, $5, $6)
      ON CONFLICT (merchant_id) DO UPDATE SET updated_at = merchants.updated_at
      RETURNING *`,
      [id, businessName, vpa, language, pairingCode, expiresAt]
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
    await this.getOrCreateMerchant(merchantId);

    const fields = [];
    const values = [];
    let idx = 1;

    if (typeof updates.businessName === 'string' && updates.businessName.trim()) {
      fields.push(`business_name = $${idx++}`);
      values.push(updates.businessName.trim());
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
    if (typeof updates.ownerPinHash === 'string' && updates.ownerPinHash) {
      fields.push(`owner_pin_hash = $${idx++}`);
      values.push(updates.ownerPinHash);
    }
    if (typeof updates.ownerPhone === 'string' && updates.ownerPhone.trim()) {
      fields.push(`owner_phone = $${idx++}`);
      values.push(updates.ownerPhone.trim());
    }
    if (updates.regeneratePairingCode) {
      fields.push(`pairing_code = $${idx++}`);
      values.push(generatePairingCode());
      fields.push(`pairing_code_expires_at = $${idx++}`);
      values.push(new Date(Date.now() + PAIRING_TTL_MS));
    }

    fields.push(`updated_at = NOW()`);
    values.push(merchantId);

    const res = await this.pool.query(
      `UPDATE merchants SET ${fields.join(', ')} WHERE merchant_id = $${idx} RETURNING *`,
      values
    );
    return mapMerchantRow(res.rows[0]);
  }

  async findMerchantByPairingCode(pairingCode) {
    const code = String(pairingCode || '').trim();
    if (!code) return null;
    const res = await this.pool.query(
      `SELECT * FROM merchants
       WHERE pairing_code = $1
         AND pairing_code_expires_at > NOW()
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
       WHERE LOWER(TRIM(vpa)) = $1 AND merchant_id <> $2
       ORDER BY created_at ASC
       LIMIT 1`,
      [clean, DEFAULT_MERCHANT_ID]
    );
    return mapMerchantRow(byVpa.rows[0]);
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
    const inserted = await this.pool.query(
      `INSERT INTO merchants (
        merchant_id, business_name, vpa, merchant_code, language, pairing_code, pairing_code_expires_at, owner_pin_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (merchant_id) DO UPDATE SET updated_at = merchants.updated_at
      RETURNING *`,
      [
        merchantId,
        String(businessName || '').trim() || 'My Soundbox Store',
        String(vpa).trim(),
        String(merchantCode || '5411').trim() || '5411',
        String(language || 'hi-IN').trim() || 'hi-IN',
        generatePairingCode(),
        new Date(Date.now() + PAIRING_TTL_MS),
        ownerPinHash || null,
      ]
    );
    return { merchant: mapMerchantRow(inserted.rows[0]), created: true };
  }

  async addTransaction(input) {
    const merchantId = input.merchantId || DEFAULT_MERCHANT_ID;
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
  }

  async getTransactions(
    merchantId = DEFAULT_MERCHANT_ID,
    { limit = 50, cursor = null, appName, from, to, search } = {}
  ) {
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

  async registerDevice({ deviceId, merchantId, deviceName, role = 'cashier' }) {
    const id = deviceId || `dev_${crypto.randomUUID()}`;
    const res = await this.pool.query(
      `INSERT INTO devices (device_id, merchant_id, device_name, role, revoked, last_seen_at)
       VALUES ($1, $2, $3, $4, FALSE, NOW())
       ON CONFLICT (device_id) DO UPDATE SET
         device_name = EXCLUDED.device_name,
         role = EXCLUDED.role,
         last_seen_at = NOW()
       RETURNING *`,
      [id, merchantId, deviceName || 'Phone', role]
    );
    const row = res.rows[0];
    return {
      deviceId: row.device_id,
      merchantId: row.merchant_id,
      deviceName: row.device_name,
      role: row.role,
      revoked: row.revoked,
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
      revoked: row.revoked,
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
