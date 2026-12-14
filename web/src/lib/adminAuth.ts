import crypto from 'node:crypto';
import { cookies } from 'next/headers';

export const ADMIN_COOKIE_NAME = 'bp_admin_session';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export function getAdminPasscode(): string {
  return process.env.ADMIN_DASHBOARD_PASSWORD?.trim() || '';
}

function getSigningSecret(): string {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSecret) return envSecret;
  const pass = getAdminPasscode();
  return pass ? crypto.createHash('sha256').update(pass).digest('hex') : '';
}

export function isAdminAuthConfigured(): boolean {
  return Boolean(getAdminPasscode() && getSigningSecret());
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createAdminSessionToken(): string {
  const secret = getSigningSecret();
  if (!secret || !getAdminPasscode()) {
    throw new Error('ADMIN_DASHBOARD_PASSWORD is not configured in environment.');
  }
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ role: 'superadmin', exp })).toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(token?: string | null): boolean {
  const secret = getSigningSecret();
  if (!secret || !getAdminPasscode() || !token || !token.includes('.')) {
    return false;
  }
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  if (!safeEqual(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const exp = Number(parsed?.exp || 0);
    return parsed?.role === 'superadmin' && exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export async function isAdminAuthenticated(): Promise<boolean> {
  if (!isAdminAuthConfigured()) return false;
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token);
}
