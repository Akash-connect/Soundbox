import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PostgresSoundboxStore } from '../src/pgStore.js';

const dbUrl = process.env.DATABASE_URL;

test('Neon PostgreSQL CRUD, idempotency, cursor pagination, and CSV export', { skip: !dbUrl }, async () => {
  const store = new PostgresSoundboxStore(dbUrl);
  const testMerchantId = `test-pg-${crypto.randomUUID().slice(0, 8)}`;
  const targetMerchantId = `test-pg-t-${crypto.randomUUID().slice(0, 8)}`;

  try {
    await store.migrate();
    await store.ping();

    const merchant = await store.updateMerchant(testMerchantId, {
      businessName: 'Neon Test Store',
      vpa: 'neontest@ybl',
      ownerPhone: '+919876543210',
      branchNote: 'Main Branch',
    });
    assert.equal(merchant.businessName, 'Neon Test Store');
    assert.equal(merchant.branchNote, 'Main Branch');

    const utr = `PG_UTR_${Date.now()}`;
    const first = await store.addTransaction({
      merchantId: testMerchantId,
      amount: 199.5,
      payerName: 'Sita',
      appName: 'PhonePe',
      source: 'android-listener',
      utr,
    });
    assert.equal(first.isDuplicate, false);
    assert.equal(first.transaction.amount, 199.5);
    assert.equal(first.transaction.branchNote, 'Main Branch');

    const dup = await store.addTransaction({
      merchantId: testMerchantId,
      amount: 199.5,
      utr,
    });
    assert.equal(dup.isDuplicate, true);

    const updatedBranch = await store.updateMerchant(testMerchantId, {
      branchNote: 'Counter 2',
    });
    assert.equal(updatedBranch.branchNote, 'Counter 2');

    const second = await store.addTransaction({
      merchantId: testMerchantId,
      amount: 350,
      payerName: 'Arjun',
      appName: 'Google Pay',
      utr: `${utr}_2`,
    });
    assert.equal(second.isDuplicate, false);
    assert.equal(second.transaction.branchNote, 'Counter 2');

    const filteredBranch = await store.getTransactions(testMerchantId, {
      branchNote: 'Counter 2',
    });
    assert.equal(filteredBranch.transactions.length, 1);
    assert.equal(filteredBranch.transactions[0].utr, `${utr}_2`);

    const clearedBranch = await store.updateMerchant(testMerchantId, {
      branchNote: '',
    });
    assert.equal(clearedBranch.branchNote, undefined);

    const page1 = await store.getTransactions(testMerchantId, { limit: 1 });
    assert.equal(page1.transactions.length, 1);
    assert.ok(page1.nextCursor);

    const page2 = await store.getTransactions(testMerchantId, {
      limit: 1,
      cursor: page1.nextCursor,
    });
    assert.equal(page2.transactions.length, 1);
    assert.notEqual(page1.transactions[0].id, page2.transactions[0].id);

    const csv = await store.exportTransactionsCsv(testMerchantId);
    assert.ok(csv.includes('branch_note'));
    assert.ok(csv.includes('Main Branch'));
    assert.ok(csv.includes('Counter 2'));
    assert.ok(csv.includes('Sita'));
    assert.ok(csv.includes('Arjun'));

    const summary = await store.getDailySummary(testMerchantId);
    assert.equal(summary.todayCount, 2);
    assert.equal(summary.todayTotal, 549.5);

    const regPhone = `9${String(Date.now()).slice(-9)}`;
    const regVpa = `pgshop_${crypto.randomUUID().slice(0, 6)}@ybl`;
    const registered = await store.registerAdminAccount({
      name: 'PG Admin Store',
      phone: regPhone,
      passwordHash: 'salt:hashval',
      language: 'hi-IN',
      vpa: regVpa,
    });
    assert.equal(registered.businessName, 'PG Admin Store');
    const updatedAdmin = await store.updateMerchant(registered.merchantId, {
      ownerPasswordHash: 'salt:updatedhash',
    });
    assert.equal(updatedAdmin.ownerPasswordHash, undefined);
    const authAfterReset = await store.getMerchantAuthRecord(registered.merchantId);
    assert.equal(authAfterReset.owner_password_hash, 'salt:updatedhash');
    const foundByPhone = await store.findMerchantByPhone(regPhone);
    assert.equal(foundByPhone.merchantId, registered.merchantId);

    const extraQr = await store.resolveOrCreateQrMerchant({
      vpa: `pgshop_branch2_${crypto.randomUUID().slice(0, 6)}@ibl`,
      businessName: 'PG Admin Store Branch 2',
      ownerPhone: regPhone,
      linkedAccountLast4: '8899',
      qrAllowedPackages: ['com.paytm.business'],
      branchNote: 'Counter 2 PG',
    });
    assert.equal(extraQr.created, true);
    assert.equal(extraQr.merchant.linkedAccountLast4, '8899');
    assert.deepEqual(extraQr.merchant.qrAllowedPackages, ['com.paytm.business']);

    // Primary login still resolves the passworded merchant first even after adding extra owned QRs
    const primaryAfterExtra = await store.findMerchantByPhone(regPhone);
    assert.equal(primaryAfterExtra.merchantId, registered.merchantId);

    const ownedMerchants = await store.listMerchantsByOwnerPhone(regPhone);
    assert.equal(ownedMerchants.length, 2);
    assert.ok(ownedMerchants.some((m) => m.merchantId === extraQr.merchant.merchantId));

    await store.pool.query('DELETE FROM merchants WHERE merchant_id = $1', [extraQr.merchant.merchantId]);
    await store.pool.query('DELETE FROM merchants WHERE merchant_id = $1', [registered.merchantId]);

    // Cashier QR assignment + push_tokens atomic migration on Neon PostgreSQL
    await store.updateMerchant(targetMerchantId, {
      businessName: 'Counter Two PG',
      vpa: 'countertwo@ptyes',
      branchNote: 'Counter 2',
    });
    const cashierDev = await store.registerDevice({
      merchantId: testMerchantId,
      deviceName: 'Cashier 1 PG',
      role: 'cashier',
      cashierPhone: '+919800001122',
    });
    await store.registerPushToken(
      testMerchantId,
      'ExponentPushToken[pg_assign_test]',
      'Cashier 1 PG',
      cashierDev.deviceId
    );
    const assigned = await store.assignDeviceMerchant({
      deviceId: cashierDev.deviceId,
      currentMerchantId: testMerchantId,
      targetMerchantId,
    });
    assert.equal(assigned.merchantId, targetMerchantId);
    const liveDev = await store.getDeviceById(cashierDev.deviceId);
    assert.equal(liveDev.merchantId, targetMerchantId);
    const oldTokens = await store.getPushTokens(testMerchantId);
    assert.equal(oldTokens.length, 0);
    const newTokens = await store.getPushTokens(targetMerchantId);
    assert.equal(newTokens.length, 1);
    assert.equal(newTokens[0].token, 'ExponentPushToken[pg_assign_test]');
    assert.equal(newTokens[0].deviceId, cashierDev.deviceId);

    // Registering a rotated Expo token + FCM token on same deviceId replaces older token of same kind cleanly
    await store.registerPushToken(
      targetMerchantId,
      'ExponentPushToken[pg_assign_rotated]',
      'Cashier 1 PG',
      cashierDev.deviceId
    );
    await store.registerPushToken(
      targetMerchantId,
      'fcm_token_valid_sample_1234567890',
      'Cashier 1 PG (FCM)',
      cashierDev.deviceId
    );
    await store.registerPushToken(
      targetMerchantId,
      'fcm_token_rotated_sample_0987654321',
      'Cashier 1 PG (FCM)',
      cashierDev.deviceId
    );
    const rotatedTokens = await store.getPushTokens(targetMerchantId);
    assert.equal(rotatedTokens.length, 2);
    assert.equal(
      rotatedTokens.some((t) => t.token === 'ExponentPushToken[pg_assign_rotated]'),
      true
    );
    assert.equal(
      rotatedTokens.some((t) => t.token === 'fcm_token_rotated_sample_0987654321'),
      true
    );

    await store.deletePushToken('fcm_token_rotated_sample_0987654321');
    const afterDeleteTokens = await store.getPushTokens(targetMerchantId);
    assert.equal(afterDeleteTokens.length, 1);
    assert.equal(afterDeleteTokens[0].token, 'ExponentPushToken[pg_assign_rotated]');
  } finally {
    // Clean up test merchants (CASCADE deletes transactions & devices & push tokens)
    await store.pool.query('DELETE FROM merchants WHERE merchant_id = $1', [testMerchantId]);
    await store.pool.query('DELETE FROM merchants WHERE merchant_id = $1', [targetMerchantId]);
    await store.close();
  }
});
