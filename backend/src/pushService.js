import crypto from 'node:crypto';
import { logger } from './logger.js';

let cachedAccessToken = null;
let cachedTokenExpiresAt = 0;

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export async function getFcmAccessToken({ clientEmail, privateKey }) {
  if (cachedAccessToken && Date.now() < cachedTokenExpiresAt - 60000) {
    return cachedAccessToken;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );

  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = signer
    .sign(privateKey.replaceAll('\\n', '\n'))
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

  const assertion = `${signingInput}.${signature}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });

  if (!res.ok) {
    throw new Error(`FCM OAuth token exchange failed (${res.status})`);
  }
  const data = await res.json();
  cachedAccessToken = data.access_token;
  cachedTokenExpiresAt = Date.now() + (Number(data.expires_in || 3600) * 1000);
  return cachedAccessToken;
}

export function buildPaymentPushData(transaction = {}) {
  return {
    type: 'PAYMENT_RECEIVED',
    id: String(transaction.id || ''),
    txId: String(transaction.id || ''),
    merchantId: String(transaction.merchantId || ''),
    amount: String(transaction.amount ?? ''),
    currency: String(transaction.currency || 'INR'),
    appName: String(transaction.appName || 'UPI'),
    payerName: String(transaction.payerName || 'Customer'),
    payerVpa: String(transaction.payerVpa || ''),
    utr: String(transaction.utr || ''),
    source: String(transaction.source || 'cloud-sync'),
    branchNote: String(transaction.branchNote || ''),
    createdAt: String(transaction.createdAt || ''),
  };
}

function isUnregisteredFcmError(statusCode, bodyText) {
  if (statusCode === 404) return true;
  if (!bodyText) return false;
  try {
    const parsed = JSON.parse(bodyText);
    const details = parsed?.error?.details;
    if (Array.isArray(details)) {
      for (const detail of details) {
        if (detail?.errorCode === 'UNREGISTERED') return true;
      }
    }
    const status = String(parsed?.error?.status || '');
    if (status === 'NOT_FOUND' || status === 'UNREGISTERED') return true;
  } catch {
    if (bodyText.includes('UNREGISTERED')) return true;
  }
  return false;
}

export async function dispatchPushAlerts(tokens, transaction, config = {}) {
  if (!Array.isArray(tokens) || tokens.length === 0) return;

  const expoTokens = [];
  const fcmTokens = [];
  for (const t of tokens) {
    if (typeof t.token !== 'string') continue;
    const clean = t.token.trim();
    if (!clean) continue;
    if (clean.startsWith('ExponentPushToken[')) {
      if (!expoTokens.includes(clean)) expoTokens.push(clean);
    } else if (clean.length > 20) {
      if (!fcmTokens.includes(clean)) fcmTokens.push(clean);
    }
  }

  const flatData = buildPaymentPushData(transaction);
  const onInvalidToken =
    typeof config.onInvalidToken === 'function' ? config.onInvalidToken : null;

  if (expoTokens.length > 0) {
    // Silent high-priority data-only wakeup so Android SoundboxFirebaseMessagingService
    // and expo-notifications can both read payment fields without posting visible alerts.
    const messages = expoTokens.map((to) => ({
      to,
      priority: 'high',
      ttl: 60,
      _contentAvailable: true,
      data: { ...flatData, transaction },
    }));

    fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    })
      .then(async (res) => {
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          logger.warn({ status: res.status, text: text.slice(0, 200) }, 'Expo push HTTP error');
          return;
        }
        const payload = await res.json().catch(() => null);
        const tickets = Array.isArray(payload?.data) ? payload.data : [];
        for (let i = 0; i < tickets.length; i += 1) {
          const ticket = tickets[i];
          if (ticket?.status === 'error') {
            const errCode = ticket?.details?.error;
            logger.warn(
              { errCode, message: ticket?.message },
              'Expo push ticket rejected'
            );
            if (errCode === 'DeviceNotRegistered' && onInvalidToken && expoTokens[i]) {
              void Promise.resolve(onInvalidToken(expoTokens[i])).catch(() => {});
            }
          }
        }
      })
      .catch((err) => {
        logger.warn({ err: err.message }, 'Expo push delivery failed');
      });
  }

  if (
    fcmTokens.length > 0 &&
    config.firebaseProjectId &&
    config.firebaseClientEmail &&
    config.firebasePrivateKey
  ) {
    try {
      const accessToken = await getFcmAccessToken({
        clientEmail: config.firebaseClientEmail,
        privateKey: config.firebasePrivateKey,
      });

      const endpoint = `https://fcm.googleapis.com/v1/projects/${config.firebaseProjectId}/messages:send`;
      await Promise.allSettled(
        fcmTokens.map(async (token) => {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token,
                android: {
                  priority: 'high',
                  ttl: '60s',
                },
                apns: {
                  headers: { 'apns-priority': '10' },
                  payload: {
                    aps: {
                      'content-available': 1,
                    },
                  },
                },
                data: flatData,
              },
            }),
          });
          if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            logger.warn(
              { status: res.status, body: errBody.slice(0, 200) },
              'FCM v1 message rejected'
            );
            if (isUnregisteredFcmError(res.status, errBody) && onInvalidToken) {
              void Promise.resolve(onInvalidToken(token)).catch(() => {});
            }
          }
        })
      );
    } catch (err) {
      logger.warn({ err: err.message }, 'FCM v1 push delivery failed');
    }
  }
}
