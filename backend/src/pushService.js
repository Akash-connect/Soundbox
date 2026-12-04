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

export async function dispatchPushAlerts(tokens, transaction, config = {}) {
  if (!Array.isArray(tokens) || tokens.length === 0) return;

  const expoTokens = [];
  const fcmTokens = [];
  for (const t of tokens) {
    if (typeof t.token !== 'string') continue;
    if (t.token.startsWith('ExponentPushToken[')) {
      expoTokens.push(t.token);
    } else if (t.token.length > 20) {
      fcmTokens.push(t.token);
    }
  }

  if (expoTokens.length > 0) {
    const messages = expoTokens.map((to) => ({
      to,
      sound: 'default',
      priority: 'high',
      mutableContent: true,
      _contentAvailable: true,
      title: `Received ₹${transaction.amount} via ${transaction.appName}`,
      body: `From ${transaction.payerName} • UTR ${transaction.utr}`,
      data: { type: 'PAYMENT_RECEIVED', transaction },
    }));

    fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    }).catch((err) => {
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
        fcmTokens.map((token) =>
          fetch(endpoint, {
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
                      'mutable-content': 1,
                      'content-available': 1,
                      sound: 'default',
                    },
                  },
                },
                data: {
                  type: 'PAYMENT_RECEIVED',
                  merchantId: String(transaction.merchantId),
                  amount: String(transaction.amount),
                  appName: String(transaction.appName || 'UPI'),
                  payerName: String(transaction.payerName || 'Customer'),
                  utr: String(transaction.utr || ''),
                },
              },
            }),
          })
        )
      );
    } catch (err) {
      logger.warn({ err: err.message }, 'FCM v1 push delivery failed');
    }
  }
}
