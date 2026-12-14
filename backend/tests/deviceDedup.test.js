import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SoundboxStore } from '../src/store.js';
import { SoundboxWsHub } from '../src/wsHub.js';
import { createApp } from '../src/app.js';
import { verifyJwt } from '../src/auth.js';

const TEST_JWT_SECRET = 'test_jwt_secret_device_dedup_123456';

async function startServer() {
  const store = new SoundboxStore(null);
  await store.migrate();
  const wsHub = new SoundboxWsHub();
  const app = createApp({
    store,
    wsHub,
    config: {
      enableExpoPush: false,
      jwtSecret: TEST_JWT_SECRET,
      allowUnauthenticatedDemo: false,
    },
  });
  const server = http.createServer(app);
  wsHub.attach(server, {
    onDeviceTouch: (deviceId) => {
      void store.touchDevice(deviceId);
    },
    authValidator: async ({ token, merchantId }) => {
      const decoded = verifyJwt(token, TEST_JWT_SECRET);
      if (!decoded || decoded.merchantId !== merchantId) {
        return { allowed: false, reason: 'Unauthorized' };
      }
      if (decoded.deviceId && (await store.isDeviceRevoked(decoded.deviceId))) {
        return { allowed: false, reason: 'Revoked' };
      }
      return {
        allowed: true,
        merchantId: decoded.merchantId,
        deviceId: decoded.deviceId,
        role: decoded.role,
      };
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    store,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await wsHub.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('Same installationId reuses single device across sign-out/re-login and concurrent resolve-qr', async () => {
  const srv = await startServer();
  try {
    const installA = 'inst_phone_samsung_a';
    const installB = 'inst_phone_pixel_b';

    // Simulate concurrent resolve-qr race with identical installationId
    const [r1, r2, r3] = await Promise.all([
      fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vpa: 'dedupshop@okaxis',
          businessName: 'Dedup Shop',
          deviceName: 'Samsung SM-A546E',
          installationId: installA,
        }),
      }),
      fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vpa: 'dedupshop@okaxis',
          businessName: 'Dedup Shop',
          deviceName: 'Samsung SM-A546E',
          installationId: installA,
        }),
      }),
      fetch(`${srv.baseUrl}/api/merchants/resolve-qr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vpa: 'dedupshop@okaxis',
          businessName: 'Dedup Shop',
          deviceName: 'Samsung SM-A546E',
          installationId: installA,
        }),
      }),
    ]);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 200);

    const b1 = await r1.json();
    const b2 = await r2.json();
    const b3 = await r3.json();
    assert.equal(b1.device.deviceId, b2.device.deviceId);
    assert.equal(b1.device.deviceId, b3.device.deviceId);

    // Pair same cashier phone twice with installB (e.g. after signOut clearing deviceId)
    const pair1 = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: b1.merchant.pairingCode,
        cashierPhone: '9876543210',
        deviceName: 'Google Pixel 7',
        installationId: installB,
      }),
    });
    assert.equal(pair1.status, 200);
    const p1 = await pair1.json();

    const pair2 = await fetch(`${srv.baseUrl}/api/merchants/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingCode: b1.merchant.pairingCode,
        cashierPhone: '9876543210',
        deviceName: 'Google Pixel 7',
        installationId: installB,
      }),
    });
    assert.equal(pair2.status, 200);
    const p2 = await pair2.json();
    assert.equal(p1.device.deviceId, p2.device.deviceId);

    // Verify listDevices only contains 2 real devices (1 owner + 1 cashier)
    const listRes = await fetch(
      `${srv.baseUrl}/api/devices?merchantId=${encodeURIComponent(b1.merchant.merchantId)}`,
      { headers: { Authorization: `Bearer ${b1.token}` } }
    );
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.devices.length, 2);
  } finally {
    await srv.close();
  }
});
