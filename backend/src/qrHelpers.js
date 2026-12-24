import crypto from 'node:crypto';

export function normalizeVpa(vpa) {
  return String(vpa || '').trim().toLowerCase();
}

export function deriveQrMerchantId(vpa) {
  const clean = normalizeVpa(vpa);
  return `qr_${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16)}`;
}

export function deriveFixedPairingCode(seed, offset = 0, nameHint = '') {
  const clean = String(seed || '').trim().toLowerCase();
  const hex = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 8);
  const base = parseInt(hex, 16) % 9000;
  const num = 1000 + ((base + offset) % 9000);
  const letters = String(nameHint || clean)
    .replace(/[^a-zA-Z]/g, '')
    .toLowerCase()
    .slice(0, 2)
    .padEnd(2, 'x');
  return `${letters}${num}`;
}

export function normalizePairingCodeInput(code) {
  return String(code || '').replace(/[^a-zA-Z0-9]/g, '').trim().toLowerCase();
}

export function parseValidCustomPairingCode(code) {
  const clean = normalizePairingCodeInput(code);
  if (!/^[a-z0-9]{6}$/i.test(clean)) {
    const err = new Error('Fixed pairing code must be 6 alphanumeric characters (e.g. aj1234)');
    err.statusCode = 400;
    throw err;
  }
  return clean;
}

export function normalizeAccountLast4(last4) {
  if (last4 === undefined || last4 === null) return undefined;
  return String(last4).replace(/\D/g, '').slice(-4);
}

export function normalizeBranchNote(note) {
  if (note === undefined || note === null) return undefined;
  return String(note).replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function normalizeAllowedPackages(pkgs) {
  if (pkgs === undefined || pkgs === null) return undefined;
  if (typeof pkgs === 'string') {
    if (!pkgs.trim()) return undefined;
    try {
      const parsed = JSON.parse(pkgs);
      if (Array.isArray(parsed)) return normalizeAllowedPackages(parsed);
    } catch {
      return undefined;
    }
    return undefined;
  }
  if (!Array.isArray(pkgs)) return undefined;
  return Array.from(new Set(pkgs.map((p) => String(p || '').trim()).filter(Boolean)));
}

export function isSyntheticTransactionUtr(utr) {
  const u = String(utr || '').trim().toUpperCase();
  if (!u) return true;
  return /^(NTF\d{8,}|FCM\d{8,}|UTR\d{10,}|SIM\d{6,}|LOC\d{6,})/.test(u);
}

function normalizeTextToken(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const CANONICAL_NPCI_UTR_RE = /^\d{12}$/;
const BANK_SMS_RAW_RE =
  /\b(?:a\/?c|acct?)\s*(?:no\.?\s*)?(?:x+|\*+)\d{3,4}\b|\bavl\.?\s*bal\b|\bdear\s+upi\s+user\b|\bupi\/cr\//i;

function isCanonicalNpciUtr(utr) {
  return CANONICAL_NPCI_UTR_RE.test(String(utr || '').trim());
}

function isSmsChannelCandidate(appName, rawText) {
  const appNorm = normalizeTextToken(appName);
  if (
    appNorm === 'bank sms' ||
    appNorm === 'sbi' ||
    appNorm === 'sms' ||
    appNorm.endsWith(' bank')
  ) {
    return true;
  }
  const raw = String(rawText || '').trim();
  return Boolean(raw && BANK_SMS_RAW_RE.test(raw));
}

/**
 * Detects whether an incoming transaction matches an existing record for the
 * same merchant — either by exact UTR / externalId, or as a companion signal
 * from Android notifications + Bank SMS for the same real payment within 45s
 * (up to 90s across App <-> Bank SMS channels).
 */
export function findNearDuplicateTransaction(
  existingRows,
  { amount, utr, externalId = null, source = '', appName = '', payerName = '', rawText = '', createdAt }
) {
  const cleanUtr = String(utr || '').trim();
  const cleanExternalId = externalId ? String(externalId).trim() : null;

  for (const row of existingRows) {
    if (cleanUtr && row.utr === cleanUtr) return row;
    if (cleanExternalId && row.externalId && row.externalId === cleanExternalId) return row;
  }

  const incomingSource = normalizeTextToken(source);
  const incomingIsListener =
    incomingSource === 'android-listener' || incomingSource === 'fcm-push' || incomingSource === 'cloud-sync';
  if (!incomingIsListener) {
    return null;
  }

  const incomingCents = Math.round(Number(amount) * 100);
  if (!Number.isFinite(incomingCents) || incomingCents <= 0) return null;

  const incomingMs = createdAt ? new Date(createdAt).getTime() : Date.now();
  const refMs = Number.isFinite(incomingMs) ? incomingMs : Date.now();
  const incomingHasExplicitUtr = !isSyntheticTransactionUtr(cleanUtr);
  const incomingRawNorm = normalizeTextToken(rawText);
  const incomingPayerNorm = normalizeTextToken(payerName);
  const incomingIsSms = isSmsChannelCandidate(appName, rawText);

  for (const row of existingRows) {
    const rowCents = Math.round(Number(row.amount) * 100);
    if (rowCents !== incomingCents) continue;

    const rowIsSms = isSmsChannelCandidate(row.appName, row.rawText);
    const windowMs = incomingIsSms !== rowIsSms ? 90_000 : 45_000;

    const rowMs = new Date(row.createdAt).getTime();
    if (!Number.isFinite(rowMs) || Math.abs(refMs - rowMs) > windowMs) continue;

    const rowRawNorm = normalizeTextToken(row.rawText);
    if (incomingRawNorm && rowRawNorm && incomingRawNorm === rowRawNorm) {
      return row;
    }

    const rowUtr = String(row.utr || '').trim();
    const rowHasExplicitUtr = !isSyntheticTransactionUtr(rowUtr);
    if (incomingHasExplicitUtr && rowHasExplicitUtr && cleanUtr !== rowUtr) {
      if (incomingIsSms === rowIsSms) {
        continue;
      }
      if (isCanonicalNpciUtr(cleanUtr) && isCanonicalNpciUtr(rowUtr)) {
        // Two distinct canonical 12-digit NPCI UTRs are two distinct real payments
        continue;
      }
    }

    const rowPayerNorm = normalizeTextToken(row.payerName);
    const hasDistinctNamedPayers =
      !incomingIsSms &&
      !rowIsSms &&
      incomingPayerNorm &&
      rowPayerNorm &&
      incomingPayerNorm !== 'customer' &&
      rowPayerNorm !== 'customer' &&
      incomingPayerNorm !== rowPayerNorm;

    if (hasDistinctNamedPayers) {
      continue;
    }

    return row;
  }

  return null;
}

export function normalizeMobileNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  const ten =
    digits.length === 10
      ? digits
      : digits.length === 12 && digits.startsWith('91')
        ? digits.slice(2)
        : digits.length === 11 && digits.startsWith('0')
          ? digits.slice(1)
          : '';
  if (!/^[6-9]\d{9}$/.test(ten)) {
    return null;
  }
  return `+91${ten}`;
}

export function isValidUpiVpa(vpa) {
  const clean = normalizeVpa(vpa);
  return /^[a-z0-9._-]{2,}@[a-z]{2,}$/i.test(clean);
}

export function validateAdminRegistration({ name, phone, password, vpa }) {
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    const err = new Error('Please enter a valid name (2–60 characters)');
    err.statusCode = 400;
    throw err;
  }
  const cleanPhone = normalizeMobileNumber(phone);
  if (!cleanPhone) {
    const err = new Error('Enter a valid 10-digit Indian mobile number');
    err.statusCode = 400;
    throw err;
  }
  const cleanPassword = String(password || '');
  if (cleanPassword.trim().length < 6 || cleanPassword.length > 64) {
    const err = new Error('Password must be at least 6 characters');
    err.statusCode = 400;
    throw err;
  }
  const cleanVpa = String(vpa || '').trim();
  if (!isValidUpiVpa(cleanVpa)) {
    const err = new Error('Enter a valid UPI ID (e.g. yourshop@ybl)');
    err.statusCode = 400;
    throw err;
  }
  return { cleanName, cleanPhone, cleanPassword, cleanVpa };
}
