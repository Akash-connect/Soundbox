import crypto from 'node:crypto';

export function normalizeVpa(vpa) {
  return String(vpa || '').trim().toLowerCase();
}

export function deriveQrMerchantId(vpa) {
  const clean = normalizeVpa(vpa);
  return `qr_${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16)}`;
}

export function deriveFixedPairingCode(seed, offset = 0) {
  const clean = String(seed || '').trim().toLowerCase();
  const hex = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 8);
  const base = parseInt(hex, 16) % 900000;
  const num = 100000 + ((base + offset) % 900000);
  return String(num);
}

export function normalizePairingCodeInput(code) {
  return String(code || '').replace(/\D/g, '').trim();
}

export function parseValidCustomPairingCode(code) {
  const clean = normalizePairingCodeInput(code);
  if (!/^\d{6}$/.test(clean)) {
    const err = new Error('Fixed pairing code must be a 6-digit number');
    err.statusCode = 400;
    throw err;
  }
  return clean;
}

export function normalizeAccountLast4(last4) {
  if (last4 === undefined || last4 === null) return undefined;
  return String(last4).replace(/\D/g, '').slice(-4);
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

/**
 * Detects whether an incoming transaction matches an existing record for the
 * same merchant — either by exact UTR / externalId, or as a companion signal
 * from Android notifications + Bank SMS for the same real payment within 45s.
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
  const incomingAppNorm = normalizeTextToken(appName);
  const incomingIsSms = incomingAppNorm === 'bank sms';

  for (const row of existingRows) {
    const rowCents = Math.round(Number(row.amount) * 100);
    if (rowCents !== incomingCents) continue;

    const rowMs = new Date(row.createdAt).getTime();
    if (!Number.isFinite(rowMs) || Math.abs(refMs - rowMs) > 45_000) continue;

    const rowRawNorm = normalizeTextToken(row.rawText);
    if (incomingRawNorm && rowRawNorm && incomingRawNorm === rowRawNorm) {
      return row;
    }

    const rowHasExplicitUtr = !isSyntheticTransactionUtr(row.utr);
    if (incomingHasExplicitUtr && rowHasExplicitUtr && cleanUtr !== String(row.utr || '').trim()) {
      // Two distinct explicit UTRs are two distinct real payments
      continue;
    }

    const rowAppNorm = normalizeTextToken(row.appName);
    const rowIsSms = rowAppNorm === 'bank sms';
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
