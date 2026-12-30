import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import WebSocket from 'ws';
import { SoundboxStore } from '../src/store.js';
import { SoundboxWsHub } from '../src/wsHub.js';
import { createApp } from '../src/app.js';
import { signJwt, verifyJwt } from '../src/auth.js';
import { RazorpayBillingClient } from '../src/razorpayService.js';
import { buildPaymentPushData, dispatchPushAlerts } from '../src/pushService.js';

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
        if (decoded.deviceId && (await store.isDeviceRevoked(decoded.deviceId))) {
          return { allowed: false, reason: 'Revoked' };
        }
        const liveDevice = decoded.deviceId ? await store.getDeviceById(decoded.deviceId) : null;
        if (
          liveDevice?.role === 'cashier' &&
          liveDevice.merchantId !== merchantId &&
          decoded.merchantId === merchantId
        ) {
          const [merchant, subscription] = await Promise.all([
            store.getOrCreateMerchant(liveDevice.merchantId),
            store.getMerchantSubscription
              ? store.getMerchantSubscription(liveDevice.merchantId)
              : null,
          ]);
          const freshToken = signJwt(
            {
              merchantId: liveDevice.merchantId,
              deviceId: liveDevice.deviceId,
              role: 'cashier',
            },
            jwtSecret
          );
          return {
            allowed: true,
            merchantId: liveDevice.merchantId,
            deviceId: liveDevice.deviceId,
            role: 'cashier',
            reassignedAssignment: {
              ok: true,
              merchant,
              device: liveDevice,
              token: freshToken,
              subscription,
            },
          };
        }
        const effectiveMerchantId =
          liveDevice?.role === 'cashier' ? liveDevice.merchantId : decoded.merchantId;
        if (effectiveMerchantId !== merchantId) return { allowed: false, reason: 'Mismatch' };
        return {
          allowed: true,
          merchantId: effectiveMerchantId,
          deviceId: decoded.deviceId,
          role: liveDevice?.role || decoded.role,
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

    // Direct session creation blocked when unauthenticated with allowUnauthenticatedDemo=false
    const blockedOnboard = await fetch(`${srv.baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantId: 'shop-1', ownerPin: '2580' }),
    });
    assert.equal(blockedOnboard.status, 401);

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

test('Option B auto-syncs multiple devices on same QR VPA and enforces optional Owner PIN', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    // 1. Phone 1 registers myshop@ybl without PIN
    const p1Res = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'myshop@ybl',
        businessName: 'My Tea Stall',
        deviceName: 'Phone 1',
      }),
    });
    assert.equal(p1Res.status, 200);
    const p1 = await p1Res.json();
    assert.ok(p1.merchant.merchantId.startsWith('qr_'));
    assert.equal(p1.created, true);

    // 2. Phone 2 scans same QR (mixed case) -> automatically joins same channel without PIN
    const p2Res = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'MyShop@YBL',
        deviceName: 'Phone 2',
      }),
    });
    assert.equal(p2Res.status, 200);
    const p2 = await p2Res.json();
    assert.equal(p2.merchant.merchantId, p1.merchant.merchantId);
    assert.equal(p2.merchant.businessName, 'My Tea Stall');
    assert.equal(p2.created, false);

    // 3. Connect both devices over WebSocket & confirm simultaneous PAYMENT_RECEIVED delivery
    const ws1 = new WebSocket(
      `${srv.wsUrl}?merchantId=${p1.merchant.merchantId}&deviceId=${p1.device.deviceId}&token=${encodeURIComponent(p1.token)}`
    );
    const ws2 = new WebSocket(
      `${srv.wsUrl}?merchantId=${p2.merchant.merchantId}&deviceId=${p2.device.deviceId}&token=${encodeURIComponent(p2.token)}`
    );
    await Promise.all([
      new Promise((r) => ws1.once('open', r)),
      new Promise((r) => ws2.once('open', r)),
    ]);

    const got1 = [];
    const got2 = [];
    ws1.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'PAYMENT_RECEIVED') got1.push(m.transaction);
    });
    ws2.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'PAYMENT_RECEIVED') got2.push(m.transaction);
    });

    const ingestRes = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${p1.token}`,
      },
      body: JSON.stringify({
        merchantId: p1.merchant.merchantId,
        amount: 250,
        payerName: 'Anita',
        appName: 'PhonePe',
        utr: 'SHAREDQR001',
      }),
    });
    assert.equal(ingestRes.status, 201);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(got1.length, 1);
    assert.equal(got2.length, 1);
    assert.equal(got2[0].amount, 250);

    ws1.close();
    ws2.close();

    // 4. Phone 1 sets an Owner PIN on a new PIN-protected QR -> Phone 3 must provide matching PIN
    const locked1Res = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'lockedshop@okaxis',
        businessName: 'Locked Mart',
        ownerPin: '4321',
        deviceName: 'Owner Phone',
      }),
    });
    assert.equal(locked1Res.status, 200);
    const locked1 = await locked1Res.json();
    assert.equal(locked1.merchant.hasOwnerPin, true);

    const noPinRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'lockedshop@okaxis',
        deviceName: 'Phone 3',
      }),
    });
    assert.equal(noPinRes.status, 401);
    const noPinData = await noPinRes.json();
    assert.equal(noPinData.requiresPin, true);

    const wrongPinRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'lockedshop@okaxis',
        ownerPin: '9999',
        deviceName: 'Phone 3',
      }),
    });
    assert.equal(wrongPinRes.status, 401);

    const okPinRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'lockedshop@okaxis',
        ownerPin: '4321',
        deviceName: 'Phone 3',
      }),
    });
    assert.equal(okPinRes.status, 200);
    const okPinData = await okPinRes.json();
    assert.equal(okPinData.merchant.merchantId, locked1.merchant.merchantId);
  } finally {
    await srv.close();
  }
});

test('Fixed non-expiring pairing code shares full QR profile across accounts in real time', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    // 1. Account 1 adds real QR with rawQrUri, linkedAccountLast4, qrAllowedPackages, and Owner PIN
    const rawQrUri =
      'upi://pay?pa=realvendor@okicici&pn=Real%20Vendor%20Mart&mc=5411&mode=02&orgid=159002';
    const createRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'realvendor@okicici',
        businessName: 'Real Vendor Mart',
        ownerPin: '7788',
        rawQrUri,
        linkedAccountLast4: '4321',
        qrAllowedPackages: ['com.google.android.apps.nbu.paisa.user'],
        deviceName: 'Owner Main Phone',
      }),
    });
    assert.equal(createRes.status, 200);
    const created = await createRes.json();
    assert.equal(created.status, undefined);
    assert.match(created.merchant.pairingCode, /^[a-z]{2}\d{4}$/);
    assert.equal(created.merchant.pairingCodeExpiresAt, null);
    assert.equal(created.merchant.rawQrUri, rawQrUri);
    assert.equal(created.merchant.linkedAccountLast4, '4321');
    assert.deepEqual(created.merchant.qrAllowedPackages, [
      'com.google.android.apps.nbu.paisa.user',
    ]);

    // 2. Owner sets custom fixed 6-digit pairing code "654321"
    const customCodeRes = await fetch(`${srv.baseUrl}/api/merchants/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({
        merchantId: created.merchant.merchantId,
        pairingCode: '654321',
      }),
    });
    assert.equal(customCodeRes.status, 200);
    const updatedShop = await customCodeRes.json();
    assert.equal(updatedShop.merchant.pairingCode, '654321');
    assert.equal(updatedShop.merchant.pairingCodeExpiresAt, null);

    // Duplicate fixed pairing code on another shop must return 409 Conflict
    const secondShopRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'othervendor@ybl',
        businessName: 'Other Vendor',
        pairingCode: '654321',
      }),
    });
    assert.equal(secondShopRes.status, 409);

    // Simulate old/backdated expires timestamp -> fixed pairing code must NEVER expire
    srv.store.data.merchants[created.merchant.merchantId].pairingCodeExpiresAt =
      new Date(Date.now() - 86400_000).toISOString();

    // Admin records a payment BEFORE cashier pairs so we verify cashier gets connected QR history
    const prePairIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({
        merchantId: created.merchant.merchantId,
        amount: 150,
        payerName: 'Old Customer',
        appName: 'Google Pay',
        utr: 'PREPAIR150',
      }),
    });
    assert.equal(prePairIngest.status, 201);

    // 3. Another user pairs using fixed pairing code -> ALWAYS strict cashier role + sees connected QR & history
    const pairRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: '654321',
        ownerPin: '7788',
        role: 'owner',
        deviceName: 'Staff Phone 2',
      }),
    });
    assert.equal(pairRes.status, 200);
    const paired = await pairRes.json();
    assert.equal(paired.merchant.merchantId, created.merchant.merchantId);
    assert.equal(paired.merchant.rawQrUri, rawQrUri);
    assert.equal(paired.merchant.linkedAccountLast4, '4321');
    assert.deepEqual(paired.merchant.qrAllowedPackages, [
      'com.google.android.apps.nbu.paisa.user',
    ]);
    assert.equal(paired.device.role, 'cashier');

    // Paired cashier cannot edit shop settings or ingest payments (admin only)
    const cashierEdit = await fetch(`${srv.baseUrl}/api/merchants/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paired.token}`,
      },
      body: JSON.stringify({
        merchantId: created.merchant.merchantId,
        businessName: 'Hijacked Shop',
      }),
    });
    assert.equal(cashierEdit.status, 403);

    // Paired cashier CAN read full connected QR history
    const cashierHistRes = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${created.merchant.merchantId}`,
      { headers: { Authorization: `Bearer ${paired.token}` } }
    );
    assert.equal(cashierHistRes.status, 200);
    const cashierHist = await cashierHistRes.json();
    assert.equal(cashierHist.transactions.length, 1);
    assert.equal(cashierHist.transactions[0].utr, 'PREPAIR150');

    // 4. Connect paired device on WS -> receives owner ingest payment immediately
    const wsPaired = new WebSocket(
      `${srv.wsUrl}?merchantId=${paired.merchant.merchantId}&deviceId=${paired.device.deviceId}&token=${encodeURIComponent(paired.token)}`
    );
    await new Promise((r) => wsPaired.once('open', r));
    const gotPaired = [];
    wsPaired.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'PAYMENT_RECEIVED') gotPaired.push(m.transaction);
    });

    const ingestRes = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({
        merchantId: created.merchant.merchantId,
        amount: 399,
        payerName: 'Vikram',
        appName: 'Google Pay',
        utr: 'FIXEDPAIR399',
      }),
    });
    assert.equal(ingestRes.status, 201);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(gotPaired.length, 1);
    assert.equal(gotPaired[0].amount, 399);
    wsPaired.close();
  } finally {
    await srv.close();
  }
});

test('Single UPI payment collapses duplicate fallback UTR & companion Bank SMS while allowing distinct payments', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    const ownerRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'singlepay@okicici',
        businessName: 'Single Pay Shop',
        deviceName: 'Admin Phone',
      }),
    });
    assert.equal(ownerRes.status, 200);
    const owner = await ownerRes.json();

    const pairRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: owner.merchant.pairingCode,
        deviceName: 'Cashier Phone',
      }),
    });
    assert.equal(pairRes.status, 200);
    const cashier = await pairRes.json();

    const wsCashier = new WebSocket(
      `${srv.wsUrl}?merchantId=${cashier.merchant.merchantId}&deviceId=${cashier.device.deviceId}&token=${encodeURIComponent(cashier.token)}`
    );
    await new Promise((r) => wsCashier.once('open', r));

    const cashierAlerts = [];
    wsCashier.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'PAYMENT_RECEIVED') cashierAlerts.push(m.transaction);
    });

    const now = Date.now();
    // 1a. Native PhonePe Push arrives without explicit UTR
    const first = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        amount: 250,
        payerName: 'Rohan',
        appName: 'PhonePe',
        utr: `NTF${String(now).slice(-10)}`,
        createdAt: new Date(now).toISOString(),
      }),
    });
    assert.equal(first.status, 201);

    // 1b. Companion duplicate signal with another synthetic UTR 1s later -> collapsed!
    const dupSynthetic = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        amount: 250,
        payerName: 'Rohan',
        appName: 'PhonePe',
        utr: `NTF${String(now + 999).slice(-10)}`,
        createdAt: new Date(now + 1000).toISOString(),
      }),
    });
    assert.equal(dupSynthetic.status, 200);
    assert.equal((await dupSynthetic.json()).isDuplicate, true);

    // 1c. Companion Bank SMS with real 12-digit UTR arriving 15s later -> ALSO collapsed!
    const dupBankSms = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        amount: 250,
        payerName: 'Customer',
        appName: 'Bank SMS',
        utr: '612345678901',
        createdAt: new Date(now + 15_000).toISOString(),
      }),
    });
    assert.equal(dupBankSms.status, 200);
    assert.equal((await dupBankSms.json()).isDuplicate, true);

    // 2. Two genuinely separate ₹100 payments with distinct explicit UTRs must BOTH succeed!
    const real1 = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        amount: 100,
        payerName: 'Customer',
        appName: 'PhonePe',
        utr: '700000000001',
        createdAt: new Date(now + 20_000).toISOString(),
      }),
    });
    assert.equal(real1.status, 201);

    const real2 = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        amount: 100,
        payerName: 'Customer',
        appName: 'PhonePe',
        utr: '700000000002',
        createdAt: new Date(now + 25_000).toISOString(),
      }),
    });
    assert.equal(real2.status, 201);

    await new Promise((r) => setTimeout(r, 80));

    // Cashier received strictly 3 alerts (250 once + 100 #1 + 100 #2), NOT 5!
    assert.equal(cashierAlerts.length, 3);

    const histRes = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${owner.merchant.merchantId}`,
      { headers: { Authorization: `Bearer ${cashier.token}` } }
    );
    const hist = await histRes.json();
    assert.equal(hist.transactions.length, 3);

    wsCashier.close();
  } finally {
    await srv.close();
  }
});

test('Admin registration with mobile & password + two-role login (Admin phone/pass vs Cashier pairing code)', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    // 1. Mobile check & validation
    const badCheck = await fetch(`${srv.baseUrl}/api/auth/check-mobile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '12345' }),
    });
    assert.equal(badCheck.status, 400);

    const okCheck = await fetch(`${srv.baseUrl}/api/auth/check-mobile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234' }),
    });
    assert.equal(okCheck.status, 200);
    assert.equal((await okCheck.json()).available, true);

    // 2. Weak password rejected
    const weakPwd = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Ganesh Kirana',
        phone: '9876501234',
        password: '123',
        language: 'mr-IN',
        vpa: 'ganeshkirana@ybl',
      }),
    });
    assert.equal(weakPwd.status, 400);

    // 3. Register new Admin account
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Ganesh Kirana',
        phone: '9876501234',
        password: 'ShopPass@123',
        language: 'mr-IN',
        vpa: 'ganeshkirana@ybl',
        deviceName: 'Owner Counter',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.equal(regData.merchant.businessName, 'Ganesh Kirana');
    assert.equal(regData.merchant.vpa, 'ganeshkirana@ybl');
    assert.equal(regData.merchant.language, 'mr-IN');
    assert.equal(regData.merchant.ownerPhone, '+919876501234');
    assert.equal(regData.merchant.ownerPasswordHash, undefined);
    assert.equal(regData.device.role, 'owner');
    assert.match(regData.merchant.pairingCode, /^[a-z]{2}\d{4}$/);

    // Duplicate mobile registration rejected with 409
    const dupPhoneCheck = await fetch(`${srv.baseUrl}/api/auth/check-mobile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+91 9876501234' }),
    });
    assert.equal(dupPhoneCheck.status, 409);

    // 4. Admin login with wrong password fails
    const badLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234', password: 'WrongPassword' }),
    });
    assert.equal(badLogin.status, 401);

    // 5. Admin login with mobile & password succeeds with owner role
    const adminLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234', password: 'ShopPass@123' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminData = await adminLogin.json();
    assert.equal(adminData.device.role, 'owner');
    assert.equal(adminData.merchant.merchantId, regData.merchant.merchantId);

    // 6. Cashier login with pairing code strictly returns cashier role
    const cashierPair = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: regData.merchant.pairingCode }),
    });
    assert.equal(cashierPair.status, 200);
    const cashierData = await cashierPair.json();
    assert.equal(cashierData.device.role, 'cashier');
    assert.equal(cashierData.merchant.merchantId, regData.merchant.merchantId);

    // 7. Admin Forgot Password flow: request + reset via registered UPI ID
    const resetReq = await fetch(`${srv.baseUrl}/api/auth/forgot-password/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234' }),
    });
    assert.equal(resetReq.status, 200);
    const resetReqBody = await resetReq.json();
    assert.equal(resetReqBody.mode, 'vpa');

    const badReset = await fetch(`${srv.baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876501234',
        vpa: 'wrongshop@ybl',
        newPassword: 'NewShopPass@999',
      }),
    });
    assert.equal(badReset.status, 401);

    const okReset = await fetch(`${srv.baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876501234',
        vpa: 'GANESHKIRANA@YBL',
        newPassword: 'NewShopPass@999',
      }),
    });
    assert.equal(okReset.status, 200);
    const okResetBody = await okReset.json();
    assert.equal(okResetBody.device.role, 'owner');
    assert.ok(okResetBody.token);

    // Old password rejected, new password succeeds
    const oldPwdLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234', password: 'ShopPass@123' }),
    });
    assert.equal(oldPwdLogin.status, 401);

    const newPwdLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234', password: 'NewShopPass@999' }),
    });
    assert.equal(newPwdLogin.status, 200);
  } finally {
    await srv.close();
  }
});

test('Razorpay AutoPay mandate checkout, manual one-time order, HMAC verification, preferences, and webhooks', async () => {
  const razorpayCalls = [];
  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    razorpayCalls.push({ url, method: init.method || 'GET', body });

    if (url.endsWith('/plans?count=50')) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    if (url.endsWith('/plans')) {
      return new Response(
        JSON.stringify({ id: `plan_${body.notes?.bolpaisa_plan || 'x'}` }),
        { status: 200 }
      );
    }
    if (url.endsWith('/subscriptions')) {
      return new Response(
        JSON.stringify({
          id: 'sub_test_autopay_1',
          status: 'created',
          short_url: 'https://rzp.io/i/sub_test_autopay_1',
        }),
        { status: 200 }
      );
    }
    if (url.endsWith('/orders')) {
      return new Response(
        JSON.stringify({
          id: 'order_test_manual_1',
          amount: body.amount,
          currency: 'INR',
        }),
        { status: 200 }
      );
    }
    if (url.includes('/subscriptions/sub_test_autopay_1/')) {
      return new Response(JSON.stringify({ id: 'sub_test_autopay_1', status: 'ok' }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const razorpayBilling = new RazorpayBillingClient({
    keyId: 'rzp_test_key_123',
    keySecret: 'rzp_test_secret_456',
    fetchImpl: mockFetch,
  });

  const srv = await startTestServer({
    allowUnauthenticatedDemo: false,
    razorpayBilling,
    razorpayWebhookSecret: 'wh_sub_secret_789',
  });

  try {
    // Register Shop Owner via QR channel
    const reg = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        businessName: 'Asha Dairy',
        vpa: 'ashadairy@ybl',
        language: 'en-IN',
      }),
    });
    assert.equal(reg.status, 200);
    const { merchant, token } = await reg.json();
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 1. Create ₹0 trial AutoPay mandate via Razorpay
    const checkoutRes = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/checkout`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        planId: 'monthly',
        billingMode: 'autopay',
        preferredMethod: 'upi',
        preferredUpiApp: 'phonepe',
        startWithTrial: true,
      }),
    });
    assert.equal(checkoutRes.status, 200);
    const checkoutData = await checkoutRes.json();
    assert.equal(checkoutData.mode, 'autopay');
    assert.equal(checkoutData.subscriptionId, 'sub_test_autopay_1');
    assert.equal(checkoutData.keyId, 'rzp_test_key_123');

    // 2. Reject invalid HMAC signature
    const badVerify = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/verify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        planId: 'monthly',
        billingMode: 'autopay',
        preferredMethod: 'upi',
        preferredUpiApp: 'phonepe',
        startWithTrial: true,
        razorpay_payment_id: 'pay_trial_1',
        razorpay_subscription_id: 'sub_test_autopay_1',
        razorpay_signature: 'tampered_sig',
      }),
    });
    assert.equal(badVerify.status, 401);

    // 3. Verify valid subscription mandate signature
    const validSubSig = crypto
      .createHmac('sha256', 'rzp_test_secret_456')
      .update('pay_trial_1|sub_test_autopay_1')
      .digest('hex');
    const okVerify = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/verify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        planId: 'monthly',
        billingMode: 'autopay',
        preferredMethod: 'upi',
        preferredUpiApp: 'phonepe',
        startWithTrial: true,
        razorpay_payment_id: 'pay_trial_1',
        razorpay_subscription_id: 'sub_test_autopay_1',
        razorpay_signature: validSubSig,
      }),
    });
    assert.equal(okVerify.status, 200);
    const okVerifyData = await okVerify.json();
    assert.equal(okVerifyData.subscription.status, 'trial');
    assert.equal(okVerifyData.subscription.mandateStatus, 'authenticated');
    assert.equal(okVerifyData.subscription.autopayAppId, 'phonepe');
    assert.equal(okVerifyData.subscription.invoices[0].amount, 0);
    assert.equal(okVerifyData.subscription.invoices[0].status, 'TRIAL');

    // 4. Pause & resume AutoPay preference
    const pauseRes = await fetch(`${srv.baseUrl}/api/subscriptions/preferences`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        action: 'pause',
      }),
    });
    assert.equal(pauseRes.status, 200);
    const pauseData = await pauseRes.json();
    assert.equal(pauseData.subscription.mandateStatus, 'paused');
    assert.equal(pauseData.subscription.autoRenew, false);

    // 5. Switch to Manual One-Time Payment with any payment method (Card) & prorated amount
    const manualCheckout = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/checkout`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        planId: 'annual',
        billingMode: 'manual',
        preferredMethod: 'any',
        preferredUpiApp: 'upi',
        amountOverride: 550,
        creditApplied: 49,
      }),
    });
    assert.equal(manualCheckout.status, 200);
    const manualData = await manualCheckout.json();
    assert.equal(manualData.mode, 'manual');
    assert.equal(manualData.orderId, 'order_test_manual_1');
    assert.equal(manualData.amountPaise, 55000);

    const validOrderSig = crypto
      .createHmac('sha256', 'rzp_test_secret_456')
      .update('order_test_manual_1|pay_annual_manual_1')
      .digest('hex');
    const manualVerify = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/verify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        planId: 'annual',
        billingMode: 'manual',
        preferredMethod: 'card',
        preferredUpiApp: 'upi',
        amountRupees: 550,
        creditApplied: 49,
        razorpay_payment_id: 'pay_annual_manual_1',
        razorpay_order_id: 'order_test_manual_1',
        razorpay_signature: validOrderSig,
      }),
    });
    assert.equal(manualVerify.status, 200);
    const manualVerifyData = await manualVerify.json();
    assert.equal(manualVerifyData.subscription.planId, 'annual');
    assert.equal(manualVerifyData.subscription.billingMode, 'manual');
    assert.equal(manualVerifyData.subscription.autoRenew, false);
    assert.equal(manualVerifyData.subscription.invoices[0].amount, 550);
    assert.equal(manualVerifyData.subscription.invoices[0].creditApplied, 49);

    // 6. Razorpay subscription.charged webhook updates subscription without creating a shop counter transaction
    const subWebhookPayload = {
      event: 'subscription.charged',
      payload: {
        subscription: {
          entity: {
            id: 'sub_test_autopay_1',
            status: 'active',
            current_start: Math.floor(Date.now() / 1000),
            current_end: Math.floor(Date.now() / 1000) + 30 * 86400,
            notes: {
              merchantId: merchant.merchantId,
              planKey: 'monthly',
            },
          },
        },
        payment: {
          entity: {
            id: 'pay_renew_1',
            amount: 7900,
            method: 'upi',
            vpa: 'asha@ybl',
          },
        },
      },
    };
    const rawSubWh = JSON.stringify(subWebhookPayload);
    const subWhSig = crypto
      .createHmac('sha256', 'wh_sub_secret_789')
      .update(rawSubWh)
      .digest('hex');

    const whRes = await fetch(`${srv.baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': subWhSig,
      },
      body: rawSubWh,
    });
    assert.equal(whRes.status, 200);
    const whData = await whRes.json();
    assert.equal(whData.subscriptionEvent, 'subscription.charged');
    assert.equal(whData.subscription.mandateStatus, 'active');

    // Verify shop customer sales ledger was NOT polluted by subscription payments
    const txListRes = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${encodeURIComponent(merchant.merchantId)}`,
      { headers: authHeaders }
    );
    assert.equal(txListRes.status, 200);
    const txListData = await txListRes.json();
    assert.equal(txListData.transactions.length, 0);
    assert.ok(razorpayCalls.some((c) => c.url.includes('/subscriptions/sub_test_autopay_1/pause')));
  } finally {
    await srv.close();
  }
});

test('Cashier single-flow login validates cashier mobile number and shop pairing code', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Shree Tea Stall',
        phone: '9811122233',
        password: 'TeaPassword@1',
        language: 'hi-IN',
        vpa: 'shreetea@ybl',
      }),
    });
    assert.equal(regRes.status, 201);
    const { merchant, token: adminToken } = await regRes.json();
    assert.equal(merchant.ownerPhone, '+919811122233');
    assert.equal(merchant.pairingCode.length, 6);

    // Reject mobile number without pairing code
    const missingCode = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cashierPhone: '9988776655' }),
    });
    assert.equal(missingCode.status, 400);

    // Reject invalid cashier mobile number
    const badMobile = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cashierPhone: '12345',
        pairingCode: merchant.pairingCode,
      }),
    });
    assert.equal(badMobile.status, 400);

    // Reject unknown pairing code even with valid cashier mobile number
    const wrongCode = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cashierPhone: '9988776655',
        pairingCode: 'zz9999',
      }),
    });
    assert.equal(wrongCode.status, 404);

    // Succeed when Cashier enters their own number (different from Admin) and valid shop pairing code
    const okPair = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cashierPhone: '9988776655',
        pairingCode: merchant.pairingCode.toUpperCase(),
        deviceName: 'Counter Cashier 2',
      }),
    });
    assert.equal(okPair.status, 200);
    const pairData = await okPair.json();
    assert.equal(pairData.device.role, 'cashier');
    assert.equal(pairData.device.cashierPhone, '+919988776655');
    assert.equal(pairData.merchant.merchantId, merchant.merchantId);
    assert.ok(pairData.token);

    // Admin device listing also reflects the Cashier's mobile number
    const devRes = await fetch(
      `${srv.baseUrl}/api/devices`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(devRes.status, 200);
    const devData = await devRes.json();
    const cashierDev = devData.devices.find(
      (d) => d.deviceId === pairData.device.deviceId
    );
    assert.ok(cashierDev);
    assert.equal(cashierDev.cashierPhone, '+919988776655');
  } finally {
    await srv.close();
  }
});

test('7-day trial created on register expires cleanly on /api/subscriptions/current until mandate activated', async () => {
  const srv = await startTestServer({
    allowUnauthenticatedDemo: false,
    razorpayWebhookSecret: 'wh_sub_trial_secret',
  });
  try {
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kaveri Bakery',
        phone: '9822001122',
        password: 'BakeryPassword@1',
        language: 'en-IN',
        vpa: 'kaveri@okicici',
      }),
    });
    assert.equal(regRes.status, 201);
    const { merchant, token } = await regRes.json();

    const activeTrialRes = await fetch(
      `${srv.baseUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(activeTrialRes.status, 200);
    const activeTrialData = await activeTrialRes.json();
    assert.equal(activeTrialData.trialEnabled, true);
    assert.equal(activeTrialData.subscription.status, 'trial');
    const trialDays = Math.round(
      (new Date(activeTrialData.subscription.trialEndsAt).getTime() -
        new Date(activeTrialData.subscription.trialStartedAt).getTime()) /
        (24 * 60 * 60 * 1000)
    );
    assert.equal(trialDays, 7);

    // Confirm trial stays active mid-trial (e.g. 4 days remaining)
    const midTrialEndIso = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    await srv.store.upsertMerchantSubscription(merchant.merchantId, {
      trialEndsAt: midTrialEndIso,
      currentPeriodEnd: midTrialEndIso,
    });
    const midTrialRes = await fetch(
      `${srv.baseUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const midTrialData = await midTrialRes.json();
    assert.equal(midTrialData.subscription.status, 'trial');

    // Backdate trial expiry past 7 days in store and confirm GET reconciles to 'expired'
    const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await srv.store.upsertMerchantSubscription(merchant.merchantId, {
      trialEndsAt: pastIso,
      currentPeriodEnd: pastIso,
    });

    const expiredRes = await fetch(
      `${srv.baseUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(expiredRes.status, 200);
    const expiredData = await expiredRes.json();
    assert.equal(expiredData.subscription.status, 'expired');

    // Confirm subscription.authenticated webhook without future start_at sets future cycle end and stays active
    const authPayload = JSON.stringify({
      event: 'subscription.authenticated',
      payload: {
        subscription: {
          entity: {
            id: 'sub_mandate_live_1',
            status: 'authenticated',
            notes: {
              merchantId: merchant.merchantId,
              planKey: 'monthly',
            },
          },
        },
        payment: {
          entity: {
            id: 'pay_mandate_live_1',
            amount: 7900,
            method: 'upi',
          },
        },
      },
    });
    const authSig = crypto
      .createHmac('sha256', 'wh_sub_trial_secret')
      .update(authPayload)
      .digest('hex');
    const whAuthRes = await fetch(`${srv.baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': authSig,
      },
      body: authPayload,
    });
    assert.equal(whAuthRes.status, 200);

    const resumedRes = await fetch(
      `${srv.baseUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const resumedData = await resumedRes.json();
    assert.equal(resumedData.subscription.status, 'active');
    assert.equal(resumedData.subscription.planId, 'monthly');
    assert.ok(new Date(resumedData.subscription.currentPeriodEnd).getTime() > Date.now());
  } finally {
    await srv.close();
  }
});

test('Strict org isolation keeps subscriptions separated across accounts, QR VPAs, and payment replays', async () => {
  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (url.endsWith('/orders')) {
      return new Response(
        JSON.stringify({
          id: `order_${body?.notes?.merchantId || 'x'}`,
          amount: body.amount,
          currency: 'INR',
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const razorpayBilling = new RazorpayBillingClient({
    keyId: 'rzp_test_iso_key',
    keySecret: 'rzp_test_iso_secret',
    fetchImpl: mockFetch,
  });

  const srv = await startTestServer({
    allowUnauthenticatedDemo: false,
    razorpayBilling,
  });

  try {
    // 1. Register Shop A and Shop B separately
    const regARes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alpha Mart',
        phone: '9810000001',
        password: 'AlphaPass@1',
        language: 'en-IN',
        vpa: 'alphamart@ybl',
        autopayAppId: 'phonepe',
      }),
    });
    assert.equal(regARes.status, 201);
    const shopA = await regARes.json();
    assert.equal(shopA.subscription.merchantId, shopA.merchant.merchantId);
    assert.equal(shopA.subscription.status, 'trial');
    assert.equal(shopA.subscription.autopayAppId, 'phonepe');

    const regBRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Beta Dairy',
        phone: '9810000002',
        password: 'BetaPass@1',
        language: 'hi-IN',
        vpa: 'betadairy@okaxis',
      }),
    });
    assert.equal(regBRes.status, 201);
    const shopB = await regBRes.json();
    assert.notEqual(shopA.merchant.merchantId, shopB.merchant.merchantId);
    assert.equal(shopB.subscription.merchantId, shopB.merchant.merchantId);
    assert.equal(shopB.subscription.status, 'trial');

    const headersA = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${shopA.token}`,
    };
    const headersB = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${shopB.token}`,
    };

    // 2. Activate Annual Pro ONLY on Shop A
    const chkARes = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/checkout`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({
        merchantId: shopA.merchant.merchantId,
        planId: 'annual',
        billingMode: 'manual',
        preferredMethod: 'upi',
        preferredUpiApp: 'phonepe',
        amountOverride: 599,
      }),
    });
    assert.equal(chkARes.status, 200);
    const chkAData = await chkARes.json();
    const sigA = crypto
      .createHmac('sha256', 'rzp_test_iso_secret')
      .update(`${chkAData.orderId}|pay_iso_shopA_1`)
      .digest('hex');

    const verARes = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/verify`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({
        merchantId: shopA.merchant.merchantId,
        planId: 'annual',
        billingMode: 'manual',
        preferredMethod: 'upi',
        preferredUpiApp: 'phonepe',
        amountRupees: 599,
        razorpay_payment_id: 'pay_iso_shopA_1',
        razorpay_order_id: chkAData.orderId,
        razorpay_signature: sigA,
      }),
    });
    assert.equal(verARes.status, 200);
    const verAData = await verARes.json();
    assert.equal(verAData.subscription.merchantId, shopA.merchant.merchantId);
    assert.equal(verAData.subscription.planId, 'annual');
    assert.equal(verAData.subscription.status, 'active');

    // 3. Shop B strictly remains on its own 7-day trial
    const subBRes = await fetch(
      `${srv.baseUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(shopB.merchant.merchantId)}`,
      { headers: headersB }
    );
    assert.equal(subBRes.status, 200);
    const subBData = await subBRes.json();
    assert.equal(subBData.subscription.merchantId, shopB.merchant.merchantId);
    assert.equal(subBData.subscription.planId, 'trial');
    assert.equal(subBData.subscription.status, 'trial');

    // 4. Shop B cannot read or mutate Shop A's subscription
    const crossRead = await fetch(
      `${srv.baseUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(shopA.merchant.merchantId)}`,
      { headers: headersB }
    );
    assert.equal(crossRead.status, 403);

    const crossCheckout = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/checkout`, {
      method: 'POST',
      headers: headersB,
      body: JSON.stringify({
        merchantId: shopA.merchant.merchantId,
        planId: 'annual',
        billingMode: 'manual',
      }),
    });
    assert.equal(crossCheckout.status, 403);

    // 5. Shop B cannot replay Shop A's payment_id / order_id onto Shop B
    const replayVerify = await fetch(`${srv.baseUrl}/api/subscriptions/razorpay/verify`, {
      method: 'POST',
      headers: headersB,
      body: JSON.stringify({
        merchantId: shopB.merchant.merchantId,
        planId: 'annual',
        billingMode: 'manual',
        amountRupees: 599,
        razorpay_payment_id: 'pay_iso_shopA_1',
        razorpay_order_id: chkAData.orderId,
        razorpay_signature: sigA,
      }),
    });
    assert.equal(replayVerify.status, 403);

    // 6. Another user cannot hijack Shop A or its Annual Pro plan via /api/merchants/resolve-qr
    const hijackQr = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'alphamart@ybl',
        businessName: 'Hijacker',
      }),
    });
    assert.equal(hijackQr.status, 401);
    const hijackBody = await hijackQr.json();
    assert.equal(hijackBody.requiresAdminLogin, true);

    // 7. New standalone QR merchant gets its own isolated trial subscription
    const freshQrRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'freshqrshop@paytm',
        businessName: 'Fresh QR Shop',
      }),
    });
    assert.equal(freshQrRes.status, 200);
    const freshQr = await freshQrRes.json();
    assert.notEqual(freshQr.merchant.merchantId, shopA.merchant.merchantId);
    assert.equal(freshQr.subscription.merchantId, freshQr.merchant.merchantId);
    assert.equal(freshQr.subscription.planId, 'trial');
    assert.equal(freshQr.subscription.status, 'trial');

    // 8. Admin login for Shop B returns Shop B's own trial, while Cashier paired to Shop A inherits Shop A's Annual Pro
    const loginBRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9810000002', password: 'BetaPass@1' }),
    });
    assert.equal(loginBRes.status, 200);
    const loginB = await loginBRes.json();
    assert.equal(loginB.subscription.merchantId, shopB.merchant.merchantId);
    assert.equal(loginB.subscription.status, 'trial');

    const pairARes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cashierPhone: '9810000099',
        pairingCode: shopA.merchant.pairingCode,
      }),
    });
    assert.equal(pairARes.status, 200);
    const pairA = await pairARes.json();
    assert.equal(pairA.subscription.merchantId, shopA.merchant.merchantId);
    assert.equal(pairA.subscription.planId, 'annual');
    assert.equal(pairA.subscription.status, 'active');
  } finally {
    await srv.close();
  }
});

test('QR branchNote persistence, transaction inheritance, filtering, and CSV export', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    // Resolve QR with initial branchNote
    const qrRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'branchmart@ybl',
        businessName: 'Branch Mart',
        branchNote: 'Main Branch',
      }),
    });
    assert.equal(qrRes.status, 200);
    const qrSession = await qrRes.json();
    assert.equal(qrSession.merchant.branchNote, 'Main Branch');

    // Ingest transaction without explicit branchNote -> inherits merchant branchNote
    const tx1Res = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${qrSession.token}`,
      },
      body: JSON.stringify({
        merchantId: qrSession.merchant.merchantId,
        amount: 250,
        payerName: 'Ramesh',
        appName: 'PhonePe',
        utr: 'UTRBRANCH0001',
      }),
    });
    assert.equal(tx1Res.status, 201);
    const tx1 = await tx1Res.json();
    assert.equal(tx1.transaction.branchNote, 'Main Branch');

    // Update merchant branchNote via /api/merchants/register and ingest explicit branchNote
    const updRes = await fetch(`${srv.baseUrl}/api/merchants/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${qrSession.token}`,
      },
      body: JSON.stringify({
        merchantId: qrSession.merchant.merchantId,
        branchNote: 'Counter 2',
      }),
    });
    assert.equal(updRes.status, 200);
    const updBody = await updRes.json();
    assert.equal(updBody.merchant.branchNote, 'Counter 2');

    const tx2Res = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${qrSession.token}`,
      },
      body: JSON.stringify({
        merchantId: qrSession.merchant.merchantId,
        amount: 500,
        payerName: 'Sita',
        appName: 'Google Pay',
        utr: 'UTRBRANCH0002',
        branchNote: 'Andheri West',
      }),
    });
    assert.equal(tx2Res.status, 201);
    const tx2 = await tx2Res.json();
    assert.equal(tx2.transaction.branchNote, 'Andheri West');

    // Search & branchNote query filters return matching transactions
    const searchRes = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${encodeURIComponent(qrSession.merchant.merchantId)}&search=Andheri`,
      { headers: { Authorization: `Bearer ${qrSession.token}` } }
    );
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.equal(searchData.transactions.length, 1);
    assert.equal(searchData.transactions[0].utr, 'UTRBRANCH0002');

    const csvRes = await fetch(
      `${srv.baseUrl}/api/transactions/export?merchantId=${encodeURIComponent(qrSession.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${qrSession.token}` } }
    );
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.split('\n')[0].endsWith(',branch_note'));
    assert.ok(csvText.includes('Main Branch'));
    assert.ok(csvText.includes('Andheri West'));
  } finally {
    await srv.close();
  }
});

test('Admin assigns specific QR to selected cashier, updates WebSocket & assignment endpoint, and isolates notifications per QR', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    // 1. Admin creates/resolves QR 1 (Counter 1) & QR 2 (Counter 2)
    const qr1Res = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'counter1mart@ybl',
        businessName: 'Counter 1 Mart',
        branchNote: 'Counter 1',
      }),
    });
    assert.equal(qr1Res.status, 200);
    const qr1 = await qr1Res.json();

    const qr2Res = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'counter2mart@ptyes',
        businessName: 'Counter 2 Mart',
        branchNote: 'Counter 2',
      }),
    });
    assert.equal(qr2Res.status, 200);
    const qr2 = await qr2Res.json();

    // 2. Cashier pairs using QR 1's pairing code
    const pairRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: qr1.merchant.pairingCode,
        cashierPhone: '9876543211',
        deviceName: 'Cashier Desk Phone',
        installationId: 'inst_cashier_desk_1',
      }),
    });
    assert.equal(pairRes.status, 200);
    const cashierSession = await pairRes.json();
    assert.equal(cashierSession.merchant.merchantId, qr1.merchant.merchantId);

    // Cashier registers push token with deviceId
    const pushRegRes = await fetch(`${srv.baseUrl}/api/devices/push-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierSession.token}`,
      },
      body: JSON.stringify({
        merchantId: qr1.merchant.merchantId,
        token: 'ExponentPushToken[cashier_desk_test_1]',
        deviceName: 'Cashier Desk Phone',
      }),
    });
    assert.equal(pushRegRes.status, 200);

    // Cashier connects over WebSocket to QR 1
    const cashierWs = new WebSocket(
      `${srv.wsUrl}?merchantId=${cashierSession.merchant.merchantId}&deviceId=${cashierSession.device.deviceId}&role=cashier&token=${encodeURIComponent(cashierSession.token)}`
    );
    await new Promise((r) => cashierWs.once('open', r));

    const wsEvents = [];
    cashierWs.on('message', (raw) => {
      wsEvents.push(JSON.parse(raw.toString()));
    });

    // 3. Assigning without target QR owner token must fail 403
    const unauthorizedAssign = await fetch(
      `${srv.baseUrl}/api/devices/${cashierSession.device.deviceId}/assign-qr`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${qr1.token}`,
        },
        body: JSON.stringify({
          merchantId: qr1.merchant.merchantId,
          targetMerchantId: qr2.merchant.merchantId,
        }),
      }
    );
    assert.equal(unauthorizedAssign.status, 403);

    // 4. Admin assigns Cashier from QR 1 -> QR 2 with both owner tokens
    const assignRes = await fetch(
      `${srv.baseUrl}/api/devices/${cashierSession.device.deviceId}/assign-qr`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${qr1.token}`,
        },
        body: JSON.stringify({
          merchantId: qr1.merchant.merchantId,
          targetMerchantId: qr2.merchant.merchantId,
          targetAuthToken: qr2.token,
        }),
      }
    );
    assert.equal(assignRes.status, 200);
    const assignData = await assignRes.json();
    assert.equal(assignData.merchant.merchantId, qr2.merchant.merchantId);
    assert.equal(assignData.merchant.branchNote, 'Counter 2');

    await new Promise((r) => setTimeout(r, 80));
    const assignedEvent = wsEvents.find((e) => e.type === 'DEVICE_ASSIGNED_QR');
    assert.ok(assignedEvent);
    assert.equal(assignedEvent.merchant.vpa, 'counter2mart@ptyes');
    assert.equal(assignedEvent.merchant.branchNote, 'Counter 2');

    // 5. Cashier polling assignment with OLD token receives updated assignment to QR 2
    const pollAssignRes = await fetch(`${srv.baseUrl}/api/cashier/assignment`, {
      headers: { Authorization: `Bearer ${cashierSession.token}` },
    });
    assert.equal(pollAssignRes.status, 200);
    const pollAssignData = await pollAssignRes.json();
    assert.equal(pollAssignData.merchant.merchantId, qr2.merchant.merchantId);
    assert.equal(pollAssignData.merchant.vpa, 'counter2mart@ptyes');

    // Old QR 1 transactions must now be forbidden for Cashier, QR 2 must succeed
    const oldQrTxRes = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${encodeURIComponent(qr1.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${cashierSession.token}` } }
    );
    assert.equal(oldQrTxRes.status, 403);

    const newQrTxRes = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${encodeURIComponent(qr2.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${pollAssignData.token}` } }
    );
    assert.equal(newQrTxRes.status, 200);

    // 6. Ingest payment to QR 1 -> Cashier does NOT receive it; ingest payment to QR 2 -> Cashier receives it
    const p1Res = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${qr1.token}`,
      },
      body: JSON.stringify({
        merchantId: qr1.merchant.merchantId,
        amount: 111,
        payerName: 'Counter One Customer',
        appName: 'PhonePe',
        utr: 'UTRASSIGN0001',
      }),
    });
    assert.equal(p1Res.status, 201);

    const p2Res = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${qr2.token}`,
      },
      body: JSON.stringify({
        merchantId: qr2.merchant.merchantId,
        amount: 222,
        payerName: 'Counter Two Customer',
        appName: 'Paytm',
        utr: 'UTRASSIGN0002',
      }),
    });
    assert.equal(p2Res.status, 201);

    await new Promise((r) => setTimeout(r, 80));
    const paymentEvents = wsEvents
      .filter((e) => e.type === 'PAYMENT_RECEIVED')
      .map((e) => e.transaction);
    assert.equal(paymentEvents.length, 1);
    assert.equal(paymentEvents[0].amount, 222);
    assert.equal(paymentEvents[0].merchantId, qr2.merchant.merchantId);
    assert.equal(paymentEvents[0].branchNote, 'Counter 2');

    cashierWs.close();
  } finally {
    await srv.close();
  }
});

test('deduplicates companion app Txn ID and Bank SMS Refno on backend ingest while keeping two real app payments', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    const merchantRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'dedupmart@ptyes',
        businessName: 'Dedup Mart',
      }),
    });
    assert.equal(merchantRes.status, 200);
    const { merchant, token } = await merchantRes.json();

    const t0 = Date.now();
    // 1. Platform Paytm notification ingested with Paytm Order/Txn ID
    const appIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        amount: 500,
        payerName: 'Rahul Sharma',
        appName: 'Paytm',
        utr: '202612241135987654',
        rawText: 'Paytm for Business - Received ₹500 from Rahul Sharma | Order ID: 202612241135987654',
        createdAt: new Date(t0).toISOString(),
      }),
    });
    assert.equal(appIngest.status, 201);
    const appBody = await appIngest.json();
    assert.equal(appBody.isDuplicate, false);

    // 2. Companion Bank SMS ingested 60s later with 12-digit Bank Refno (even with appName resolved to Paytm via @paytm)
    const smsIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        amount: 500,
        payerName: 'Rahul Sharma',
        appName: 'Paytm',
        utr: '635812345678',
        rawText: 'Dear UPI user A/c X4812 credited INR 500.00 from rahul@paytm Refno 635812345678',
        createdAt: new Date(t0 + 60_000).toISOString(),
      }),
    });
    assert.equal(smsIngest.status, 200);
    const smsBody = await smsIngest.json();
    assert.equal(smsBody.isDuplicate, true);

    // 3. Second real Paytm ₹500 payment with distinct Order ID is NOT collapsed
    const secondAppIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        merchantId: merchant.merchantId,
        amount: 500,
        payerName: 'Rahul Sharma',
        appName: 'Paytm',
        utr: '202612241135999999',
        rawText: 'Paytm for Business - Received ₹500 from Rahul Sharma | Order ID: 202612241135999999',
        createdAt: new Date(t0 + 5_000).toISOString(),
      }),
    });
    assert.equal(secondAppIngest.status, 201);
    const secondBody = await secondAppIngest.json();
    assert.equal(secondBody.isDuplicate, false);
  } finally {
    await srv.close();
  }
});

test('does not auto-create trial subscriptions when enableTrialSubscriptions is false', async () => {
  const srv = await startTestServer({
    allowUnauthenticatedDemo: false,
    enableTrialSubscriptions: false,
  });
  try {
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Free Forever Mart',
        phone: '9822233344',
        password: 'FreePassword@1',
        language: 'en-IN',
        vpa: 'freeforever@ybl',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.equal(regData.subscription, null);

    const subRes = await fetch(
      `${srv.baseUrl}/api/subscriptions/current?merchantId=${encodeURIComponent(regData.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${regData.token}` } }
    );
    assert.equal(subRes.status, 200);
    const subData = await subRes.json();
    assert.equal(subData.trialEnabled, false);
    assert.equal(subData.subscription, null);
  } finally {
    await srv.close();
  }
});

test('per-cashier Hide Total Revenue toggle restricts totals, history window, CSV export, and broadcasts live', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    // 1. Register merchant QR & Owner
    const qrRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'counterlockmart@ptyes',
        businessName: 'Counter Lock Mart',
        branchNote: 'Main Counter',
      }),
    });
    assert.equal(qrRes.status, 200);
    const owner = await qrRes.json();

    // Seed one old transaction (>48h ago) and one recent transaction (now)
    const oldDate = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const recentDate = new Date().toISOString();

    const oldIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        amount: 2500,
        payerName: 'Old Customer',
        appName: 'Google Pay',
        utr: 'UTRHIDETOTALSOLD01',
        createdAt: oldDate,
      }),
    });
    assert.equal(oldIngest.status, 201);

    const newIngest = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        amount: 150,
        payerName: 'Counter Customer',
        appName: 'PhonePe',
        utr: 'UTRHIDETOTALSNEW01',
        createdAt: recentDate,
      }),
    });
    assert.equal(newIngest.status, 201);

    // 2. Pair two cashiers on the same shop: Cashier A (will be hidden) and Cashier B (remains full access)
    const pairARes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: owner.merchant.pairingCode,
        cashierPhone: '9876543212',
        deviceName: 'Counter Locked Phone',
        installationId: 'inst_hide_totals_a',
      }),
    });
    assert.equal(pairARes.status, 200);
    const cashierA = await pairARes.json();
    assert.equal(cashierA.device.hideTotals, false);

    const pairBRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: owner.merchant.pairingCode,
        cashierPhone: '9876543213',
        deviceName: 'Manager Staff Phone',
        installationId: 'inst_hide_totals_b',
      }),
    });
    assert.equal(pairBRes.status, 200);
    const cashierB = await pairBRes.json();

    // Cashier A connects over WebSocket
    const wsA = new WebSocket(
      `${srv.wsUrl}?merchantId=${cashierA.merchant.merchantId}&deviceId=${cashierA.device.deviceId}&role=cashier&token=${encodeURIComponent(cashierA.token)}`
    );
    await new Promise((r) => wsA.once('open', r));
    const eventsA = [];
    wsA.on('message', (raw) => eventsA.push(JSON.parse(raw.toString())));

    // 3. Cashier cannot toggle settings themselves (ownerOnly -> 403)
    const forbiddenToggle = await fetch(
      `${srv.baseUrl}/api/devices/${cashierA.device.deviceId}/settings`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cashierA.token}`,
        },
        body: JSON.stringify({
          merchantId: owner.merchant.merchantId,
          hideTotals: true,
        }),
      }
    );
    assert.equal(forbiddenToggle.status, 403);

    // 4. Owner turns ON Hide Total Revenue for Cashier A only
    const enableRes = await fetch(
      `${srv.baseUrl}/api/devices/${cashierA.device.deviceId}/settings`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${owner.token}`,
        },
        body: JSON.stringify({
          merchantId: owner.merchant.merchantId,
          hideTotals: true,
        }),
      }
    );
    assert.equal(enableRes.status, 200);
    const enableData = await enableRes.json();
    assert.equal(enableData.device.hideTotals, true);

    await new Promise((r) => setTimeout(r, 80));
    const settingsEvent = eventsA.find((e) => e.type === 'DEVICE_SETTINGS_UPDATED');
    assert.ok(settingsEvent);
    assert.equal(settingsEvent.hideTotals, true);

    // 5. Cashier A sees zeroed summary, recent <=24h transaction only, and CSV export is 403
    const txResA = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${encodeURIComponent(owner.merchant.merchantId)}&from=${encodeURIComponent(oldDate)}`,
      { headers: { Authorization: `Bearer ${cashierA.token}` } }
    );
    assert.equal(txResA.status, 200);
    const txDataA = await txResA.json();
    assert.equal(txDataA.summary.totalsHidden, true);
    assert.equal(txDataA.summary.todayTotal, 0);
    assert.equal(txDataA.summary.allTimeTotal, 0);
    assert.equal(txDataA.transactions.length, 1);
    assert.equal(txDataA.transactions[0].amount, 150);

    const exportResA = await fetch(
      `${srv.baseUrl}/api/transactions/export?merchantId=${encodeURIComponent(owner.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${cashierA.token}` } }
    );
    assert.equal(exportResA.status, 403);

    // Assignment endpoint reflects hideTotals=true
    const assignCheckA = await fetch(`${srv.baseUrl}/api/cashier/assignment`, {
      headers: { Authorization: `Bearer ${cashierA.token}` },
    });
    assert.equal(assignCheckA.status, 200);
    assert.equal((await assignCheckA.json()).device.hideTotals, true);

    // 6. Cashier B still sees full totals, both transactions, and can export CSV
    const txResB = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${encodeURIComponent(owner.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${cashierB.token}` } }
    );
    assert.equal(txResB.status, 200);
    const txDataB = await txResB.json();
    assert.equal(txDataB.summary.allTimeTotal, 2650);
    assert.equal(txDataB.transactions.length, 2);

    const exportResB = await fetch(
      `${srv.baseUrl}/api/transactions/export?merchantId=${encodeURIComponent(owner.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${cashierB.token}` } }
    );
    assert.equal(exportResB.status, 200);

    // 7. Owner unlocks Cashier A -> Cashier A immediately regains full totals & CSV export
    const disableRes = await fetch(
      `${srv.baseUrl}/api/devices/${cashierA.device.deviceId}/settings`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${owner.token}`,
        },
        body: JSON.stringify({
          merchantId: owner.merchant.merchantId,
          hideTotals: false,
        }),
      }
    );
    assert.equal(disableRes.status, 200);
    assert.equal((await disableRes.json()).device.hideTotals, false);

    const unlockedTxA = await fetch(
      `${srv.baseUrl}/api/transactions?merchantId=${encodeURIComponent(owner.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${cashierA.token}` } }
    );
    assert.equal(unlockedTxA.status, 200);
    assert.equal((await unlockedTxA.json()).summary.allTimeTotal, 2650);

    wsA.close();
  } finally {
    await srv.close();
  }
});

test('multi-QR Admin cloud ownership, SUBSCRIBE_MULTI live events, and offline cashier WS reassignment recovery', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  let adminWs = null;
  let cashierWs = null;
  try {
    // 1. Admin registers primary shop QR (Branch 1)
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Multi Branch Store',
        phone: '9876543210',
        password: 'password123',
        vpa: 'branch1@ybl',
        language: 'hi-IN',
        installationId: 'inst_admin_multi',
      }),
    });
    assert.equal(regRes.status, 201);
    const primarySession = await regRes.json();
    assert.ok(Array.isArray(primarySession.ownedQrs));
    assert.equal(primarySession.ownedQrs.length, 1);

    // 2. Admin adds Branch 2 QR with owner token -> persists owner_phone, linkedAccountLast4, qrAllowedPackages
    const qr2Res = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${primarySession.token}`,
      },
      body: JSON.stringify({
        vpa: 'branch2@ibl',
        businessName: 'Multi Branch Store',
        branchNote: 'Counter 2',
        linkedAccountLast4: '9876',
        qrAllowedPackages: ['com.paytm.business', 'sms.bank'],
        updateMetadata: true,
        installationId: 'inst_admin_multi',
      }),
    });
    assert.equal(qr2Res.status, 200);
    const qr2Session = await qr2Res.json();
    assert.equal(qr2Session.merchant.linkedAccountLast4, '9876');
    assert.deepEqual(qr2Session.merchant.qrAllowedPackages, ['com.paytm.business', 'sms.bank']);

    // 3. Re-login on a new device restores BOTH owned QRs and keeps primary login working
    const reloginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        password: 'password123',
        installationId: 'inst_admin_second_phone',
      }),
    });
    assert.equal(reloginRes.status, 200);
    const reloginData = await reloginRes.json();
    assert.equal(reloginData.merchant.vpa, 'branch1@ybl');
    assert.equal(reloginData.ownedQrs.length, 2);
    const restoredBranch2 = reloginData.ownedQrs.find((o) => o.merchant.vpa === 'branch2@ibl');
    assert.ok(restoredBranch2);
    assert.equal(restoredBranch2.merchant.linkedAccountLast4, '9876');
    assert.equal(restoredBranch2.merchant.branchNote, 'Counter 2');

    // Also test GET /api/merchants/owned
    const ownedGetRes = await fetch(`${srv.baseUrl}/api/merchants/owned`, {
      headers: { Authorization: `Bearer ${reloginData.token}` },
    });
    assert.equal(ownedGetRes.status, 200);
    const ownedGetJson = await ownedGetRes.json();
    assert.equal(ownedGetJson.ownedQrs.length, 2);

    // 4. Pair a cashier to Branch 1, disconnect it (offline), then reassign Branch 1 -> Branch 2 WITHOUT targetAuthToken (same owner)
    const pairRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: primarySession.merchant.pairingCode,
        deviceName: 'Cashier Desk 2',
      }),
    });
    assert.equal(pairRes.status, 200);
    const staleCashier = await pairRes.json();

    const assignRes = await fetch(
      `${srv.baseUrl}/api/devices/${staleCashier.device.deviceId}/assign-qr`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${reloginData.token}`,
        },
        body: JSON.stringify({
          merchantId: primarySession.merchant.merchantId,
          targetMerchantId: qr2Session.merchant.merchantId,
        }),
      }
    );
    assert.equal(assignRes.status, 200);

    // 5. Connect Admin WS on Branch 1 + SUBSCRIBE_MULTI for Branch 2
    const adminWsEvents = [];
    adminWs = new WebSocket(
      `${srv.wsUrl}?merchantId=${encodeURIComponent(primarySession.merchant.merchantId)}&token=${encodeURIComponent(reloginData.token)}&role=owner`
    );
    adminWs.on('message', (raw) => adminWsEvents.push(JSON.parse(raw.toString())));
    await new Promise((resolve, reject) => {
      adminWs.once('open', resolve);
      adminWs.once('error', reject);
    });
    adminWs.send(
      JSON.stringify({
        type: 'SUBSCRIBE_MULTI',
        channels: [
          {
            merchantId: restoredBranch2.merchant.merchantId,
            token: restoredBranch2.token,
          },
        ],
      })
    );

    // 6. Connect offline Cashier later using its STALE Branch 1 token & merchantId -> server auto-switches & sends DEVICE_ASSIGNED_QR
    const cashierEvents = [];
    cashierWs = new WebSocket(
      `${srv.wsUrl}?merchantId=${encodeURIComponent(primarySession.merchant.merchantId)}&token=${encodeURIComponent(staleCashier.token)}&role=cashier`
    );
    cashierWs.on('message', (raw) => cashierEvents.push(JSON.parse(raw.toString())));
    await new Promise((resolve, reject) => {
      cashierWs.once('open', resolve);
      cashierWs.once('error', reject);
    });

    await new Promise((r) => setTimeout(r, 80));
    const connectedMsg = cashierEvents.find((e) => e.type === 'CONNECTED');
    const assignedMsg = cashierEvents.find((e) => e.type === 'DEVICE_ASSIGNED_QR');
    assert.equal(connectedMsg?.merchantId, qr2Session.merchant.merchantId);
    assert.equal(assignedMsg?.merchant?.merchantId, qr2Session.merchant.merchantId);
    assert.ok(assignedMsg?.token);

    // 7. Ingest a payment on Branch 2 -> BOTH Admin (via SUBSCRIBE_MULTI) AND recovered Cashier (Branch 2) receive it live
    const ingestB2 = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${restoredBranch2.token}`,
      },
      body: JSON.stringify({
        merchantId: qr2Session.merchant.merchantId,
        amount: 425,
        payerName: 'Meera',
        appName: 'Paytm',
        utr: `UTR_MULTI_${Date.now()}`,
      }),
    });
    assert.equal(ingestB2.status, 201);

    // Ingest a payment on Branch 1 -> Admin receives it, Branch 2 Cashier does NOT
    const ingestB1 = await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reloginData.token}`,
      },
      body: JSON.stringify({
        merchantId: primarySession.merchant.merchantId,
        amount: 110,
        payerName: 'Raju',
        appName: 'PhonePe',
        utr: `UTR_B1_${Date.now()}`,
      }),
    });
    assert.equal(ingestB1.status, 201);

    await new Promise((r) => setTimeout(r, 120));
    const adminPayments = adminWsEvents.filter((e) => e.type === 'PAYMENT_RECEIVED');
    const cashierPayments = cashierEvents.filter((e) => e.type === 'PAYMENT_RECEIVED');
    assert.equal(adminPayments.some((p) => p.merchantId === qr2Session.merchant.merchantId && p.transaction.amount === 425), true);
    assert.equal(adminPayments.some((p) => p.merchantId === primarySession.merchant.merchantId && p.transaction.amount === 110), true);
    assert.equal(cashierPayments.length, 1);
    assert.equal(cashierPayments[0].transaction.amount, 425);
  } finally {
    try { adminWs?.terminate(); } catch {}
    try { cashierWs?.terminate(); } catch {}
    await srv.close();
  }
});

test('pushService includes full payment IDs/branchNote, cleans up unregistered tokens, and consecutive test-ring taps emit distinct events', async () => {
  const flat = buildPaymentPushData({
    id: 'tx_push_1',
    merchantId: 'm_push_1',
    amount: 250,
    appName: 'PhonePe',
    payerName: 'Anita',
    utr: '611122223333',
    branchNote: 'Counter 2',
    source: 'android-listener',
    createdAt: '2026-12-29T10:00:00.000Z',
  });
  assert.equal(flat.type, 'PAYMENT_RECEIVED');
  assert.equal(flat.id, 'tx_push_1');
  assert.equal(flat.txId, 'tx_push_1');
  assert.equal(flat.merchantId, 'm_push_1');
  assert.equal(flat.amount, '250');
  assert.equal(flat.branchNote, 'Counter 2');

  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  const originalFetch = globalThis.fetch;
  let cashierWs;
  try {
    const ownerRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'pushtest@ybl',
        businessName: 'Push Shop',
        deviceName: 'Admin',
      }),
    });
    const owner = await ownerRes.json();

    const pairRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: owner.merchant.pairingCode,
        deviceName: 'Counter Phone',
      }),
    });
    const cashier = await pairRes.json();

    const pairRes2 = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: owner.merchant.pairingCode,
        deviceName: 'Counter Phone 2',
      }),
    });
    const cashier2 = await pairRes2.json();

    // Register both an invalid stale Expo token on device 1 and a valid Expo token on device 2
    await fetch(`${srv.baseUrl}/api/devices/push-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashier.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        token: 'ExponentPushToken[stale-token-1]',
        deviceName: 'Counter Phone',
      }),
    });
    await fetch(`${srv.baseUrl}/api/devices/push-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashier2.token}`,
      },
      body: JSON.stringify({
        merchantId: owner.merchant.merchantId,
        token: 'ExponentPushToken[valid-token-2]',
        deviceName: 'Counter Phone 2',
      }),
    });

    const tokensBefore = await srv.store.getPushTokens(owner.merchant.merchantId);
    assert.equal(tokensBefore.length, 2);

    const capturedPushBodies = [];
    globalThis.fetch = async (url, init) => {
      if (String(url) === 'https://exp.host/--/api/v2/push/send') {
        const body = JSON.parse(init.body);
        capturedPushBodies.push(body);
        return new Response(
          JSON.stringify({
            data: [
              { status: 'error', message: 'Not registered', details: { error: 'DeviceNotRegistered' } },
              { status: 'ok', id: 'ticket_ok_2' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, init);
    };

    await dispatchPushAlerts(
      tokensBefore,
      {
        id: 'tx_ring_test',
        merchantId: owner.merchant.merchantId,
        amount: 100,
        appName: 'GPay',
        payerName: 'Suresh',
        utr: '600000000123',
        branchNote: 'Cash Desk',
      },
      {
        onInvalidToken: (token) => srv.store.deletePushToken(token),
      }
    );

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(capturedPushBodies.length, 1);
    assert.equal(capturedPushBodies[0][0].priority, 'high');
    assert.equal(capturedPushBodies[0][0].ttl, 60);
    assert.equal(capturedPushBodies[0][0].data.txId, 'tx_ring_test');
    assert.equal(capturedPushBodies[0][0].data.branchNote, 'Cash Desk');
    assert.equal(capturedPushBodies[0][0].data.transaction.id, 'tx_ring_test');

    const tokensAfter = await srv.store.getPushTokens(owner.merchant.merchantId);
    assert.equal(tokensAfter.length, 1);
    assert.equal(tokensAfter[0].token, 'ExponentPushToken[valid-token-2]');

    // Verify two consecutive Ring Cashier taps deliver two distinct WS payment events with non-empty UTRs
    globalThis.fetch = originalFetch;
    const rings = [];
    cashierWs = new WebSocket(
      `${srv.wsUrl}?merchantId=${encodeURIComponent(owner.merchant.merchantId)}&token=${encodeURIComponent(cashier.token)}&role=cashier`
    );
    cashierWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'PAYMENT_RECEIVED') rings.push(msg.transaction);
    });
    await new Promise((resolve, reject) => {
      cashierWs.once('open', resolve);
      cashierWs.once('error', reject);
    });

    await fetch(`${srv.baseUrl}/api/devices/test-ring`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ merchantId: owner.merchant.merchantId }),
    });
    await new Promise((r) => setTimeout(r, 15));
    await fetch(`${srv.baseUrl}/api/devices/test-ring`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ merchantId: owner.merchant.merchantId }),
    });
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(rings.length, 2);
    assert.notEqual(rings[0].id, rings[1].id);
    assert.ok(String(rings[0].utr || '').startsWith('RING'));
    assert.ok(String(rings[1].utr || '').startsWith('RING'));
  } finally {
    globalThis.fetch = originalFetch;
    try { cashierWs?.terminate(); } catch {}
    await srv.close();
  }
});

test('pushService prioritizes direct FCM v1, skips redundant Expo for FCM-delivered device, prunes 404 UNREGISTERED and foreign PUSH_TOO_MANY_EXPERIENCE_IDS tokens', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  const originalFetch = globalThis.fetch;
  try {
    const ownerRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vpa: 'fcmopt@ybl',
        businessName: 'FCM Priority Shop',
        deviceName: 'Admin',
      }),
    });
    const owner = await ownerRes.json();

    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pemKey = privateKey.export({ type: 'pkcs8', format: 'pem' });

    const pair1 = await (
      await fetch(`${srv.baseUrl}/api/merchants/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairingCode: owner.merchant.pairingCode, deviceName: 'Counter 1' }),
      })
    ).json();
    const pair2 = await (
      await fetch(`${srv.baseUrl}/api/merchants/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairingCode: owner.merchant.pairingCode, deviceName: 'Counter 2' }),
      })
    ).json();

    // Register Counter 1 with active FCM + active Expo token
    // Register Counter 2 with legacy Expo token (no FCM) + stale foreign-project Expo token
    // Plus direct dead FCM token
    await srv.store.registerPushToken(
      owner.merchant.merchantId,
      'fcm_live_device_1_token_1234567890',
      'Counter 1 (FCM)',
      pair1.device.deviceId
    );
    await srv.store.registerPushToken(
      owner.merchant.merchantId,
      'ExponentPushToken[active_dev_1]',
      'Counter 1',
      pair1.device.deviceId
    );
    await srv.store.registerPushToken(
      owner.merchant.merchantId,
      'ExponentPushToken[active_dev_2]',
      'Counter 2',
      pair2.device.deviceId
    );
    await srv.store.registerPushToken(
      owner.merchant.merchantId,
      'ExponentPushToken[old_aakash1309_tok]',
      'Old Counter'
    );
    await srv.store.registerPushToken(
      owner.merchant.merchantId,
      'fcm_dead_unregistered_1234567890',
      'Uninstalled Phone'
    );

    // Also verify rotating token on pair1 replaces previous token of same kind
    await srv.store.registerPushToken(
      owner.merchant.merchantId,
      'fcm_live_device_1_token_rotated_999',
      'Counter 1 (FCM)',
      pair1.device.deviceId
    );

    const tokensBefore = await srv.store.getPushTokens(owner.merchant.merchantId);
    assert.equal(tokensBefore.length, 5);
    assert.equal(
      tokensBefore.some((t) => t.token === 'fcm_live_device_1_token_1234567890'),
      false
    );

    const fcmSent = [];
    const expoBatches = [];
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({ access_token: 'test-fcm-oauth-token', expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.includes('fcm.googleapis.com/v1/projects/')) {
        const msg = JSON.parse(init.body).message;
        fcmSent.push(msg.token);
        if (msg.token === 'fcm_dead_unregistered_1234567890') {
          return new Response(
            JSON.stringify({
              error: {
                code: 404,
                message: 'NotRegistered',
                status: 'NOT_FOUND',
                details: [{ errorCode: 'UNREGISTERED' }],
              },
            }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ name: 'projects/soundpay/messages/1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (urlStr === 'https://exp.host/--/api/v2/push/send') {
        const batch = JSON.parse(init.body);
        expoBatches.push(batch.map((m) => m.to));
        if (batch.some((m) => m.to === 'ExponentPushToken[old_aakash1309_tok]')) {
          return new Response(
            JSON.stringify({
              errors: [
                {
                  code: 'PUSH_TOO_MANY_EXPERIENCE_IDS',
                  details: {
                    '@aakash1309/soundbox-pay': ['ExponentPushToken[old_aakash1309_tok]'],
                    '@akash7890/soundbox-pay': ['ExponentPushToken[active_dev_2]'],
                  },
                },
              ],
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: 'ticket_ok' })) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, init);
    };

    await dispatchPushAlerts(
      tokensBefore,
      {
        id: 'tx_fcm_opt_1',
        merchantId: owner.merchant.merchantId,
        amount: 500,
        appName: 'Paytm',
        payerName: 'Kavita',
        utr: '622233334444',
      },
      {
        firebaseProjectId: 'soundpay-48ed1',
        firebaseClientEmail: 'firebase@test.iam.gserviceaccount.com',
        firebasePrivateKey: pemKey,
        expoExperienceId: '@akash7890/soundbox-pay',
        onInvalidToken: (token) => srv.store.deletePushToken(token),
      }
    );

    assert.equal(fcmSent.length, 2);
    // First Expo attempt omits active_dev_1 because direct FCM v1 already succeeded for pair1!
    assert.deepEqual(expoBatches[0], [
      'ExponentPushToken[active_dev_2]',
      'ExponentPushToken[old_aakash1309_tok]',
    ]);
    // Second Expo attempt retries only the active experience token after pruning @aakash1309
    assert.deepEqual(expoBatches[1], ['ExponentPushToken[active_dev_2]']);

    const remaining = await srv.store.getPushTokens(owner.merchant.merchantId);
    assert.equal(remaining.length, 3);
    assert.equal(
      remaining.some((t) => t.token === 'fcm_dead_unregistered_1234567890'),
      false
    );
    assert.equal(
      remaining.some((t) => t.token === 'ExponentPushToken[old_aakash1309_tok]'),
      false
    );
  } finally {
    globalThis.fetch = originalFetch;
    await srv.close();
  }
});

test('adding a second branch QR links ownership, keeps Admin primary shop/device intact, and allows branch note + cashier isolation', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  let adminWs;
  let cashierWs;
  try {
    // 1. Register Primary Shop 1 Admin account
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Primary Mart',
        phone: '9876511111',
        password: 'AdminPass@123',
        language: 'hi-IN',
        vpa: 'primarymart@ybl',
        deviceName: 'Admin Phone',
        installationId: 'install_multi_admin_1',
      }),
    });
    assert.equal(regRes.status, 201);
    const admin = await regRes.json();
    assert.equal(admin.device.role, 'owner');
    const primaryMerchantId = admin.merchant.merchantId;
    const primaryDeviceId = admin.device.deviceId;
    const primaryPairingCode = admin.merchant.pairingCode;

    // 2. Admin adds Branch 2 QR via /api/merchants/resolve-qr using Admin token (omitting Shop 1 deviceId)
    const addBranchRes = await fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({
        vpa: 'branch2mart@ibl',
        businessName: 'Primary Mart',
        branchNote: 'Branch 2',
        deviceName: 'Admin Phone',
        installationId: 'install_multi_admin_1',
        updateMetadata: true,
      }),
    });
    assert.equal(addBranchRes.status, 200);
    const branch2 = await addBranchRes.json();
    assert.notEqual(branch2.merchant.merchantId, primaryMerchantId);
    assert.equal(branch2.merchant.branchNote, 'Branch 2');
    assert.notEqual(branch2.device.deviceId, primaryDeviceId);

    // 3. Verify Primary Shop 1, its pairing code, and Admin primary device are unchanged
    const primaryInfoRes = await fetch(
      `${srv.baseUrl}/api/merchants/${encodeURIComponent(primaryMerchantId)}`,
      { headers: { Authorization: `Bearer ${admin.token}` } }
    );
    assert.equal(primaryInfoRes.status, 200);
    const primaryInfo = await primaryInfoRes.json();
    assert.equal(primaryInfo.merchant.vpa, 'primarymart@ybl');
    assert.equal(primaryInfo.merchant.pairingCode, primaryPairingCode);
    assert.equal(
      primaryInfo.registeredDevices.some((d) => d.deviceId === primaryDeviceId && !d.revoked),
      true
    );

    // 4. Verify Admin's owned QRs include BOTH Shop 1 and Branch 2
    const ownedRes = await fetch(
      `${srv.baseUrl}/api/merchants/owned?installationId=install_multi_admin_1`,
      { headers: { Authorization: `Bearer ${admin.token}` } }
    );
    assert.equal(ownedRes.status, 200);
    const ownedBody = await ownedRes.json();
    assert.equal(ownedBody.ownedQrs.length, 2);
    assert.equal(
      ownedBody.ownedQrs.some((q) => q.merchant.merchantId === primaryMerchantId),
      true
    );
    assert.equal(
      ownedBody.ownedQrs.some(
        (q) => q.merchant.merchantId === branch2.merchant.merchantId && q.merchant.branchNote === 'Branch 2'
      ),
      true
    );

    // 5. Update Branch 2 note independently without modifying Shop 1
    const updateB2Res = await fetch(`${srv.baseUrl}/api/merchants/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${branch2.token}`,
      },
      body: JSON.stringify({
        merchantId: branch2.merchant.merchantId,
        vpa: branch2.merchant.vpa,
        businessName: branch2.merchant.businessName,
        branchNote: 'Counter 2 Express',
      }),
    });
    assert.equal(updateB2Res.status, 200);
    const updatedB2 = (await updateB2Res.json()).merchant;
    assert.equal(updatedB2.branchNote, 'Counter 2 Express');

    // Primary Shop 1 branchNote remains untouched
    const recheckPrimary = await (
      await fetch(`${srv.baseUrl}/api/merchants/${encodeURIComponent(primaryMerchantId)}`, {
        headers: { Authorization: `Bearer ${admin.token}` },
      })
    ).json();
    assert.equal(recheckPrimary.merchant.branchNote || '', '');

    // 6. Pair Cashier with Admin's Shop 1 code, then assign Cashier to Branch 2 & verify Admin hears both while Cashier hears only Branch 2
    const pairRes = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: primaryPairingCode,
        cashierPhone: '9876522222',
        deviceName: 'Branch 2 Phone',
      }),
    });
    assert.equal(pairRes.status, 200);
    const cashier = await pairRes.json();

    const assignRes = await fetch(
      `${srv.baseUrl}/api/devices/${encodeURIComponent(cashier.device.deviceId)}/assign-qr`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({
          merchantId: primaryMerchantId,
          targetMerchantId: branch2.merchant.merchantId,
          targetAuthToken: branch2.token,
        }),
      }
    );
    assert.equal(assignRes.status, 200);
    const assigned = await assignRes.json();

    const adminEvents = [];
    const cashierEvents = [];
    adminWs = new WebSocket(
      `${srv.wsUrl}?merchantId=${encodeURIComponent(primaryMerchantId)}&token=${encodeURIComponent(admin.token)}&role=owner&deviceId=${encodeURIComponent(primaryDeviceId)}`
    );
    cashierWs = new WebSocket(
      `${srv.wsUrl}?merchantId=${encodeURIComponent(branch2.merchant.merchantId)}&token=${encodeURIComponent(assigned.token)}&role=cashier&deviceId=${encodeURIComponent(cashier.device.deviceId)}`
    );
    adminWs.on('message', (raw) => adminEvents.push(JSON.parse(raw.toString())));
    cashierWs.on('message', (raw) => cashierEvents.push(JSON.parse(raw.toString())));
    await Promise.all([
      new Promise((r, j) => { adminWs.once('open', r); adminWs.once('error', j); }),
      new Promise((r, j) => { cashierWs.once('open', r); cashierWs.once('error', j); }),
    ]);

    adminWs.send(
      JSON.stringify({
        type: 'SUBSCRIBE_MULTI',
        channels: [{ merchantId: branch2.merchant.merchantId, token: branch2.token }],
      })
    );
    await new Promise((r) => setTimeout(r, 60));

    await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${branch2.token}` },
      body: JSON.stringify({
        merchantId: branch2.merchant.merchantId,
        amount: 330,
        payerName: 'Kavita',
        appName: 'Paytm',
        utr: `UTR_B2_${Date.now()}`,
      }),
    });
    await fetch(`${srv.baseUrl}/api/transactions/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({
        merchantId: primaryMerchantId,
        amount: 199,
        payerName: 'Suman',
        appName: 'PhonePe',
        utr: `UTR_B1_${Date.now()}`,
      }),
    });
    await new Promise((r) => setTimeout(r, 90));

    const adminPay = adminEvents.filter((e) => e.type === 'PAYMENT_RECEIVED');
    const cashierPay = cashierEvents.filter((e) => e.type === 'PAYMENT_RECEIVED');
    assert.equal(adminPay.length, 2);
    assert.equal(cashierPay.length, 1);
    assert.equal(cashierPay[0].transaction.amount, 330);
    assert.equal(cashierPay[0].transaction.branchNote, 'Counter 2 Express');
  } finally {
    try { adminWs?.terminate(); } catch {}
    try { cashierWs?.terminate(); } catch {}
    await srv.close();
  }
});
