import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaymentReports,
  computeYAxisScale,
  formatCompactAxisAmount,
  formatComparisonDelta,
} from '../src/utils/reportAnalytics.ts';
import type { PaymentTransaction } from '../src/types/soundbox.ts';

function makeTx(id: string, amount: number, localDate: Date): PaymentTransaction {
  return {
    id,
    merchantId: 'merch_test',
    amount,
    currency: 'INR',
    payerName: 'Customer',
    appName: 'PhonePe',
    source: 'android-listener',
    utr: `UTR${id}`,
    status: 'SUCCESS',
    createdAt: localDate.toISOString(),
  };
}

test('returns zeroed buckets across all 5 periods when empty', () => {
  const now = new Date(2026, 11, 9, 15, 30, 0); // Wed 9 Dec 2026
  const summary = buildPaymentReports([], now);

  assert.equal(summary.today.total, 0);
  assert.equal(summary.today.points.length, 6);
  assert.deepEqual(
    summary.today.points.map((p) => p.label),
    ['12 AM', '4 AM', '8 AM', '12 PM', '4 PM', '8 PM']
  );
  assert.equal(summary.yesterday.total, 0);
  assert.equal(summary.week.points.length, 3); // 7 Mon, 8 Tue, 9 Wed
  assert.deepEqual(
    summary.week.points.map((p) => p.label),
    ['7 Mon', '8 Tue', '9 Wed']
  );
  assert.equal(summary.month.points.length, 9); // 1 Tue .. 9 Wed
  assert.equal(summary.year.points.length, 12); // Jan .. Dec
  assert.equal(summary.totalTransactionsAnalyzed, 0);
});

test('aggregates hourly, weekly, monthly, and yearly earnings dynamically', () => {
  const now = new Date(2026, 11, 9, 15, 30, 0); // Wed 9 Dec 2026
  const txs: PaymentTransaction[] = [
    // Today (Dec 9): 130 at 5 AM (4 AM bucket), 36 at 9 AM (8 AM bucket), 22 at 1 PM (12 PM bucket) => 188
    makeTx('t1', 130, new Date(2026, 11, 9, 5, 15, 0)),
    makeTx('t2', 36, new Date(2026, 11, 9, 9, 45, 0)),
    makeTx('t3', 22, new Date(2026, 11, 9, 13, 10, 0)),
    // Yesterday (Dec 8): 61 at 5 PM (4 PM bucket)
    makeTx('y1', 61, new Date(2026, 11, 8, 17, 20, 0)),
    // Day before yesterday (Dec 7 - Monday of this week): 100 at 10 AM
    makeTx('d1', 100, new Date(2026, 11, 7, 10, 0, 0)),
    // Previous week (Dec 4): 200
    makeTx('pw1', 200, new Date(2026, 11, 4, 14, 0, 0)),
    // Previous month (Nov 15): 400
    makeTx('pm1', 400, new Date(2026, 10, 15, 11, 0, 0)),
    // Previous year (Oct 2025): 1000
    makeTx('py1', 1000, new Date(2025, 9, 10, 12, 0, 0)),
  ];

  const report = buildPaymentReports(txs, now);

  assert.equal(report.today.total, 188);
  assert.equal(report.today.count, 3);
  assert.equal(report.today.points[1].amount, 130); // 4 AM bucket
  assert.equal(report.today.points[2].amount, 36); // 8 AM bucket
  assert.equal(report.today.points[3].amount, 22); // 12 PM bucket
  assert.equal(report.today.peakLabel, '4 AM – 8 AM');
  assert.equal(report.today.peakAmount, 130);
  // 188 vs 61 => +208%
  assert.equal(report.today.comparison.pct, 208);
  assert.equal(report.today.comparison.tone, 'positive');
  assert.equal(report.today.comparison.text, '+208% from yesterday');

  assert.equal(report.yesterday.total, 61);
  assert.equal(report.yesterday.points[4].amount, 61); // 4 PM bucket
  // 61 vs 100 => -39%
  assert.equal(report.yesterday.comparison.pct, -39);
  assert.equal(report.yesterday.comparison.tone, 'negative');
  assert.equal(report.yesterday.comparison.text, '-39% from day before');

  // Week: Dec 7 (100) + Dec 8 (61) + Dec 9 (188) = 349 vs last week (200) => +75%
  assert.equal(report.week.total, 349);
  assert.deepEqual(
    report.week.points.map((p) => p.amount),
    [100, 61, 188]
  );
  assert.equal(report.week.comparison.pct, 75);

  // Month (Dec): 200 (Dec 4) + 100 (Dec 7) + 61 (Dec 8) + 188 (Dec 9) = 549 vs Nov (400) => +37%
  assert.equal(report.month.total, 549);
  assert.equal(report.month.points[3].amount, 200); // Dec 4
  assert.equal(report.month.points[8].amount, 188); // Dec 9
  assert.equal(report.month.comparison.pct, 37);

  // Year (2026): Nov (400) + Dec (549) = 949 vs 2025 (1000) => -5%
  assert.equal(report.year.total, 949);
  assert.equal(report.year.points[10].amount, 400); // Nov
  assert.equal(report.year.points[11].amount, 549); // Dec
  assert.equal(report.year.comparison.pct, -5);
});

test('handles single Monday point and month boundary comparisons without zero division', () => {
  const monday = new Date(2026, 11, 7, 9, 0, 0); // Mon 7 Dec 2026
  const report = buildPaymentReports([makeTx('m1', 500, monday)], monday);

  assert.equal(report.week.points.length, 1);
  assert.equal(report.week.points[0].label, '7 Mon');
  assert.equal(report.week.total, 500);
  assert.equal(report.today.comparison.pct, null);
  assert.equal(report.today.comparison.tone, 'positive');
  assert.match(report.today.comparison.text, /Up from ₹0/);

  const zeroDelta = formatComparisonDelta(0, 0, 0, 'from yesterday');
  assert.equal(zeroDelta.pct, 0);
  assert.equal(zeroDelta.tone, 'neutral');
});

test('ignores invalid amounts and timestamps gracefully', () => {
  const now = new Date(2026, 11, 9, 12, 0, 0);
  const badTxs: PaymentTransaction[] = [
    makeTx('ok', 150, now),
    makeTx('neg', -50, now),
    {
      ...makeTx('badDate', 200, now),
      createdAt: 'not-a-date',
    },
  ];
  const report = buildPaymentReports(badTxs, now);
  assert.equal(report.today.total, 150);
  assert.equal(report.totalTransactionsAnalyzed, 1);
});

test('computes readable Y-axis ticks and compact formatting', () => {
  const empty = computeYAxisScale([0, 0, 0]);
  assert.deepEqual(empty.ticks, [0, 25, 50, 75, 100]);

  const small = computeYAxisScale([0, 61, 0]);
  assert.deepEqual(small.ticks, [0, 20, 40, 60, 80]);

  const mid = computeYAxisScale([130, 36, 22]);
  assert.deepEqual(mid.ticks, [0, 50, 100, 150]);

  const large = computeYAxisScale([0, 249]);
  assert.ok(large.max >= 249);
  assert.ok(large.ticks.length >= 4 && large.ticks.length <= 6);

  assert.equal(formatCompactAxisAmount(0), '0');
  assert.equal(formatCompactAxisAmount(150), '150');
  assert.equal(formatCompactAxisAmount(2500), '2.5k');
  assert.equal(formatCompactAxisAmount(150000), '1.5L');
});

test('ranks payment apps by collection share for each period', () => {
  const now = new Date(2026, 11, 9, 15, 0, 0);
  const txs: PaymentTransaction[] = [
    { ...makeTx('a1', 300, now), appName: 'PhonePe' },
    { ...makeTx('a2', 100, now), appName: 'Google Pay' },
    { ...makeTx('a3', 100, now), appName: 'PhonePe' },
  ];

  const report = buildPaymentReports(txs, now);
  assert.equal(report.today.topApp?.appName, 'PhonePe');
  assert.equal(report.today.topApp?.amount, 400);
  assert.equal(report.today.topApp?.count, 2);
  assert.equal(report.today.topApp?.sharePct, 80);
  assert.equal(report.today.appBreakdown.length, 2);
  assert.equal(report.today.appBreakdown[1].appName, 'Google Pay');
  assert.equal(report.today.appBreakdown[1].sharePct, 20);
});
