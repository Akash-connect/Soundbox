import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCompleteOnboarding,
  createInitialOnboardingState,
  getPreviousOnboardingStep,
  markStepCompleted,
  resolveResumedOnboardingStep,
  validateMobileNumber,
  validateOtpCode,
} from '../src/utils/onboardingState.ts';

test('validates Indian and international mobile numbers and 6-digit OTPs cleanly', () => {
  const validIn = validateMobileNumber('9876543210', '+91');
  assert.equal(validIn.valid, true);
  assert.equal(validIn.normalized, '+919876543210');

  const shortIn = validateMobileNumber('98765', '+91');
  assert.equal(shortIn.valid, false);

  const validUs = validateMobileNumber('4155551234', '+1');
  assert.equal(validUs.valid, true);
  assert.equal(validUs.normalized, '+14155551234');

  assert.equal(validateOtpCode('123456').valid, true);
  assert.equal(validateOtpCode('123').valid, false);
});

test('prevents marking onboarding complete when mandatory steps or sound test are incomplete', () => {
  const initial = createInitialOnboardingState();
  const missingAuth = canCompleteOnboarding({
    state: initial,
    merchant: { businessName: 'Gupta Store', ownerPhone: null, vpa: '', merchantId: 'mob_1' },
  });
  assert.equal(missingAuth.ok, false);

  const verifiedNoSound = { ...initial, phoneVerified: true, soundTestPassed: false };
  const missingTest = canCompleteOnboarding({
    state: verifiedNoSound,
    merchant: { businessName: 'Gupta Store', ownerPhone: '+919876543210', vpa: '', merchantId: 'mob_1' },
  });
  assert.equal(missingTest.ok, false);

  const ready = { ...verifiedNoSound, soundTestPassed: true };
  assert.equal(
    canCompleteOnboarding({
      state: ready,
      merchant: { businessName: 'Gupta Store', ownerPhone: '+919876543210', vpa: '', merchantId: 'mob_1' },
    }).ok,
    true
  );
});

test('persists step progression, handles app restart mid-onboarding, and avoids repeating verified OTP on Back', () => {
  let state = createInitialOnboardingState();
  state = markStepCompleted(state, 'WELCOME', 'MOBILE_REGISTRATION');
  state = markStepCompleted(state, 'MOBILE_REGISTRATION', 'OTP_VERIFICATION');
  state = markStepCompleted(state, 'OTP_VERIFICATION', 'BUSINESS_PROFILE');
  state = { ...state, phoneVerified: true, phone: '+919876543210' };
  state = markStepCompleted(state, 'BUSINESS_PROFILE', 'LANGUAGE_SELECTION');
  state = markStepCompleted(state, 'LANGUAGE_SELECTION', 'NOTIFICATION_PERMISSION');

  // App restarts mid-onboarding on Step 6
  const resumed = resolveResumedOnboardingStep({
    localState: state,
    merchant: {
      merchantId: 'mob_abc',
      businessName: 'Gupta Store',
      onboardingStep: 'NOTIFICATION_PERMISSION',
      onboardingCompleted: false,
    },
    hasAuthToken: true,
    deviceRole: 'owner',
    localCompletedFlag: false,
  });
  assert.equal(resumed, 'NOTIFICATION_PERMISSION');

  // Stepping back from BUSINESS_PROFILE once OTP verified returns to WELCOME rather than repeating OTP
  assert.equal(getPreviousOnboardingStep('BUSINESS_PROFILE', state), 'WELCOME');

  // Existing completed user jumps directly to COMPLETED
  const doneResumed = resolveResumedOnboardingStep({
    localState: createInitialOnboardingState(),
    merchant: {
      merchantId: 'mob_abc',
      businessName: 'Gupta Store',
      onboardingCompleted: true,
    },
    hasAuthToken: true,
    deviceRole: 'owner',
    localCompletedFlag: false,
  });
  assert.equal(doneResumed, 'COMPLETED');
});
