import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import pg from 'pg';

dns.setDefaultResultOrder?.('ipv4first');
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

const { Pool } = pg;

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

function mapMerchantRow(row) {
  if (!row) return null;
  const parsedPackages = row.qr_allowed_packages
    ? normalizeAllowedPackages(row.qr_allowed_packages)
    : undefined;
  return {
    merchantId: row.merchant_id,
    businessName: row.business_name,
    vpa: row.vpa,
    merchantCode: row.merchant_code,
    language: row.language,
    pairingCode: row.pairing_code,
    pairingCodeExpiresAt: null,
    ownerPhone: row.owner_phone || null,
    hasOwnerPin: Boolean(row.owner_pin_hash),
    ...(row.raw_qr_uri ? { rawQrUri: row.raw_qr_uri } : {}),
    ...(row.linked_account_last4 ? { linkedAccountLast4: row.linked_account_last4 } : {}),
    ...(parsedPackages && parsedPackages.length > 0 ? { qrAllowedPackages: parsedPackages } : {}),
    ...(row.branch_note ? { branchNote: row.branch_note } : {}),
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
    ...(row.branch_note ? { branchNote: row.branch_note } : {}),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function ipv4FirstLookup(hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const opts = typeof options === 'number' ? { family: options } : { ...(options || {}) };
  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) {
      return callback(err);
    }
    const list = Array.isArray(addresses) ? addresses : [];
    if (list.length === 0) {
      const notFound = new Error(`getaddrinfo ENOTFOUND ${hostname}`);
      notFound.code = 'ENOTFOUND';
      return callback(notFound);
    }
    // Prefer IPv4 records when present so IPv6-disabled hosts (e.g. Render) never fail with ENETUNREACH.
    const ipv4 = opts.family === 6 ? [] : list.filter((entry) => entry.family === 4);
    const candidates = ipv4.length > 0 ? ipv4 : list;
    if (opts.all) {
      return callback(null, candidates);
    }
    return callback(null, candidates[0].address, candidates[0].family);
  });
}

function createIpv4PreferredSocket() {
  const socket = new net.Socket();
  const originalConnect = socket.connect.bind(socket);
  socket.connect = (portOrOptions, hostOrCb, cb) => {
    if (typeof portOrOptions === 'object' && portOrOptions !== null) {
      const opts = { ...portOrOptions };
      if (typeof opts.host === 'string' && net.isIP(opts.host) === 0 && !opts.lookup) {
        opts.lookup = ipv4FirstLookup;
      }
      return typeof hostOrCb === 'function'
        ? originalConnect(opts, hostOrCb)
        : originalConnect(opts);
    }
    if (typeof hostOrCb === 'string' && net.isIP(hostOrCb) === 0) {
      const opts = {
        port: portOrOptions,
        host: hostOrCb,
        lookup: ipv4FirstLookup,
      };
      return typeof cb === 'function' ? originalConnect(opts, cb) : originalConnect(opts);
    }
    return originalConnect(portOrOptions, hostOrCb, cb);
  };
  return socket;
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
      stream: createIpv4PreferredSocket,
    });
    this._merchantWriteLocks = new Map();
  }

  _withMerchantWriteLock(merchantId, task) {
    const prev = this._merchantWriteLocks.get(merchantId) || Promise.resolve();
    const run = prev.catch(() => { }).then(task);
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
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS owner_password_hash TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS raw_qr_uri TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS linked_account_last4 TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS qr_allowed_packages TEXT;
      ALTER TABLE merchants ADD COLUMN IF NOT EXISTS branch_note TEXT NOT NULL DEFAULT '';
      ALTER TABLE merchants ALTER COLUMN pairing_code_expires_at DROP NOT NULL;
      ALTER TABLE merchants ALTER COLUMN merchant_code SET DEFAULT '';

      CREATE INDEX IF NOT EXISTS idx_merchants_owner_phone
        ON merchants (owner_phone);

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
        branch_note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE transactions ADD COLUMN IF NOT EXISTS branch_note TEXT NOT NULL DEFAULT '';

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
        cashier_phone TEXT,
        installation_id TEXT,
        hide_totals BOOLEAN NOT NULL DEFAULT FALSE,
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE devices ADD COLUMN IF NOT EXISTS cashier_phone TEXT;
      ALTER TABLE devices ADD COLUMN IF NOT EXISTS installation_id TEXT;
      ALTER TABLE devices ADD COLUMN IF NOT EXISTS hide_totals BOOLEAN NOT NULL DEFAULT FALSE;

      CREATE INDEX IF NOT EXISTS idx_devices_merchant_install
        ON devices (merchant_id, installation_id)
        WHERE installation_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS push_tokens (
        id SERIAL PRIMARY KEY,
        merchant_id TEXT NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
        token TEXT NOT NULL,
        device_name TEXT NOT NULL DEFAULT 'Phone',
        device_id TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (merchant_id, token)
      );

      ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS device_id TEXT;
      CREATE INDEX IF NOT EXISTS idx_push_tokens_device_id
        ON push_tokens (device_id)
        WHERE device_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS merchant_subscriptions (
        merchant_id TEXT PRIMARY KEY REFERENCES merchants(merchant_id) ON DELETE CASCADE,
        plan_id TEXT NOT NULL DEFAULT 'trial',
        status TEXT NOT NULL DEFAULT 'trial',
        billing_mode TEXT NOT NULL DEFAULT 'autopay',
        preferred_method TEXT NOT NULL DEFAULT 'any',
        autopay_app_id TEXT NOT NULL DEFAULT 'paytm',
        gateway TEXT NOT NULL DEFAULT 'razorpay',
        gateway_subscription_id TEXT,
        gateway_order_id TEXT,
        gateway_payment_id TEXT,
        mandate_status TEXT NOT NULL DEFAULT 'pending',
        max_amount INTEGER NOT NULL DEFAULT 79,
        trial_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days',
        current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        current_period_end TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days',
        auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
        reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        cancelled_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE merchant_subscriptions
        ALTER COLUMN trial_ends_at SET DEFAULT NOW() + INTERVAL '7 days';
      ALTER TABLE merchant_subscriptions
        ALTER COLUMN current_period_end SET DEFAULT NOW() + INTERVAL '7 days';

      CREATE INDEX IF NOT EXISTS idx_merchant_subs_gw_sub
        ON merchant_subscriptions (gateway_subscription_id)
        WHERE gateway_subscription_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS subscription_invoices (
        id TEXT PRIMARY KEY,
        merchant_id TEXT NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
        external_payment_id TEXT,
        title TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        amount INTEGER NOT NULL DEFAULT 0,
        credit_applied INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PAID',
        payment_method TEXT NOT NULL DEFAULT 'Razorpay',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_inv_ext_pay
        ON subscription_invoices (merchant_id, external_payment_id)
        WHERE external_payment_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS account_deletion_requests (
        id TEXT PRIMARY KEY,
        phone TEXT NOT NULL,
        vpa TEXT,
        scope TEXT NOT NULL,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      -- Purge legacy hardcoded demo merchant after all dependent tables exist
      DELETE FROM merchants m
      WHERE m.merchant_id = 'demo-merchant'
        AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.merchant_id = m.merchant_id)
        AND NOT EXISTS (SELECT 1 FROM subscription_invoices si WHERE si.merchant_id = m.merchant_id);

      -- Deduplicate historical duplicate devices keeping newest row per unique device identity
      DELETE FROM devices
      WHERE device_id NOT IN (
        SELECT DISTINCT ON (
          merchant_id,
          revoked,
          role,
          COALESCE(
            NULLIF(TRIM(installation_id), ''),
            NULLIF(LOWER(TRIM(cashier_phone)), ''),
            LOWER(TRIM(device_name))
          )
        )
          device_id
        FROM devices
        ORDER BY
          merchant_id,
          revoked,
          role,
          COALESCE(
            NULLIF(TRIM(installation_id), ''),
            NULLIF(LOWER(TRIM(cashier_phone)), ''),
            LOWER(TRIM(device_name))
          ),
          last_seen_at DESC,
          created_at DESC
      );
    `);

    const legacyLocalRes = await this.pool.query(
      `SELECT * FROM merchants WHERE merchant_id LIKE 'local_%' AND vpa LIKE '%@%'`
    );
    for (const legacyRow of legacyLocalRes.rows) {
      const oldId = legacyRow.merchant_id;
      const newId = deriveQrMerchantId(legacyRow.vpa);
      if (!newId || newId === oldId) continue;

      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const existsCanonical = await client.query(
          'SELECT 1 FROM merchants WHERE merchant_id = $1 LIMIT 1',
          [newId]
        );
        if (!existsCanonical.rows[0]) {
          await client.query(
            `INSERT INTO merchants (
              merchant_id, business_name, vpa, merchant_code, language,
              pairing_code, pairing_code_expires_at, owner_pin_hash,
              owner_phone, owner_password_hash, raw_qr_uri,
              linked_account_last4, qr_allowed_packages, branch_note, created_at, updated_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [
              newId,
              legacyRow.business_name,
              legacyRow.vpa,
              legacyRow.merchant_code,
              legacyRow.language,
              legacyRow.pairing_code,
              legacyRow.pairing_code_expires_at,
              legacyRow.owner_pin_hash,
              legacyRow.owner_phone,
              legacyRow.owner_password_hash,
              legacyRow.raw_qr_uri,
              legacyRow.linked_account_last4,
              legacyRow.qr_allowed_packages,
              legacyRow.branch_note || '',
              legacyRow.created_at,
              legacyRow.updated_at,
            ]
          );
        }
        await client.query(
          `UPDATE transactions
              SET merchant_id = $1
            WHERE merchant_id = $2
              AND utr NOT IN (SELECT utr FROM transactions WHERE merchant_id = $1)`,
          [newId, oldId]
        );
        await client.query('UPDATE devices SET merchant_id = $1 WHERE merchant_id = $2', [
          newId,
          oldId,
        ]);
        await client.query(
          `UPDATE push_tokens
              SET merchant_id = $1
            WHERE merchant_id = $2
              AND token NOT IN (SELECT token FROM push_tokens WHERE merchant_id = $1)`,
          [newId, oldId]
        );
        await client.query(
          `UPDATE merchant_subscriptions
              SET merchant_id = $1
            WHERE merchant_id = $2
              AND NOT EXISTS (SELECT 1 FROM merchant_subscriptions WHERE merchant_id = $1)`,
          [newId, oldId]
        );
        await client.query(
          `UPDATE subscription_invoices
              SET merchant_id = $1
            WHERE merchant_id = $2
              AND id NOT IN (SELECT id FROM subscription_invoices WHERE merchant_id = $1)`,
          [newId, oldId]
        );
        await client.query('DELETE FROM merchants WHERE merchant_id = $1', [oldId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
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

  async allocateFixedPairingCode(seed, excludeMerchantId = null, nameHint = '') {
    for (let i = 0; i < 200; i += 1) {
      const candidate = deriveFixedPairingCode(seed, i, nameHint);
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
    if (id.startsWith('local_') || id === 'demo-merchant') {
      const err = new Error('Local placeholder merchantId cannot be persisted');
      err.statusCode = 400;
      throw err;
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

  async findMerchantByPhone(phone) {
    const normalized = normalizeMobileNumber(phone);
    if (!normalized) return null;
    const bareTen = normalized.replace(/^\+91/, '');
    const res = await this.pool.query(
      `SELECT * FROM merchants
       WHERE owner_phone = $1 OR owner_phone = $2
       ORDER BY (owner_password_hash IS NOT NULL AND owner_password_hash <> '') DESC,
                updated_at DESC
       LIMIT 1`,
      [normalized, bareTen]
    );
    return mapMerchantRow(res.rows[0]);
  }

  async listMerchantsByOwnerPhone(phone) {
    const normalized = normalizeMobileNumber(phone);
    if (!normalized) return [];
    const bareTen = normalized.replace(/^\+91/, '');
    const res = await this.pool.query(
      `SELECT * FROM merchants
       WHERE owner_phone = $1 OR owner_phone = $2
       ORDER BY (owner_password_hash IS NOT NULL AND owner_password_hash <> '') DESC,
                created_at ASC`,
      [normalized, bareTen]
    );
    return res.rows.map((r) => mapMerchantRow(r));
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
    const cleanRawQr = rawQrUri ? String(rawQrUri).trim() || null : null;

    if (existingVpa) {
      const authRec = await this.getMerchantAuthRecord(existingVpa.merchantId);
      if (authRec?.owner_password_hash || authRec?.owner_phone) {
        const err = new Error('This UPI ID is already registered. Please Login as Admin.');
        err.statusCode = 409;
        throw err;
      }
      const updated = await this.pool.query(
        `UPDATE merchants
         SET business_name = $2,
             owner_phone = $3,
             owner_password_hash = $4,
             language = $5,
             merchant_code = COALESCE(NULLIF($6, ''), merchant_code),
             raw_qr_uri = COALESCE($7, raw_qr_uri),
             updated_at = NOW()
         WHERE merchant_id = $1
         RETURNING *`,
        [
          existingVpa.merchantId,
          String(name).trim(),
          normalizedPhone,
          passwordHash,
          String(language || 'en-IN').trim() || 'en-IN',
          String(merchantCode || '').trim(),
          cleanRawQr,
        ]
      );
      return mapMerchantRow(updated.rows[0]);
    }

    const merchantId = deriveQrMerchantId(cleanVpaNorm);
    const fixedCode = await this.allocateFixedPairingCode(cleanVpaNorm, merchantId, name);

    const inserted = await this.pool.query(
      `INSERT INTO merchants (
        merchant_id, business_name, vpa, merchant_code, language,
        pairing_code, pairing_code_expires_at, owner_phone, owner_password_hash, raw_qr_uri
      ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9)
      RETURNING *`,
      [
        merchantId,
        String(name).trim(),
        String(vpa).trim(),
        String(merchantCode || '').trim(),
        String(language || 'en-IN').trim() || 'en-IN',
        fixedCode,
        normalizedPhone,
        passwordHash,
        cleanRawQr,
      ]
    );
    return mapMerchantRow(inserted.rows[0]);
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
    if (updates.branchNote !== undefined) {
      const cleanNote = normalizeBranchNote(updates.branchNote);
      fields.push(`branch_note = $${idx++}`);
      values.push(cleanNote || '');
    }
    if (typeof updates.ownerPinHash === 'string' && updates.ownerPinHash) {
      fields.push(`owner_pin_hash = $${idx++}`);
      values.push(updates.ownerPinHash);
    }
    if (typeof updates.ownerPasswordHash === 'string' && updates.ownerPasswordHash) {
      fields.push(`owner_password_hash = $${idx++}`);
      values.push(updates.ownerPasswordHash);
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
      if (await this.isPairingCodeTaken(fixedCode, merchantId)) {
        const err = new Error('This pairing code is already used by another shop');
        err.statusCode = 409;
        throw err;
      }
    } else {
      fixedCode = await this.allocateFixedPairingCode(clean, merchantId, businessName);
    }

    const cleanRawQr = rawQrUri !== undefined ? String(rawQrUri || '').trim() || null : null;
    const cleanLast4 = normalizeAccountLast4(linkedAccountLast4) || null;
    const cleanPkgs = normalizeAllowedPackages(qrAllowedPackages);
    const pkgsJson = cleanPkgs && cleanPkgs.length > 0 ? JSON.stringify(cleanPkgs) : null;
    const cleanBranchNote = normalizeBranchNote(branchNote) || '';
    const cleanOwnerPhone = ownerPhone ? normalizeMobileNumber(ownerPhone) : null;

    const inserted = await this.pool.query(
      `INSERT INTO merchants (
        merchant_id, business_name, vpa, merchant_code, language,
        pairing_code, pairing_code_expires_at, owner_pin_hash, owner_phone,
        raw_qr_uri, linked_account_last4, qr_allowed_packages, branch_note
      ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9, $10, $11, $12)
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
        cleanOwnerPhone,
        cleanRawQr,
        cleanLast4,
        pkgsJson,
        cleanBranchNote,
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
      let resolvedBranchNote = normalizeBranchNote(input.branchNote) || '';
      if (!resolvedBranchNote) {
        const mRow = await this.pool.query(
          'SELECT branch_note FROM merchants WHERE merchant_id = $1 LIMIT 1',
          [merchantId]
        );
        resolvedBranchNote = normalizeBranchNote(mRow.rows[0]?.branch_note) || '';
      }

      const inserted = await this.pool.query(
        `INSERT INTO transactions (
          id, merchant_id, amount, currency, payer_name, payer_vpa, app_name,
          source, utr, external_id, status, raw_text, branch_note, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SUCCESS',$11,$12,$13)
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
          resolvedBranchNote,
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
    { limit = 50, cursor = null, appName, branchNote, from, to, search } = {}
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
    if (branchNote && branchNote !== 'ALL') {
      conditions.push(`LOWER(branch_note) = LOWER($${idx++})`);
      params.push(String(branchNote).trim());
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
        `(payer_name ILIKE $${idx} OR utr ILIKE $${idx} OR app_name ILIKE $${idx} OR branch_note ILIKE $${idx} OR CAST(amount AS TEXT) ILIKE $${idx})`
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
    installationId = null,
    merchantId,
    deviceName,
    role = 'cashier',
    cashierPhone = null,
  }) {
    const cleanMerchantId = String(merchantId || '').trim();
    const cleanName = String(deviceName || '').trim() || 'Mobile Device';
    const cleanRole = role === 'owner' ? 'owner' : 'cashier';
    const cleanInstallId = installationId ? String(installationId).trim() || null : null;
    const cleanCashierPhone = cashierPhone ? String(cashierPhone).trim() || null : null;

    return this._withMerchantWriteLock(cleanMerchantId, async () => {
      let targetDeviceId = null;

      // 1. Prefer existing unrevoked row sharing the physical installationId + role
      if (cleanInstallId) {
        const byInstall = await this.pool.query(
          `SELECT device_id FROM devices
           WHERE merchant_id = $1 AND installation_id = $2 AND role = $3 AND revoked = FALSE
           ORDER BY last_seen_at DESC
           LIMIT 1`,
          [cleanMerchantId, cleanInstallId, cleanRole]
        );
        if (byInstall.rows[0]) {
          targetDeviceId = byInstall.rows[0].device_id;
        }
      }

      // 2. Else reuse matching deviceId on the same merchant if still active
      if (!targetDeviceId && deviceId) {
        const byId = await this.pool.query(
          `SELECT device_id, revoked FROM devices
           WHERE merchant_id = $1 AND device_id = $2
           LIMIT 1`,
          [cleanMerchantId, deviceId]
        );
        if (byId.rows[0] && !byId.rows[0].revoked) {
          targetDeviceId = byId.rows[0].device_id;
        }
      }

      // 3. Else for cashiers with phone, reuse existing unrevoked row for that cashier mobile
      if (!targetDeviceId && cleanRole === 'cashier' && cleanCashierPhone) {
        const byPhone = await this.pool.query(
          `SELECT device_id FROM devices
           WHERE merchant_id = $1 AND role = 'cashier' AND cashier_phone = $2 AND revoked = FALSE
           ORDER BY last_seen_at DESC
           LIMIT 1`,
          [cleanMerchantId, cleanCashierPhone]
        );
        if (byPhone.rows[0]) {
          targetDeviceId = byPhone.rows[0].device_id;
        }
      }

      // 4. Seamless upgrade: adopt unrevoked legacy row (installation_id IS NULL) matching exact name or generic placeholder
      if (!targetDeviceId) {
        const legacyMatch = await this.pool.query(
          `SELECT device_id FROM devices
           WHERE merchant_id = $1
             AND role = $2
             AND revoked = FALSE
             AND installation_id IS NULL
             AND LOWER(TRIM(device_name)) IN (
               LOWER(TRIM($3)),
               'counter android',
               'counter iphone',
               'soundbox phone',
               'admin phone',
               'owner phone',
               'cashier phone'
             )
           ORDER BY last_seen_at DESC
           LIMIT 1`,
          [cleanMerchantId, cleanRole, cleanName]
        );
        if (legacyMatch.rows[0]) {
          targetDeviceId = legacyMatch.rows[0].device_id;
        }
      }

      const finalId = targetDeviceId || (deviceId ? String(deviceId).trim() : null) || `dev_${crypto.randomUUID()}`;

      const res = await this.pool.query(
        `INSERT INTO devices (
           device_id, merchant_id, device_name, role, cashier_phone, installation_id, revoked, last_seen_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, FALSE, NOW())
         ON CONFLICT (device_id) DO UPDATE SET
           merchant_id = EXCLUDED.merchant_id,
           device_name = EXCLUDED.device_name,
           role = EXCLUDED.role,
           cashier_phone = COALESCE(EXCLUDED.cashier_phone, devices.cashier_phone),
           installation_id = COALESCE(EXCLUDED.installation_id, devices.installation_id),
           last_seen_at = NOW()
         RETURNING *`,
        [finalId, cleanMerchantId, cleanName, cleanRole, cleanCashierPhone, cleanInstallId]
      );

      const row = res.rows[0];

      // Prune any parallel/legacy duplicate unrevoked rows for the exact same phone/installation
      if (cleanInstallId) {
        await this.pool.query(
          `DELETE FROM devices
           WHERE merchant_id = $1
             AND role = $2
             AND device_id <> $3
             AND revoked = FALSE
             AND installation_id = $4`,
          [cleanMerchantId, cleanRole, row.device_id, cleanInstallId]
        );
      } else if (cleanRole === 'cashier' && cleanCashierPhone) {
        await this.pool.query(
          `DELETE FROM devices
           WHERE merchant_id = $1
             AND role = 'cashier'
             AND device_id <> $2
             AND revoked = FALSE
             AND cashier_phone = $3`,
          [cleanMerchantId, row.device_id, cleanCashierPhone]
        );
      }

      return {
        deviceId: row.device_id,
        merchantId: row.merchant_id,
        deviceName: row.device_name,
        role: row.role,
        cashierPhone: row.cashier_phone || null,
        installationId: row.installation_id || null,
        hideTotals: Boolean(row.hide_totals),
        revoked: row.revoked,
        lastSeenAt: new Date(row.last_seen_at).toISOString(),
      };
    });
  }

  async touchDevice(deviceId) {
    if (!deviceId) return;
    await this.pool.query(
      `UPDATE devices SET last_seen_at = NOW() WHERE device_id = $1 AND revoked = FALSE`,
      [deviceId]
    );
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
      cashierPhone: row.cashier_phone || null,
      hideTotals: Boolean(row.hide_totals),
      revoked: row.revoked,
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
    }));
  }

  async getDeviceById(deviceId) {
    const id = String(deviceId || '').trim();
    if (!id) return null;
    const res = await this.pool.query(
      'SELECT * FROM devices WHERE device_id = $1 LIMIT 1',
      [id]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      deviceId: row.device_id,
      merchantId: row.merchant_id,
      deviceName: row.device_name,
      role: row.role,
      cashierPhone: row.cashier_phone || null,
      installationId: row.installation_id || null,
      hideTotals: Boolean(row.hide_totals),
      revoked: row.revoked,
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
    };
  }

  async updateDeviceSettings(merchantId, deviceId, { hideTotals } = {}) {
    const cleanMerchantId = String(merchantId || '').trim();
    const cleanDeviceId = String(deviceId || '').trim();
    if (!cleanMerchantId || !cleanDeviceId) return null;

    const fields = ['last_seen_at = NOW()'];
    const params = [];
    let idx = 1;

    if (typeof hideTotals === 'boolean') {
      fields.push(`hide_totals = $${idx++}`);
      params.push(hideTotals);
    }

    params.push(cleanMerchantId, cleanDeviceId);
    const res = await this.pool.query(
      `UPDATE devices
          SET ${fields.join(', ')}
        WHERE merchant_id = $${idx}
          AND device_id = $${idx + 1}
          AND revoked = FALSE
          AND role = 'cashier'
        RETURNING *`,
      params
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      deviceId: row.device_id,
      merchantId: row.merchant_id,
      deviceName: row.device_name,
      role: row.role,
      cashierPhone: row.cashier_phone || null,
      hideTotals: Boolean(row.hide_totals),
      revoked: row.revoked,
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
    };
  }

  async assignDeviceMerchant({ deviceId, currentMerchantId = null, targetMerchantId }) {
    const cleanDeviceId = String(deviceId || '').trim();
    const cleanTargetMerchantId = String(targetMerchantId || '').trim();
    if (!cleanDeviceId || !cleanTargetMerchantId) {
      throw new Error('deviceId and targetMerchantId are required');
    }
    await this.getOrCreateMerchant(cleanTargetMerchantId);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        'SELECT * FROM devices WHERE device_id = $1 LIMIT 1',
        [cleanDeviceId]
      );
      const existing = existingRes.rows[0];
      if (!existing || existing.revoked) {
        await client.query('ROLLBACK');
        return null;
      }
      if (currentMerchantId && existing.merchant_id !== currentMerchantId) {
        await client.query('ROLLBACK');
        return null;
      }

      const updatedRes = await client.query(
        `UPDATE devices
            SET merchant_id = $2,
                last_seen_at = NOW()
          WHERE device_id = $1
            AND revoked = FALSE
          RETURNING *`,
        [cleanDeviceId, cleanTargetMerchantId]
      );
      const row = updatedRes.rows[0];

      await client.query(
        `DELETE FROM push_tokens pt
          WHERE pt.merchant_id = $2
            AND pt.token IN (SELECT token FROM push_tokens WHERE device_id = $1)`,
        [cleanDeviceId, cleanTargetMerchantId]
      );
      await client.query(
        `UPDATE push_tokens
            SET merchant_id = $2,
                updated_at = NOW()
          WHERE device_id = $1`,
        [cleanDeviceId, cleanTargetMerchantId]
      );

      await client.query('COMMIT');
      return {
        deviceId: row.device_id,
        merchantId: row.merchant_id,
        deviceName: row.device_name,
        role: row.role,
        cashierPhone: row.cashier_phone || null,
        installationId: row.installation_id || null,
        hideTotals: Boolean(row.hide_totals),
        revoked: row.revoked,
        lastSeenAt: new Date(row.last_seen_at).toISOString(),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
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

  async registerPushToken(merchantId, token, deviceName = 'Phone', deviceId = null) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) return;
    await this.getOrCreateMerchant(merchantId);
    const cleanDeviceId = deviceId ? String(deviceId).trim() || null : null;
    const isExpoToken = cleanToken.startsWith('ExponentPushToken[');

    // Ensure a physical token never lingers under an old shop if the phone switches QR/accounts
    await this.pool.query(
      `DELETE FROM push_tokens
        WHERE token = $1
          AND merchant_id <> $2`,
      [cleanToken, merchantId]
    );

    if (cleanDeviceId) {
      await this.pool.query(
        `DELETE FROM push_tokens
          WHERE device_id = $1
            AND merchant_id <> $2`,
        [cleanDeviceId, merchantId]
      );
      // Replace any rotated token of the same kind (Expo vs direct FCM) for this deviceId
      if (isExpoToken) {
        await this.pool.query(
          `DELETE FROM push_tokens
            WHERE merchant_id = $1
              AND device_id = $2
              AND token <> $3
              AND token LIKE 'ExponentPushToken[%'`,
          [merchantId, cleanDeviceId, cleanToken]
        );
      } else {
        await this.pool.query(
          `DELETE FROM push_tokens
            WHERE merchant_id = $1
              AND device_id = $2
              AND token <> $3
              AND token NOT LIKE 'ExponentPushToken[%'`,
          [merchantId, cleanDeviceId, cleanToken]
        );
      }
    }
    await this.pool.query(
      `INSERT INTO push_tokens (merchant_id, token, device_name, device_id, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (merchant_id, token) DO UPDATE SET
         device_name = EXCLUDED.device_name,
         device_id = COALESCE(EXCLUDED.device_id, push_tokens.device_id),
         updated_at = NOW()`,
      [merchantId, cleanToken, deviceName, cleanDeviceId]
    );
  }

  async getPushTokens(merchantId) {
    const res = await this.pool.query(
      'SELECT token, device_name, device_id, updated_at FROM push_tokens WHERE merchant_id = $1',
      [merchantId]
    );
    return res.rows.map((r) => ({
      token: r.token,
      deviceName: r.device_name,
      deviceId: r.device_id || null,
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  async deletePushToken(token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) return;
    await this.pool.query('DELETE FROM push_tokens WHERE token = $1', [cleanToken]);
  }

  _mapSubscriptionRow(row, invoiceRows = []) {
    if (!row) return null;
    return {
      merchantId: row.merchant_id,
      planId: row.plan_id,
      status: row.status,
      billingMode: row.billing_mode,
      preferredMethod: row.preferred_method,
      autopayAppId: row.autopay_app_id,
      gateway: row.gateway,
      gatewaySubscriptionId: row.gateway_subscription_id || null,
      gatewayOrderId: row.gateway_order_id || null,
      gatewayPaymentId: row.gateway_payment_id || null,
      mandateStatus: row.mandate_status,
      maxAmount: Number(row.max_amount || 79),
      trialStartedAt: new Date(row.trial_started_at).toISOString(),
      trialEndsAt: new Date(row.trial_ends_at).toISOString(),
      currentPeriodStart: new Date(row.current_period_start).toISOString(),
      currentPeriodEnd: new Date(row.current_period_end).toISOString(),
      autoRenew: Boolean(row.auto_renew),
      reminderEnabled: Boolean(row.reminder_enabled),
      cancelledAt: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
      updatedAt: new Date(row.updated_at).toISOString(),
      invoices: invoiceRows.map((inv) => ({
        id: inv.id,
        date: new Date(inv.created_at).toISOString(),
        title: inv.title,
        planId: inv.plan_id,
        amount: Number(inv.amount || 0),
        ...(Number(inv.credit_applied || 0) > 0
          ? { creditApplied: Number(inv.credit_applied) }
          : {}),
        status: inv.status,
        paymentMethod: inv.payment_method,
        ...(inv.external_payment_id ? { externalPaymentId: inv.external_payment_id } : {}),
      })),
    };
  }

  async getMerchantSubscription(merchantId) {
    const id = String(merchantId || '').trim();
    if (!id) return null;
    const [subRes, invRes] = await Promise.all([
      this.pool.query(
        'SELECT * FROM merchant_subscriptions WHERE merchant_id = $1 LIMIT 1',
        [id]
      ),
      this.pool.query(
        `SELECT * FROM subscription_invoices
         WHERE merchant_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [id]
      ),
    ]);
    return this._mapSubscriptionRow(subRes.rows[0], invRes.rows);
  }

  async findMerchantIdByGatewaySubscriptionId(gatewaySubscriptionId) {
    const subId = String(gatewaySubscriptionId || '').trim();
    if (!subId) return null;
    const res = await this.pool.query(
      'SELECT merchant_id FROM merchant_subscriptions WHERE gateway_subscription_id = $1 LIMIT 1',
      [subId]
    );
    return res.rows[0]?.merchant_id || null;
  }

  async findMerchantIdByGatewayOrderId(gatewayOrderId) {
    const orderId = String(gatewayOrderId || '').trim();
    if (!orderId) return null;
    const res = await this.pool.query(
      'SELECT merchant_id FROM merchant_subscriptions WHERE gateway_order_id = $1 LIMIT 1',
      [orderId]
    );
    return res.rows[0]?.merchant_id || null;
  }

  async findMerchantIdByExternalPaymentId(externalPaymentId) {
    const payId = String(externalPaymentId || '').trim();
    if (!payId) return null;
    const [invRes, subRes] = await Promise.all([
      this.pool.query(
        'SELECT merchant_id FROM subscription_invoices WHERE external_payment_id = $1 LIMIT 1',
        [payId]
      ),
      this.pool.query(
        'SELECT merchant_id FROM merchant_subscriptions WHERE gateway_payment_id = $1 LIMIT 1',
        [payId]
      ),
    ]);
    return invRes.rows[0]?.merchant_id || subRes.rows[0]?.merchant_id || null;
  }

  async upsertMerchantSubscription(merchantId, updates = {}, invoice = null) {
    const id = String(merchantId || '').trim();
    if (!id) throw new Error('merchantId is required');
    await this.getOrCreateMerchant(id);

    const existing = await this.getMerchantSubscription(id);
    const now = new Date();
    const trialLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const next = {
      planId: updates.planId ?? existing?.planId ?? 'trial',
      status: updates.status ?? existing?.status ?? 'trial',
      billingMode: updates.billingMode ?? existing?.billingMode ?? 'autopay',
      preferredMethod: updates.preferredMethod ?? existing?.preferredMethod ?? 'any',
      autopayAppId: updates.autopayAppId ?? existing?.autopayAppId ?? 'paytm',
      gateway: updates.gateway ?? existing?.gateway ?? 'razorpay',
      gatewaySubscriptionId:
        updates.gatewaySubscriptionId !== undefined
          ? updates.gatewaySubscriptionId
          : existing?.gatewaySubscriptionId ?? null,
      gatewayOrderId:
        updates.gatewayOrderId !== undefined
          ? updates.gatewayOrderId
          : existing?.gatewayOrderId ?? null,
      gatewayPaymentId:
        updates.gatewayPaymentId !== undefined
          ? updates.gatewayPaymentId
          : existing?.gatewayPaymentId ?? null,
      mandateStatus: updates.mandateStatus ?? existing?.mandateStatus ?? 'pending',
      maxAmount:
        updates.maxAmount !== undefined
          ? Number(updates.maxAmount)
          : existing?.maxAmount ?? 79,
      trialStartedAt: updates.trialStartedAt ?? existing?.trialStartedAt ?? now.toISOString(),
      trialEndsAt: updates.trialEndsAt ?? existing?.trialEndsAt ?? trialLater.toISOString(),
      currentPeriodStart:
        updates.currentPeriodStart ?? existing?.currentPeriodStart ?? now.toISOString(),
      currentPeriodEnd:
        updates.currentPeriodEnd ?? existing?.currentPeriodEnd ?? trialLater.toISOString(),
      autoRenew:
        updates.autoRenew !== undefined
          ? Boolean(updates.autoRenew)
          : existing?.autoRenew ?? true,
      reminderEnabled:
        updates.reminderEnabled !== undefined
          ? Boolean(updates.reminderEnabled)
          : existing?.reminderEnabled ?? true,
      cancelledAt:
        updates.cancelledAt !== undefined
          ? updates.cancelledAt
          : existing?.cancelledAt ?? null,
    };

    await this.pool.query(
      `INSERT INTO merchant_subscriptions (
        merchant_id, plan_id, status, billing_mode, preferred_method, autopay_app_id,
        gateway, gateway_subscription_id, gateway_order_id, gateway_payment_id,
        mandate_status, max_amount, trial_started_at, trial_ends_at,
        current_period_start, current_period_end, auto_renew, reminder_enabled,
        cancelled_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW())
      ON CONFLICT (merchant_id) DO UPDATE SET
        plan_id = EXCLUDED.plan_id,
        status = EXCLUDED.status,
        billing_mode = EXCLUDED.billing_mode,
        preferred_method = EXCLUDED.preferred_method,
        autopay_app_id = EXCLUDED.autopay_app_id,
        gateway = EXCLUDED.gateway,
        gateway_subscription_id = EXCLUDED.gateway_subscription_id,
        gateway_order_id = EXCLUDED.gateway_order_id,
        gateway_payment_id = EXCLUDED.gateway_payment_id,
        mandate_status = EXCLUDED.mandate_status,
        max_amount = EXCLUDED.max_amount,
        trial_started_at = EXCLUDED.trial_started_at,
        trial_ends_at = EXCLUDED.trial_ends_at,
        current_period_start = EXCLUDED.current_period_start,
        current_period_end = EXCLUDED.current_period_end,
        auto_renew = EXCLUDED.auto_renew,
        reminder_enabled = EXCLUDED.reminder_enabled,
        cancelled_at = EXCLUDED.cancelled_at,
        updated_at = NOW()`,
      [
        id,
        next.planId,
        next.status,
        next.billingMode,
        next.preferredMethod,
        next.autopayAppId,
        next.gateway,
        next.gatewaySubscriptionId,
        next.gatewayOrderId,
        next.gatewayPaymentId,
        next.mandateStatus,
        next.maxAmount,
        new Date(next.trialStartedAt),
        new Date(next.trialEndsAt),
        new Date(next.currentPeriodStart),
        new Date(next.currentPeriodEnd),
        next.autoRenew,
        next.reminderEnabled,
        next.cancelledAt ? new Date(next.cancelledAt) : null,
      ]
    );

    if (invoice) {
      const invId = invoice.id || `inv_${crypto.randomUUID()}`;
      const extId = invoice.externalPaymentId || null;
      await this.pool.query(
        `INSERT INTO subscription_invoices (
          id, merchant_id, external_payment_id, title, plan_id, amount, credit_applied, status, payment_method, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT DO NOTHING`,
        [
          invId,
          id,
          extId,
          invoice.title || 'Subscription Payment',
          invoice.planId || next.planId,
          Number(invoice.amount) || 0,
          Number(invoice.creditApplied) || 0,
          invoice.status || 'PAID',
          invoice.paymentMethod || 'Razorpay',
          invoice.date ? new Date(invoice.date) : now,
        ]
      );
    }

    return this.getMerchantSubscription(id);
  }
}
