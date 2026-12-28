import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS,
  HOUR_MS,
  SUBSCRIPTION_TRIAL_ENABLED,
  TRIAL_DURATION_DAYS,
  TRIAL_DURATION_MS,
  buildDefaultSubscription,
  calculateUpgradePreview,
  cancelSubscriptionAutopayState,
  changeSubscriptionAutopayAppState,
  formatRemainingDuration,
  getSubscriptionTimelineSnapshot,
  isSubscriptionPaymentRequired,
  reconcileSubscriptionState,
  resumeSubscriptionAutopayState,
  setSubscriptionPreferencesState,
  toggleSubscriptionReminderState,
  upgradeSubscriptionPlanState,
} from '../src/utils/subscription.ts';

test('creates a 7-day ₹0 free trial with selected UPI AutoPay app and initial invoice', () => {
  assert.equal(SUBSCRIPTION_TRIAL_ENABLED, true);
  assert.equal(TRIAL_DURATION_DAYS, 7);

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
    TRIAL_DURATION_MS
  );
});

test('generates Blinkist-style timeline milestones and upgrade window during active 7-day trial', () => {
  const start = new Date('2026-12-12T05:00:00.000Z');
  const sub = buildDefaultSubscription(start, 'paytm');

  // Day 1 (2 hours into 7-day trial)
  const earlyNow = new Date(start.getTime() + 2 * HOUR_MS);
  const earlySnap = getSubscriptionTimelineSnapshot(sub, earlyNow);
  assert.equal(earlySnap.status, 'trial');
  assert.equal(earlySnap.elapsedLabel, 'Day 1 of 7');
  assert.equal(earlySnap.upgradeWindow.urgency, 'optimal');
  assert.equal(earlySnap.upgradeWindow.recommendedPlanId, 'annual');
  assert.equal(earlySnap.milestones.length, 4);
  assert.equal(earlySnap.milestones[0].state, 'done');
  assert.equal(earlySnap.milestones[1].state, 'upcoming');

  // Final day (6h remaining -> urgent reminder window)
  const lateNow = new Date(start.getTime() + 6 * DAY_MS + 18 * HOUR_MS);
  const lateSnap = getSubscriptionTimelineSnapshot(sub, lateNow);
  assert.equal(lateSnap.statusTone, 'warning');
  assert.equal(lateSnap.upgradeWindow.urgency, 'urgent');
  assert.equal(lateSnap.milestones[1].state, 'current');
  assert.match(lateSnap.countdownHeadline, /6h/);
});

test('expires 7-day trial after 7 days without verified payment until subscription is paid', () => {
  const start = new Date('2026-12-12T05:00:00.000Z');
  const sub = buildDefaultSubscription(start, 'gpay');

  const midTrial = new Date(start.getTime() + 3 * DAY_MS);
  assert.equal(isSubscriptionPaymentRequired(sub, midTrial), false);

  const afterTrial = new Date(start.getTime() + 7 * DAY_MS + 2 * HOUR_MS);
  const expiredAfterTrial = reconcileSubscriptionState(sub, afterTrial);
  assert.equal(expiredAfterTrial.status, 'expired');
  assert.equal(expiredAfterTrial.invoices.length, 1);
  assert.equal(isSubscriptionPaymentRequired(sub, afterTrial), true);

  const cancelledDuringTrial = cancelSubscriptionAutopayState(
    sub,
    new Date(start.getTime() + 4 * HOUR_MS)
  );
  assert.equal(cancelledDuringTrial.status, 'cancelled');
  assert.equal(cancelledDuringTrial.autoRenew, false);

  const expiredCancelled = reconcileSubscriptionState(cancelledDuringTrial, afterTrial);
  assert.equal(expiredCancelled.status, 'expired');
  const expiredSnap = getSubscriptionTimelineSnapshot(expiredCancelled, afterTrial);
  assert.equal(expiredSnap.statusTone, 'danger');
  assert.equal(expiredSnap.upgradeWindow.urgency, 'urgent');

  const { subscription: paidSub } = upgradeSubscriptionPlanState(
    expiredAfterTrial,
    'monthly',
    afterTrial
  );
  assert.equal(paidSub.status, 'active');
  assert.equal(paidSub.planId, 'monthly');
  assert.equal(isSubscriptionPaymentRequired(paidSub, afterTrial), false);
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
