import crypto from 'node:crypto';

export function normalizeVpa(vpa) {
  return String(vpa || '').trim().toLowerCase();
}

export function deriveQrMerchantId(vpa) {
  const clean = normalizeVpa(vpa);
  return `qr_${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16)}`;
}

export function derivePhoneMerchantId(phone) {
  const clean = String(phone || '').trim();
  return `mob_${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16)}`;
}

export const ONBOARDING_STEPS = [
  'WELCOME',
  'MOBILE_REGISTRATION',
  'OTP_VERIFICATION',
  'BUSINESS_PROFILE',
  'LANGUAGE_SELECTION',
  'NOTIFICATION_PERMISSION',
  'PAYMENT_APP_CONFIGURATION',
  'AUDIO_CONFIGURATION',
  'SOUND_TEST',
  'COMPLETED',
];

export function normalizeOnboardingStep(step) {
  const upper = String(step || '').trim().toUpperCase();
  return ONBOARDING_STEPS.includes(upper) ? upper : undefined;
}

export function normalizePermissionTelemetryStatus(status) {
  const clean = String(status || '').trim().toLowerCase();
  if (
    clean === 'authorized' ||
    clean === 'denied' ||
    clean === 'restricted' ||
    clean === 'unsupported' ||
    clean === 'unknown'
  ) {
    return clean;
  }
  return 'unknown';
}

export function normalizeBackgroundStatus(status) {
  const clean = String(status || '').trim().toLowerCase();
  if (
    clean === 'enabled' ||
    clean === 'restricted' ||
    clean === 'disabled' ||
    clean === 'unknown'
  ) {
    return clean;
  }
  return 'unknown';
}

export function normalizeBackgroundCapabilities(caps) {
  if (!caps) return undefined;
  let obj = caps;
  if (typeof caps === 'string') {
    try {
      obj = JSON.parse(caps);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  const out = {};
  for (const key of [
    'batteryUnrestricted',
    'appNotificationsGranted',
    'overlayGranted',
    'listenerBound',
    'foregroundServiceRunning',
    'smsBackupGranted',
  ]) {
    if (typeof obj[key] === 'boolean') {
      out[key] = obj[key];
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeAudioPrefs(prefs) {
  if (!prefs) return undefined;
  let obj = prefs;
  if (typeof prefs === 'string') {
    try {
      obj = JSON.parse(prefs);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  const out = {};
  if (typeof obj.speechRate === 'number' && Number.isFinite(obj.speechRate)) {
    out.speechRate = Math.min(1.6, Math.max(0.5, Math.round(obj.speechRate * 100) / 100));
  }
  if (typeof obj.speechPitch === 'number' && Number.isFinite(obj.speechPitch)) {
    out.speechPitch = Math.min(1.5, Math.max(0.6, Math.round(obj.speechPitch * 100) / 100));
  }
  if (typeof obj.announcementVolume === 'number' && Number.isFinite(obj.announcementVolume)) {
    out.announcementVolume = Math.min(1, Math.max(0.1, Math.round(obj.announcementVolume * 100) / 100));
  }
  if (typeof obj.playChime === 'boolean') {
    out.playChime = obj.playChime;
  }
  if (typeof obj.repeatAnnouncement === 'boolean') {
    out.repeatAnnouncement = obj.repeatAnnouncement;
  }
  if (typeof obj.announceAppName === 'boolean') {
    out.announceAppName = obj.announceAppName;
  }
  if (typeof obj.announcePayerName === 'boolean') {
    out.announcePayerName = obj.announcePayerName;
  }
  if (typeof obj.announceThankYou === 'boolean') {
    out.announceThankYou = obj.announceThankYou;
  }
  if (typeof obj.thankYouMessage === 'string') {
    out.thankYouMessage = obj.thankYouMessage.trim().slice(0, 80);
  }
  if (typeof obj.voiceName === 'string') {
    out.voiceName = obj.voiceName.trim().slice(0, 120);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeSelectedApps(apps) {
  return normalizeAllowedPackages(apps);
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
