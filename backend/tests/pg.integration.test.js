import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PostgresSoundboxStore } from '../src/pgStore.js';

const dbUrl = process.env.DATABASE_URL;

test('Neon PostgreSQL CRUD, idempotency, cursor pagination, and CSV export', { skip: !dbUrl }, async () => {
  const store = new PostgresSoundboxStore(dbUrl);
  const testMerchantId = `test-pg-${crypto.randomUUID().slice(0, 8)}`;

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
    await store.pool.query('DELETE FROM merchants WHERE merchant_id = $1', [registered.merchantId]);
  } finally {
    // Clean up test merchant (CASCADE deletes transactions & devices)
    await store.pool.query('DELETE FROM merchants WHERE merchant_id = $1', [testMerchantId]);
    await store.close();
  }
});
