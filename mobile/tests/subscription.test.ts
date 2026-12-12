import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS,
  HOUR_MS,
  buildDefaultSubscription,
  calculateUpgradePreview,
  cancelSubscriptionAutopayState,
  changeSubscriptionAutopayAppState,
  formatRemainingDuration,
  getSubscriptionTimelineSnapshot,
  reconcileSubscriptionState,
  resumeSubscriptionAutopayState,
  setSubscriptionPreferencesState,
  toggleSubscriptionReminderState,
  upgradeSubscriptionPlanState,
} from '../src/utils/subscription.ts';

test('creates a 1-day ₹0 free trial with selected UPI AutoPay app and initial invoice', () => {
  const start = new Date('2026-12-12T05:00:00.000Z');
  const sub = buildDefaultSubscription(start, 'phonepe');

  assert.equal(sub.planId, 'trial');
  assert.equal(sub.status, 'trial');
  assert.equal(sub.autopayAppId, 'phonepe');
  assert.equal(sub.autoRenew, true);
  assert.equal(sub.reminderEnabled, true);
  assert.equal(sub.invoices.length, 1);
  assert.equal(sub.invoices[0].amount, 0);
  assert.equal(sub.invoices[0].status, 'TRIAL');
  assert.equal(
    new Date(sub.trialEndsAt).getTime() - new Date(sub.trialStartedAt).getTime(),
    DAY_MS
  );
});

test('generates Blinkist-style timeline milestones and upgrade window during active trial', () => {
  const start = new Date('2026-12-12T05:00:00.000Z');
  const sub = buildDefaultSubscription(start, 'paytm');

  // 2 hours into trial (22 hours left)
  const earlyNow = new Date(start.getTime() + 2 * HOUR_MS);
  const earlySnap = getSubscriptionTimelineSnapshot(sub, earlyNow);
  assert.equal(earlySnap.status, 'trial');
  assert.equal(earlySnap.upgradeWindow.urgency, 'optimal');
  assert.equal(earlySnap.upgradeWindow.recommendedPlanId, 'annual');
  assert.equal(earlySnap.milestones.length, 4);
  assert.equal(earlySnap.milestones[0].state, 'done');
  assert.equal(earlySnap.milestones[1].state, 'upcoming');

  // 21 hours into trial (3 hours left -> final hours urgent reminder window)
  const lateNow = new Date(start.getTime() + 21 * HOUR_MS);
  const lateSnap = getSubscriptionTimelineSnapshot(sub, lateNow);
  assert.equal(lateSnap.statusTone, 'warning');
  assert.equal(lateSnap.upgradeWindow.urgency, 'urgent');
  assert.equal(lateSnap.milestones[1].state, 'current');
  assert.match(lateSnap.countdownHeadline, /3h/);
});

test('auto-converts trial to Monthly Pro after 24h when AutoPay is enabled, or expires if cancelled', () => {
  const start = new Date('2026-12-12T05:00:00.000Z');
  const sub = buildDefaultSubscription(start, 'gpay');

  const afterTrial = new Date(start.getTime() + DAY_MS + 2 * HOUR_MS);
  const converted = reconcileSubscriptionState(sub, afterTrial);
  assert.equal(converted.status, 'active');
  assert.equal(converted.planId, 'monthly');
  assert.equal(converted.invoices[0].amount, 79);
  assert.equal(converted.invoices[0].status, 'PAID');

  const cancelledDuringTrial = cancelSubscriptionAutopayState(sub, new Date(start.getTime() + 4 * HOUR_MS));
  assert.equal(cancelledDuringTrial.status, 'cancelled');
  assert.equal(cancelledDuringTrial.autoRenew, false);

  const expiredAfterTrial = reconcileSubscriptionState(cancelledDuringTrial, afterTrial);
  assert.equal(expiredAfterTrial.status, 'expired');
  const expiredSnap = getSubscriptionTimelineSnapshot(expiredAfterTrial, afterTrial);
  assert.equal(expiredSnap.statusTone, 'danger');
  assert.equal(expiredSnap.upgradeWindow.urgency, 'urgent');
});

test('calculates prorated unused credit when upgrading mid-cycle from Monthly to Annual', () => {
  const start = new Date('2026-12-01T00:00:00.000Z');
  const trialSub = buildDefaultSubscription(start, 'phonepe');
  const upgradeStart = new Date('2026-12-01T06:00:00.000Z');
  const { subscription: monthlySub } = upgradeSubscriptionPlanState(
    trialSub,
    'monthly',
    upgradeStart
  );

  assert.equal(monthlySub.planId, 'monthly');
  assert.equal(monthlySub.status, 'active');

  // 15 days into 30-day Monthly ₹79 cycle -> ~50% unused credit (₹39)
  const midCycle = new Date(upgradeStart.getTime() + 15 * DAY_MS);
  const preview = calculateUpgradePreview(monthlySub, 'annual', midCycle);

  assert.equal(preview.basePrice, 599);
  assert.equal(preview.prorationCredit, 39);
  assert.equal(preview.payableToday, 560);
  assert.equal(preview.isCurrentPlan, false);
  assert.equal(preview.isDowngrade, false);

  const { subscription: annualSub } = upgradeSubscriptionPlanState(
    monthlySub,
    'annual',
    midCycle
  );
  assert.equal(annualSub.planId, 'annual');
  assert.equal(annualSub.invoices[0].amount, 560);
  assert.equal(annualSub.invoices[0].creditApplied, 39);

  const annualSnap = getSubscriptionTimelineSnapshot(annualSub, midCycle);
  assert.equal(annualSnap.upgradeWindow.urgency, 'best_plan');
  assert.equal(annualSnap.statusTone, 'success');
});

test('supports cancelling, resuming, switching UPI AutoPay app, and toggling reminders', () => {
  const start = new Date('2026-12-12T05:00:00.000Z');
  let sub = buildDefaultSubscription(start, 'paytm');

  sub = changeSubscriptionAutopayAppState(sub, 'upi', start);
  assert.equal(sub.autopayAppId, 'upi');

  sub = toggleSubscriptionReminderState(sub, false, start);
  assert.equal(sub.reminderEnabled, false);

  const cancelAt = new Date(start.getTime() + 2 * HOUR_MS);
  sub = cancelSubscriptionAutopayState(sub, cancelAt);
  assert.equal(sub.status, 'cancelled');
  assert.equal(sub.autoRenew, false);

  const resumed = resumeSubscriptionAutopayState(sub, new Date(start.getTime() + 3 * HOUR_MS));
  assert.equal(resumed.status, 'trial');
  assert.equal(resumed.autoRenew, true);
  assert.equal(resumed.cancelledAt, null);
});

test('formats remaining durations cleanly across minutes, hours, and days', () => {
  assert.equal(formatRemainingDuration(0), 'Ended');
  assert.equal(formatRemainingDuration(25 * 60 * 1000), '25m left');
  assert.equal(formatRemainingDuration(5 * HOUR_MS + 30 * 60 * 1000), '5h 30m left');
  assert.equal(formatRemainingDuration(10 * DAY_MS), '10 days left');
});

test('supports switching between AutoPay and Manual mode and preferred payment methods', () => {
  const start = new Date('2026-12-12T05:00:00.000Z');
  let sub = buildDefaultSubscription(start, 'phonepe', 'autopay', 'any');
  assert.equal(sub.billingMode, 'autopay');
  assert.equal(sub.preferredMethod, 'any');
  assert.equal(sub.mandateStatus, 'pending');

  sub = setSubscriptionPreferencesState(
    sub,
    { billingMode: 'manual', preferredMethod: 'card', autopayAppId: 'gpay' },
    start
  );
  assert.equal(sub.billingMode, 'manual');
  assert.equal(sub.preferredMethod, 'card');
  assert.equal(sub.autopayAppId, 'gpay');
  assert.equal(sub.autoRenew, false);

  const snap = getSubscriptionTimelineSnapshot(sub, start);
  assert.equal(snap.billingMode, 'manual');
  assert.equal(snap.preferredMethod, 'card');
  assert.equal(snap.paymentMethodMeta.label, 'Card');
});
