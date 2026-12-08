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
