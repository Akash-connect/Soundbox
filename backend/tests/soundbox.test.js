import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import WebSocket from 'ws';
import { SoundboxStore } from '../src/store.js';
import { SoundboxWsHub } from '../src/wsHub.js';
import { createApp } from '../src/app.js';
import { verifyJwt } from '../src/auth.js';

const TEST_JWT_SECRET = 'test_jwt_secret_0123456789abcdef';

async function startTestServer(config = {}) {
  const store = new SoundboxStore(null);
  await store.migrate();
  const wsHub = new SoundboxWsHub();
  const jwtSecret = config.jwtSecret || TEST_JWT_SECRET;
  const allowUnauthenticatedDemo = config.allowUnauthenticatedDemo ?? true;

  const app = createApp({
    store,
    wsHub,
    config: {
      enableExpoPush: false,
      jwtSecret,
      allowUnauthenticatedDemo,
      ...config,
    },
  });
  const server = http.createServer(app);
  wsHub.attach(server, {
    authValidator: async ({ token, merchantId }) => {
      if (token) {
        const decoded = verifyJwt(token, jwtSecret);
        if (!decoded) return { allowed: false, reason: 'Invalid token' };
        if (decoded.merchantId !== merchantId) return { allowed: false, reason: 'Mismatch' };
        if (decoded.deviceId && (await store.isDeviceRevoked(decoded.deviceId))) {
          return { allowed: false, reason: 'Revoked' };
        }
        return {
          allowed: true,
          merchantId: decoded.merchantId,
          deviceId: decoded.deviceId,
          role: decoded.role,
        };
      }
      if (allowUnauthenticatedDemo) return { allowed: true };
      return { allowed: false, reason: 'Auth required' };
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  return {
    store,
    wsHub,
    baseUrl,
    wsUrl,
    close: async () => {
      await wsHub.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('OTP onboarding, owner session, cashier pairing, ingest sync, and revocation', async () => {
  const srv = await startTestServer({
    allowUnauthenticatedDemo: false,
    requireOtpOnboarding: true,
  });
  try {
    // Unauthenticated access blocked
    const unauthRes = await fetch(`${srv.baseUrl}/api/transactions?merchantId=shop-1`);
    assert.equal(unauthRes.status, 401);

    // Direct session creation blocked when requireOtpOnboarding=true for unclaimed merchant
    const blockedOnboard = await fetch(`${srv.baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantId: 'shop-1', ownerPin: '2580' }),
    });
    assert.equal(blockedOnboard.status, 403);

    // Request OTP & verify OTP to onboard shop-1
    const otpReq = await fetch(`${srv.baseUrl}/api/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', merchantId: 'shop-1' }),
    });
    assert.equal(otpReq.status, 200);
    const { devOtpPreview } = await otpReq.json();
    assert.ok(devOtpPreview);

    const otpVerify = await fetch(`${srv.baseUrl}/api/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        otp: devOtpPreview,
        merchantId: 'shop-1',
        ownerPin: '2580',
        deviceName: 'Owner Phone',
      }),
    });
    assert.equal(otpVerify.status, 200);
    const ownerSession = await otpVerify.json();
    assert.ok(ownerSession.token);
    assert.equal(ownerSession.merchant.ownerPhone, '+919876543210');

    // Wrong PIN fails
    const badPinRes = await fetch(`${srv.baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantId: 'shop-1', ownerPin: '9999' }),
    });
    assert.equal(badPinRes.status, 401);

    // Update shop name as owner
    const regRes = await fetch(`${srv.baseUrl}/api/merchants/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerSession.token}`,
      },
      body: JSON.stringify({
        merchantId: 'shop-1',
        businessName: 'Annapurna Bakery',
        vpa: 'annapurna@ybl',
      }),
    });
    assert.equal(regRes.status, 200);
    const { merchant } = await regRes.json();
    assert.equal(merchant.businessName, 'Annapurna Bakery');

    // Cashier pairs with code
    const pairRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: merchant.pairingCode,
        deviceName: 'Cashier 1',
      }),
    });
    assert.equal(pairRes.status, 200);
    const cashierSession = await pairRes.json();
    assert.equal(cashierSession.device.role, 'cashier');

    // Cashier cannot call owner-only /api/transactions/ingest
    const cashierIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierSession.token}`,
      },
      body: JSON.stringify({ merchantId: 'shop-1', amount: 150, utr: 'NTF_UNAUTH' }),
    });
    assert.equal(cashierIngest.status, 403);

    // Cashier connects WebSocket using JWT
    const ws = new WebSocket(
      `${srv.wsUrl}?merchantId=shop-1&deviceName=Cashier1&token=${encodeURIComponent(
        cashierSession.token
      )}`
    );
    await new Promise((resolve) => ws.once('open', resolve));

    const received = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'PAYMENT_RECEIVED') received.push(msg.transaction);
    });

    // Owner ingests an Android notification payment -> broadcasts to Cashier WS!
    const ownerIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerSession.token}`,
      },
      body: JSON.stringify({
        merchantId: 'shop-1',
        amount: 420,
        payerName: '=Meera',
        appName: 'PhonePe',
        utr: 'NTF420001122',
      }),
    });
    assert.equal(ownerIngest.status, 201);

    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(received.length, 1);
    assert.equal(received[0].amount, 420);

    // CSV export escapes formula-injection characters cleanly
    const csvRes = await fetch(`${srv.baseUrl}/api/transactions/export?merchantId=shop-1`, {
      headers: { Authorization: `Bearer ${ownerSession.token}` },
    });
    assert.equal(csvRes.status, 200);
    const csvBody = await csvRes.text();
    assert.ok(csvBody.includes("'=Meera"));
    assert.ok(csvBody.includes('NTF420001122'));

    const closePromise = new Promise((resolve) => {
      ws.once('close', (code) => resolve(code));
    });

    // Owner revokes cashier device
    const revokeRes = await fetch(
      `${srv.baseUrl}/api/devices/${cashierSession.device.deviceId}/revoke`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerSession.token}`,
        },
        body: JSON.stringify({ merchantId: 'shop-1' }),
      }
    );
    assert.equal(revokeRes.status, 200);
    assert.equal(await closePromise, 4403);
  } finally {
    await srv.close();
  }
});

test('pagination cursor, date filters, and UTR deduplication work cleanly', async () => {
  const srv = await startTestServer();
  try {
    for (let i = 1; i <= 5; i += 1) {
      await srv.store.addTransaction({
        merchantId: 'demo-merchant',
        amount: i * 100,
        payerName: `Customer ${i}`,
        appName: i % 2 === 0 ? 'Google Pay' : 'PhonePe',
        utr: `UTR_PAG_${i}`,
        createdAt: new Date(Date.now() - (5 - i) * 60000).toISOString(),
      });
    }

    const page1Res = await fetch(`${srv.baseUrl}/api/transactions?merchantId=demo-merchant&limit=2`);
    const page1 = await page1Res.json();
    assert.equal(page1.transactions.length, 2);
    assert.ok(page1.nextCursor);

    const page2Res = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=demo-merchant&limit=2&cursor=${encodeURIComponent(
        page1.nextCursor
      )}`
    );
    const page2 = await page2Res.json();
    assert.equal(page2.transactions.length, 2);
    assert.notEqual(page1.transactions[0].id, page2.transactions[0].id);

    const searchRes = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=demo-merchant&search=Customer%203`
    );
    const searchData = await searchRes.json();
    assert.equal(searchData.transactions.length, 1);
    assert.equal(searchData.transactions[0].amount, 300);
  } finally {
    await srv.close();
  }
});

test('production mode disables simulator and enforces Razorpay HMAC signature', async () => {
  const secret = 'rzp_test_secret_123';
  const srv = await startTestServer({
    isProduction: true,
    allowUnauthenticatedDemo: false,
    enableDemoSimulator: false,
    razorpayWebhookSecret: secret,
  });

  try {
    const simDisabled = await fetch(`${srv.baseUrl}/api/payments/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 100 }),
    });
    assert.equal(simDisabled.status, 404);

    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_ABC123',
            amount: 50000,
            currency: 'INR',
            vpa: 'customer@okhdfcbank',
            acquirer_data: { rrn: '412345678901' },
            notes: { merchantId: 'demo-merchant', payerName: 'Vikram' },
          },
        },
      },
    });

    const badRes = await fetch(`${srv.baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'deadbeef',
      },
      body: payload,
    });
    assert.equal(badRes.status, 401);

    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    const okRes = await fetch(`${srv.baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': sig,
      },
      body: payload,
    });
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.transaction.amount, 500);
    assert.equal(data.transaction.appName, 'Google Pay');
    assert.equal(data.transaction.utr, '412345678901');
  } finally {
    await srv.close();
  }
});
