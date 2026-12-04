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
    });
    assert.equal(merchant.businessName, 'Neon Test Store');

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

    const dup = await store.addTransaction({
      merchantId: testMerchantId,
      amount: 199.5,
      utr,
    });
    assert.equal(dup.isDuplicate, true);

    const second = await store.addTransaction({
      merchantId: testMerchantId,
      amount: 350,
      payerName: 'Arjun',
      appName: 'Google Pay',
      utr: `${utr}_2`,
    });
    assert.equal(second.isDuplicate, false);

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
    assert.ok(csv.includes('Sita'));
    assert.ok(csv.includes('Arjun'));

    const summary = await store.getDailySummary(testMerchantId);
    assert.equal(summary.todayCount, 2);
    assert.equal(summary.todayTotal, 549.5);
  } finally {
    // Clean up test merchant (CASCADE deletes transactions & devices)
    await store.pool.query('DELETE FROM merchants WHERE merchant_id = $1', [testMerchantId]);
    await store.close();
  }
});
