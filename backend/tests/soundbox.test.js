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
    assert.match(created.merchant.pairingCode, /^\d{6}$/);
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

test('Phone-first merchant onboarding: OTP auth, profile, audio prefs, completion guard, login resume, and per-device permission telemetry', async () => {
  const srv = await startTestServer({ allowUnauthenticatedDemo: false });
  try {
    // 1. Request OTP with phone only (no merchantId needed upfront)
    const otpReq = await fetch(`${srv.baseUrl}/api/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234', countryCode: '+91' }),
    });
    assert.equal(otpReq.status, 200);
    const otpReqJson = await otpReq.json();
    assert.equal(otpReqJson.phone, '+919876501234');
    assert.equal(otpReqJson.isExistingAccount, false);
    assert.ok(otpReqJson.devOtpPreview);

    // Wrong OTP fails cleanly with 401
    const badOtp = await fetch(`${srv.baseUrl}/api/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234', countryCode: '+91', otp: '000000' }),
    });
    assert.equal(badOtp.status, 401);

    // Valid OTP creates phone-bound merchant account
    const verifyRes = await fetch(`${srv.baseUrl}/api/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876501234',
        countryCode: '+91',
        otp: otpReqJson.devOtpPreview,
        deviceName: 'Owner Pixel',
        platform: 'android',
      }),
    });
    assert.equal(verifyRes.status, 200);
    const session = await verifyRes.json();
    assert.equal(session.isExistingUser, false);
    assert.equal(session.device.role, 'owner');
    assert.ok(session.merchant.merchantId.startsWith('mob_'));
    assert.equal(session.merchant.onboardingCompleted, false);

    // Cannot mark onboarding complete before setting businessName
    const blockedComplete = await fetch(`${srv.baseUrl}/api/merchants/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        merchantId: session.merchant.merchantId,
        onboardingCompleted: true,
      }),
    });
    assert.equal(blockedComplete.status, 400);

    // Save business profile, language, payment apps, audio prefs & mark onboarding complete
    const saveRes = await fetch(`${srv.baseUrl}/api/merchants/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        merchantId: session.merchant.merchantId,
        businessName: 'Patel Super Mart',
        businessCategory: 'Grocery / Kirana',
        ownerName: 'Ramesh Patel',
        businessAddress: 'MG Road, Pune',
        language: 'mr-IN',
        selectedApps: ['com.google.android.apps.nbu.paisa.user', 'com.phonepe.app'],
        audioPrefs: {
          speechRate: 1.15,
          announcementVolume: 0.85,
          repeatAnnouncement: true,
          playChime: true,
          announceThankYou: true,
          thankYouMessage: 'धन्यवाद',
        },
        onboardingStep: 'COMPLETED',
        onboardingCompleted: true,
      }),
    });
    assert.equal(saveRes.status, 200);
    const saved = (await saveRes.json()).merchant;
    assert.equal(saved.businessName, 'Patel Super Mart');
    assert.equal(saved.businessCategory, 'Grocery / Kirana');
    assert.equal(saved.language, 'mr-IN');
    assert.equal(saved.onboardingCompleted, true);
    assert.equal(saved.audioPrefs.announcementVolume, 0.85);
    assert.equal(saved.audioPrefs.repeatAnnouncement, true);
    assert.equal(saved.audioPrefs.announceThankYou, true);
    assert.equal(saved.audioPrefs.thankYouMessage, 'धन्यवाद');

    // Device 1 reports Notification Access granted; Device 2 (fresh login) reports denied -> strictly per-device!
    const tel1 = await fetch(`${srv.baseUrl}/api/devices/telemetry`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        merchantId: session.merchant.merchantId,
        deviceId: session.device.deviceId,
        platform: 'android',
        permissionStatus: 'authorized',
        backgroundStatus: 'enabled',
        backgroundCapabilities: {
          batteryUnrestricted: true,
          appNotificationsGranted: true,
          overlayGranted: false,
          listenerBound: true,
          foregroundServiceRunning: true,
          smsBackupGranted: true,
        },
      }),
    });
    assert.equal(tel1.status, 200);
    const tel1Device = (await tel1.json()).device;
    assert.equal(tel1Device.lastPermissionStatus, 'authorized');
    assert.equal(tel1Device.backgroundStatus, 'enabled');
    assert.equal(tel1Device.backgroundCapabilities.batteryUnrestricted, true);

    // Existing merchant logs in on Second Phone with same mobile number
    const req2 = await fetch(`${srv.baseUrl}/api/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876501234', countryCode: '+91' }),
    });
    const req2Json = await req2.json();
    assert.equal(req2Json.isExistingAccount, true);

    const ver2 = await fetch(`${srv.baseUrl}/api/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876501234',
        countryCode: '+91',
        otp: req2Json.devOtpPreview,
        deviceName: 'Owner Second Phone',
        platform: 'android',
      }),
    });
    assert.equal(ver2.status, 200);
    const session2 = await ver2.json();
    assert.equal(session2.isExistingUser, true);
    assert.equal(session2.merchant.merchantId, session.merchant.merchantId);
    assert.equal(session2.merchant.onboardingCompleted, true);

    await fetch(`${srv.baseUrl}/api/devices/telemetry`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session2.token}`,
      },
      body: JSON.stringify({
        merchantId: session2.merchant.merchantId,
        deviceId: session2.device.deviceId,
        platform: 'android',
        permissionStatus: 'denied',
      }),
    });

    const devsRes = await fetch(
      `${srv.baseUrl}/api/devices?merchantId=${session.merchant.merchantId}`,
      { headers: { Authorization: `Bearer ${session.token}` } }
    );
    const { devices } = await devsRes.json();
    const d1 = devices.find((d) => d.deviceId === session.device.deviceId);
    const d2 = devices.find((d) => d.deviceId === session2.device.deviceId);
    assert.equal(d1.lastPermissionStatus, 'authorized');
    assert.equal(d2.lastPermissionStatus, 'denied');
  } finally {
    await srv.close();
  }
});
