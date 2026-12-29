import { Platform } from 'react-native';
import {
  ConnectedDevice,
  DailySummary,
  MerchantProfile,
  PaymentMethodPreference,
  PaymentTransaction,
  RegisteredDevice,
  SubscriptionBillingMode,
  SubscriptionState,
  UpiAutopayAppId,
} from '../types/soundbox';
import type { RazorpayServerCheckoutPayload } from './razorpayCheckout';

const DEFAULT_CLOUD_BACKEND_URL = 'https://soundbox-qeoi.onrender.com';
const CLOUD_FETCH_TIMEOUT_MS = 45000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = CLOUD_FETCH_TIMEOUT_MS
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Server wake-up timed out (Render cold start). Retrying...');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function getDefaultBackendUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  return DEFAULT_CLOUD_BACKEND_URL;
}

export function isStaleLocalBackendUrl(url?: string | null): boolean {
  if (!url) return true;
  const clean = url.trim().toLowerCase();
  return (
    clean === 'http://10.0.2.2:4000' ||
    clean === 'http://localhost:4000' ||
    clean === 'http://127.0.0.1:4000'
  );
}

export function normalizeBaseUrl(url: string): string {
  return (url || getDefaultBackendUrl()).trim().replace(/\/+$/, '');
}

function authHeaders(token?: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function toWsUrl(
  baseUrl: string,
  merchantId: string,
  deviceName: string,
  role: string,
  token?: string | null,
  deviceId?: string | null
): string {
  const normalized = normalizeBaseUrl(baseUrl);
  const wsProto = normalized.startsWith('https://')
    ? normalized.replace(/^https:\/\//, 'wss://')
    : normalized.replace(/^http:\/\//, 'ws://');

  const qs = new URLSearchParams({
    merchantId,
    deviceName,
    role,
  });
  if (deviceId) {
    qs.set('deviceId', deviceId);
  }
  if (token) {
    qs.set('token', token);
  }
  return `${wsProto}/ws?${qs.toString()}`;
}

export async function requestOtpOnServer(
  baseUrl: string,
  payload: { phone: string; merchantId: string }
): Promise<{ phone: string; expiresInSeconds: number; devOtpPreview?: string }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${cleanUrl}/api/auth/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Could not send OTP');
  }
  return data;
}

export async function verifyOtpOnServer(
  baseUrl: string,
  payload: {
    phone: string;
    otp: string;
    merchantId: string;
    ownerPin?: string;
    deviceName: string;
    deviceId?: string;
    installationId?: string;
  }
): Promise<{ merchant: MerchantProfile; device: RegisteredDevice; token: string }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${cleanUrl}/api/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'OTP verification failed');
  }
  return data;
}

export async function createOwnerSession(
  baseUrl: string,
  payload: {
    merchantId: string;
    ownerPin?: string;
    deviceName: string;
    deviceId?: string;
    installationId?: string;
  }
): Promise<{ merchant: MerchantProfile; device: RegisteredDevice; token: string }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${cleanUrl}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Authentication failed');
  }
  return data;
}

export async function fetchMerchantAndTransactions(
  baseUrl: string,
  merchantId: string,
  token?: string | null
): Promise<{
  merchant: MerchantProfile;
  transactions: PaymentTransaction[];
  nextCursor: string | null;
  summary: DailySummary;
  connectedDevices: ConnectedDevice[];
  registeredDevices: RegisteredDevice[];
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const headers = authHeaders(token);
  const [merchantRes, txRes] = await Promise.all([
    fetchWithTimeout(`${cleanUrl}/api/merchants/${encodeURIComponent(merchantId)}`, { headers }),
    fetchWithTimeout(
      `${cleanUrl}/api/transactions?merchantId=${encodeURIComponent(merchantId)}&limit=50`,
      { headers }
    ),
  ]);

  if (!merchantRes.ok || !txRes.ok) {
    const failedStatus = !merchantRes.ok ? merchantRes.status : txRes.status;
    const err = new Error(`Could not reach Soundbox backend (${failedStatus})`) as Error & {
      status?: number;
    };
    err.status = failedStatus;
    throw err;
  }

  const merchantData = await merchantRes.json();
  const txData = await txRes.json();

  return {
    merchant: merchantData.merchant,
    transactions: txData.transactions || [],
    nextCursor: txData.nextCursor || null,
    summary: txData.summary,
    connectedDevices: txData.connectedDevices || [],
    registeredDevices: txData.registeredDevices || merchantData.registeredDevices || [],
  };
}

export async function fetchTransactionsPage(
  baseUrl: string,
  merchantId: string,
  params: {
    limit?: number;
    cursor?: string | null;
    appName?: string;
    branchNote?: string;
    from?: string;
    to?: string;
    search?: string;
  },
  token?: string | null
): Promise<{ transactions: PaymentTransaction[]; nextCursor: string | null }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const qs = new URLSearchParams({
    merchantId,
    limit: String(params.limit || 50),
  });
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.appName && params.appName !== 'ALL') qs.set('appName', params.appName);
  if (params.branchNote && params.branchNote !== 'ALL') qs.set('branchNote', params.branchNote);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.search) qs.set('search', params.search);

  const res = await fetch(`${cleanUrl}/api/transactions?${qs.toString()}`, {
    headers: authHeaders(token),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Could not fetch transactions');
  }
  return {
    transactions: data.transactions || [],
    nextCursor: data.nextCursor || null,
  };
}

export async function exportTransactionsCsvFromServer(
  baseUrl: string,
  merchantId: string,
  params: { appName?: string; branchNote?: string; from?: string; to?: string; search?: string },
  token?: string | null
): Promise<string> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const qs = new URLSearchParams({ merchantId });
  if (params.appName && params.appName !== 'ALL') qs.set('appName', params.appName);
  if (params.branchNote && params.branchNote !== 'ALL') qs.set('branchNote', params.branchNote);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.search) qs.set('search', params.search);

  const res = await fetch(`${cleanUrl}/api/transactions/export?${qs.toString()}`, {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    throw new Error('Could not export CSV from backend');
  }
  return res.text();
}

export async function ingestAndroidTransaction(
  baseUrl: string,
  payload: {
    merchantId: string;
    amount: number;
    payerName: string;
    payerVpa?: string;
    appName: string;
    utr: string;
    rawText?: string;
    branchNote?: string;
    createdAt?: string;
  },
  token?: string | null
): Promise<{ transaction: PaymentTransaction; isDuplicate: boolean; deliveredDevices: number }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/transactions/ingest`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Failed to ingest transaction (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export class QrPinRequiredError extends Error {
  requiresPin = true;
  merchantId?: string;
  businessName?: string;

  constructor(message: string, opts?: { merchantId?: string; businessName?: string }) {
    super(message);
    this.name = 'QrPinRequiredError';
    this.merchantId = opts?.merchantId;
    this.businessName = opts?.businessName;
  }
}

export async function resolveQrChannelOnServer(
  baseUrl: string,
  payload: {
    vpa: string;
    businessName?: string;
    merchantCode?: string;
    language?: string;
    ownerPin?: string;
    pairingCode?: string;
    rawQrUri?: string;
    linkedAccountLast4?: string;
    qrAllowedPackages?: string[];
    branchNote?: string;
    deviceName?: string;
    deviceId?: string;
    installationId?: string;
    updateMetadata?: boolean;
  },
  token?: string | null
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  created?: boolean;
  subscription?: SubscriptionState | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/merchants/resolve-qr`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data?.requiresPin) {
      throw new QrPinRequiredError(
        data.error || 'Owner PIN required to link this QR',
        { merchantId: data.merchantId, businessName: data.businessName }
      );
    }
    const err = new Error(
      data.error || `Backend QR sync unavailable (HTTP ${res.status})`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

export interface OwnedQrSessionEntry {
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
}

export async function fetchOwnedQrsFromServer(
  baseUrl: string,
  params: { installationId?: string; deviceName?: string },
  token?: string | null
): Promise<{ ownedQrs: OwnedQrSessionEntry[] }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const qs = new URLSearchParams();
  if (params.installationId) qs.set('installationId', params.installationId);
  if (params.deviceName) qs.set('deviceName', params.deviceName);
  const res = await fetchWithTimeout(
    `${cleanUrl}/api/merchants/owned${qs.toString() ? `?${qs.toString()}` : ''}`,
    { headers: authHeaders(token) }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Could not load owned QRs (${res.status})`);
  }
  return { ownedQrs: Array.isArray(data.ownedQrs) ? data.ownedQrs : [] };
}

export async function linkOwnedQrsOnServer(
  baseUrl: string,
  payload: { vpas: string[]; installationId?: string; deviceName?: string },
  token?: string | null
): Promise<{ ownedQrs: OwnedQrSessionEntry[] }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/merchants/owned/link`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Could not sync owned QRs (${res.status})`);
  }
  return { ownedQrs: Array.isArray(data.ownedQrs) ? data.ownedQrs : [] };
}

export async function updateMerchantOnServer(
  baseUrl: string,
  payload: Partial<MerchantProfile> & { regeneratePairingCode?: boolean; ownerPin?: string },
  token?: string | null
): Promise<MerchantProfile> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/merchants/register`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Failed to save merchant settings (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data.merchant;
}

export async function pairByCodeOnServer(
  baseUrl: string,
  pairingCode: string,
  deviceName = 'Cashier Phone',
  deviceId?: string,
  installationId?: string
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/merchants/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairingCode,
      deviceName,
      deviceId,
      installationId,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Invalid pairing code');
  }
  return data;
}

export async function pairByMobileOnServer(
  baseUrl: string,
  mobileNumber: string,
  deviceName = 'Cashier Phone',
  deviceId?: string,
  installationId?: string
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/merchants/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mobileNumber,
      deviceName,
      deviceId,
      installationId,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'No shop found with this mobile number');
  }
  return data;
}

export async function pairCashierOnServer(
  baseUrl: string,
  payload: {
    mobileNumber: string;
    pairingCode: string;
    deviceName?: string;
    deviceId?: string;
    installationId?: string;
  }
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const cleanMobile = payload.mobileNumber.replace(/\D/g, '').slice(-10);
  const cleanCode = payload.pairingCode
    .replace(/[^a-zA-Z0-9]/g, '')
    .trim()
    .toLowerCase();
  const deviceName = payload.deviceName || 'Cashier Phone';

  const res = await fetchWithTimeout(`${cleanUrl}/api/merchants/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cashierPhone: cleanMobile,
      pairingCode: cleanCode,
      deviceName,
      deviceId: payload.deviceId,
      installationId: payload.installationId,
    }),
  });

  if (res.status >= 500) {
    return pairByCodeOnServer(
      baseUrl,
      cleanCode,
      deviceName,
      payload.deviceId,
      payload.installationId
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data.error || 'Invalid pairing code or mobile number'
    );
  }
  return data;
}

export async function sendTestCashierRingOnServer(
  baseUrl: string,
  merchantId: string,
  token?: string | null
): Promise<{ ok: boolean; deliveredDevices: number; pushTokenCount: number }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/devices/test-ring`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ merchantId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to send test ring (${res.status})`);
  }
  return data;
}

export async function checkAdminMobileOnServer(
  baseUrl: string,
  phone: string
): Promise<{ available: boolean; phone: string }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/auth/check-mobile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  }, 15000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Mobile check failed') as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function registerAdminOnServer(
  baseUrl: string,
  payload: {
    name: string;
    phone: string;
    password: string;
    language: string;
    vpa: string;
    rawQrUri?: string;
    merchantCode?: string;
    autopayAppId?: UpiAutopayAppId;
    deviceName?: string;
    deviceId?: string;
    installationId?: string;
  }
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
  ownedQrs?: OwnedQrSessionEntry[];
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Registration failed') as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function loginAdminOnServer(
  baseUrl: string,
  payload: {
    phone: string;
    password: string;
    deviceName?: string;
    deviceId?: string;
    installationId?: string;
  }
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
  ownedQrs?: OwnedQrSessionEntry[];
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Invalid mobile number or password') as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function requestAdminPasswordResetOnServer(
  baseUrl: string,
  phone: string
): Promise<{
  mode: 'otp' | 'vpa';
  phone: string;
  expiresInSeconds?: number;
  devOtpPreview?: string;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/auth/forgot-password/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Could not start password reset') as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function resetAdminPasswordOnServer(
  baseUrl: string,
  payload: {
    phone: string;
    newPassword: string;
    otp?: string;
    vpa?: string;
    deviceName?: string;
    deviceId?: string;
    installationId?: string;
  }
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(`${cleanUrl}/api/auth/forgot-password/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Password reset failed') as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function revokeDeviceOnServer(
  baseUrl: string,
  merchantId: string,
  deviceId: string,
  token?: string | null
): Promise<void> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${cleanUrl}/api/devices/${encodeURIComponent(deviceId)}/revoke`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ merchantId }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not revoke device');
  }
}

export async function assignCashierQrOnServer(
  baseUrl: string,
  payload: {
    deviceId: string;
    currentMerchantId: string;
    targetMerchantId: string;
    currentAuthToken?: string | null;
    targetAuthToken?: string | null;
  }
): Promise<{
  ok: boolean;
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(
    `${cleanUrl}/api/devices/${encodeURIComponent(payload.deviceId)}/assign-qr`,
    {
      method: 'POST',
      headers: authHeaders(payload.currentAuthToken),
      body: JSON.stringify({
        merchantId: payload.currentMerchantId,
        targetMerchantId: payload.targetMerchantId,
        ...(payload.targetAuthToken ? { targetAuthToken: payload.targetAuthToken } : {}),
      }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Could not assign QR (${res.status})`);
  }
  return data;
}

export async function fetchCashierAssignmentOnServer(
  baseUrl: string,
  token?: string | null,
  deviceId?: string | null
): Promise<{
  merchant: MerchantProfile;
  device: RegisteredDevice;
  token: string;
  subscription?: SubscriptionState | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
  const res = await fetchWithTimeout(`${cleanUrl}/api/cashier/assignment${qs}`, {
    headers: authHeaders(token),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data.error || `Failed to load assigned QR (${res.status})`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function updateCashierDeviceSettingsOnServer(
  baseUrl: string,
  payload: {
    deviceId: string;
    merchantId: string;
    hideTotals: boolean;
  },
  token?: string | null
): Promise<{ ok: boolean; device: RegisteredDevice }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(
    `${cleanUrl}/api/devices/${encodeURIComponent(payload.deviceId)}/settings`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        merchantId: payload.merchantId,
        hideTotals: payload.hideTotals,
      }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Could not update cashier settings (${res.status})`);
  }
  return data;
}

export async function triggerSimulatedPayment(
  baseUrl: string,
  payload: {
    merchantId: string;
    amount: number;
    payerName?: string;
    appName?: string;
  },
  token?: string | null
): Promise<{ transaction: PaymentTransaction; deliveredDevices: number }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${cleanUrl}/api/payments/simulate`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Simulation failed');
  }
  return data;
}

export async function registerExpoPushToken(
  baseUrl: string,
  merchantId: string,
  token: string,
  deviceName: string,
  authToken?: string | null,
  deviceId?: string | null
): Promise<void> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  await fetch(`${cleanUrl}/api/devices/push-token`, {
    method: 'POST',
    headers: authHeaders(authToken),
    body: JSON.stringify({
      merchantId,
      token,
      deviceName,
      ...(deviceId ? { deviceId } : {}),
    }),
  });
}

export async function fetchCurrentSubscriptionFromServer(
  baseUrl: string,
  merchantId: string,
  authToken?: string | null
): Promise<{
  merchantId?: string;
  subscription: SubscriptionState | null;
  razorpayConfigured: boolean;
  keyId: string | null;
}> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(
    `${cleanUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(merchantId)}`,
    { headers: authHeaders(authToken) }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load subscription (${res.status})`);
  }
  return data;
}

export async function createRazorpayCheckoutOnServer(
  baseUrl: string,
  payload: {
    merchantId: string;
    planId: 'monthly' | 'quarterly' | 'annual';
    billingMode: SubscriptionBillingMode;
    preferredMethod: PaymentMethodPreference;
    preferredUpiApp: UpiAutopayAppId;
    startWithTrial?: boolean;
    amountOverride?: number;
    creditApplied?: number;
  },
  authToken?: string | null
): Promise<
  RazorpayServerCheckoutPayload & {
    ok: boolean;
    subscription: SubscriptionState;
  }
> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(
    `${cleanUrl}/api/subscriptions/razorpay/checkout`,
    {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data.error || `Could not start Razorpay checkout (${res.status})`
    ) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function verifyRazorpayPaymentOnServer(
  baseUrl: string,
  payload: {
    merchantId: string;
    planId: 'monthly' | 'quarterly' | 'annual';
    billingMode: SubscriptionBillingMode;
    preferredMethod: PaymentMethodPreference;
    preferredUpiApp: UpiAutopayAppId;
    startWithTrial?: boolean;
    amountRupees?: number;
    creditApplied?: number;
    razorpay_payment_id: string;
    razorpay_subscription_id?: string;
    razorpay_order_id?: string;
    razorpay_signature: string;
  },
  authToken?: string | null
): Promise<{ ok: boolean; subscription: SubscriptionState }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(
    `${cleanUrl}/api/subscriptions/razorpay/verify`,
    {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Payment verification failed (${res.status})`);
  }
  return data;
}

export async function updateSubscriptionPreferencesOnServer(
  baseUrl: string,
  payload: {
    merchantId: string;
    billingMode?: SubscriptionBillingMode;
    preferredMethod?: PaymentMethodPreference;
    autopayAppId?: UpiAutopayAppId;
    reminderEnabled?: boolean;
    action?: 'pause' | 'resume' | 'cancel';
  },
  authToken?: string | null
): Promise<{ ok: boolean; subscription: SubscriptionState }> {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const res = await fetchWithTimeout(
    `${cleanUrl}/api/subscriptions/preferences`,
    {
      method: 'POST',
      headers: authHeaders(authToken),
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Could not update subscription preferences (${res.status})`);
  }
  return data;
}
