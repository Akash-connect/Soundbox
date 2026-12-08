import type {
  MerchantProfile,
  OnboardingAuthMode,
  OnboardingState,
  OnboardingStep,
} from '../types/soundbox';

export const ONBOARDING_STEP_ORDER: OnboardingStep[] = [
  'WELCOME',
  'MOBILE_REGISTRATION',
  'OTP_VERIFICATION',
  'BUSINESS_PROFILE',
  'LANGUAGE_SELECTION',
  'NOTIFICATION_PERMISSION',
  'PAYMENT_APP_CONFIGURATION',
  'AUDIO_CONFIGURATION',
  'SOUND_TEST',
  'COMPLETED',
];

export const BUSINESS_CATEGORIES = [
  'Grocery / Kirana',
  'Cafe & Restaurant',
  'Retail & Clothing',
  'Pharmacy & Medical',
  'Electronics & Mobile',
  'Salon & Services',
  'Hardware & Auto',
  'Other Business',
] as const;

export interface CountryCodeOption {
  code: string;
  label: string;
  minDigits: number;
  maxDigits: number;
}

export const COUNTRY_CODES: CountryCodeOption[] = [
  { code: '+91', label: 'India (+91)', minDigits: 10, maxDigits: 10 },
  { code: '+1', label: 'US / Canada (+1)', minDigits: 10, maxDigits: 10 },
  { code: '+44', label: 'UK (+44)', minDigits: 10, maxDigits: 11 },
  { code: '+971', label: 'UAE (+971)', minDigits: 8, maxDigits: 10 },
  { code: '+65', label: 'Singapore (+65)', minDigits: 8, maxDigits: 8 },
];

export interface OnboardingPaymentAppItem {
  id: string;
  name: string;
  subtitle: string;
  packages: string[];
  accentColor: string;
  iconName: string;
}

export const SUPPORTED_PAYMENT_APPS: OnboardingPaymentAppItem[] = [
  {
    id: 'gpay',
    name: 'Google Pay',
    subtitle: 'Personal & GPay for Business',
    packages: [
      'com.google.android.apps.nbu.paisa.user',
      'com.google.android.apps.nbu.paisa.merchant',
    ],
    accentColor: '#1A73E8',
    iconName: 'google',
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    subtitle: 'PhonePe & PhonePe Business',
    packages: ['com.phonepe.app', 'com.phonepe.app.business'],
    accentColor: '#5F259F',
    iconName: 'cellphone-nfc',
  },
  {
    id: 'paytm',
    name: 'Paytm',
    subtitle: 'Paytm & Paytm for Business',
    packages: ['net.one97.paytm', 'com.paytm.business'],
    accentColor: '#00BAF2',
    iconName: 'wallet-outline',
  },
  {
    id: 'bhim',
    name: 'BHIM',
    subtitle: 'NPCI BHIM UPI App',
    packages: ['in.org.npci.upiapp'],
    accentColor: '#059669',
    iconName: 'bank-transfer',
  },
  {
    id: 'others',
    name: 'Other Supported UPI Apps',
    subtitle: 'BharatPe, Amazon Pay, CRED, WhatsApp Pay & Bank SMS',
    packages: [
      'com.bharatpe.app',
      'com.bharatpe.merchant',
      'in.amazon.mShop.android.shopping',
      'com.amazon.mShop.android.shopping',
      'com.dreamplug.androidapp',
      'com.whatsapp',
      'com.naviapp',
      'money.super.payments',
      'com.mobikwik_new',
      'com.myairtelapp',
      'com.jio.myjio',
      'com.google.android.apps.messaging',
      'com.samsung.android.messaging',
      'com.android.mms',
      'com.oplus.mms',
      'com.coloros.mms',
      'com.miui.mms',
    ],
    accentColor: '#0F172A',
    iconName: 'apps',
  },
];

export function createInitialOnboardingState(): OnboardingState {
  return {
    currentStep: 'WELCOME',
    completedSteps: [],
    authMode: 'register',
    countryCode: '+91',
    phone: '',
    phoneVerified: false,
    isExistingUser: false,
    notificationPermissionChecked: false,
    audioTested: false,
    soundTestPassed: false,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeOnboardingStepValue(step?: string | null): OnboardingStep {
  const upper = String(step || '').trim().toUpperCase();
  if ((ONBOARDING_STEP_ORDER as string[]).includes(upper)) {
    return upper as OnboardingStep;
  }
  return 'WELCOME';
}

export function getOnboardingStepIndex(step: OnboardingStep): number {
  const idx = ONBOARDING_STEP_ORDER.indexOf(step);
  return idx >= 0 ? idx : 0;
}

export function validateMobileNumber(
  rawPhone: string,
  countryCode = '+91'
): { valid: boolean; normalized: string; error?: string } {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  const option = COUNTRY_CODES.find((c) => c.code === countryCode) || COUNTRY_CODES[0];
  if (!digits) {
    return { valid: false, normalized: '', error: 'Enter your mobile number' };
  }
  if (option.code === '+91') {
    const clean10 = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    if (clean10.length !== 10 || !/^[6-9]\d{9}$/.test(clean10)) {
      return {
        valid: false,
        normalized: '',
        error: 'Enter a valid 10-digit Indian mobile number',
      };
    }
    return { valid: true, normalized: `+91${clean10}` };
  }
  if (digits.length < option.minDigits || digits.length > option.maxDigits) {
    return {
      valid: false,
      normalized: '',
      error: `Enter ${option.minDigits}-${option.maxDigits} digits for ${option.label}`,
    };
  }
  return { valid: true, normalized: `${option.code}${digits}` };
}

export function validateOtpCode(otp: string): { valid: boolean; clean: string; error?: string } {
  const clean = String(otp || '').replace(/\D/g, '');
  if (clean.length !== 6) {
    return { valid: false, clean, error: 'Enter the 6-digit OTP code' };
  }
  return { valid: true, clean };
}

export function canCompleteOnboarding(params: {
  state: OnboardingState;
  merchant: Pick<MerchantProfile, 'businessName' | 'ownerPhone' | 'vpa' | 'merchantId'>;
  deviceRole?: 'owner' | 'cashier';
}): { ok: boolean; reason?: string } {
  const { state, merchant, deviceRole = 'owner' } = params;
  if (deviceRole === 'cashier') {
    if (!merchant.merchantId) {
      return { ok: false, reason: 'Connect to a shop pairing code first' };
    }
    return { ok: true };
  }

  const hasAuth = state.phoneVerified || Boolean(merchant.ownerPhone) || Boolean(merchant.vpa?.includes('@'));
  if (!hasAuth) {
    return { ok: false, reason: 'Complete mobile OTP verification first' };
  }
  if (!merchant.businessName?.trim()) {
    return { ok: false, reason: 'Enter your business / shop name before finishing' };
  }
  if (!state.soundTestPassed) {
    return { ok: false, reason: 'Run the Soundbox audio test before continuing to dashboard' };
  }
  return { ok: true };
}

export function markStepCompleted(
  state: OnboardingState,
  completedStep: OnboardingStep,
  nextStep: OnboardingStep
): OnboardingState {
  const completedSet = new Set<OnboardingStep>(state.completedSteps);
  if (completedStep !== 'COMPLETED') {
    completedSet.add(completedStep);
  }
  return {
    ...state,
    currentStep: nextStep,
    completedSteps: Array.from(completedSet),
    updatedAt: new Date().toISOString(),
  };
}

export function getPreviousOnboardingStep(
  currentStep: OnboardingStep,
  state: OnboardingState
): OnboardingStep {
  const idx = getOnboardingStepIndex(currentStep);
  if (idx <= 0) return 'WELCOME';
  const candidate = ONBOARDING_STEP_ORDER[idx - 1];
  // Once phone is verified cleanly, stepping back from Business Profile goes back to Welcome/profile instead of re-entering OTP unnecessarily
  if (
    currentStep === 'BUSINESS_PROFILE' &&
    state.phoneVerified &&
    candidate === 'OTP_VERIFICATION'
  ) {
    return 'WELCOME';
  }
  return candidate;
}

export function resolveResumedOnboardingStep(params: {
  localState: OnboardingState;
  merchant: Partial<MerchantProfile>;
  hasAuthToken: boolean;
  deviceRole: 'owner' | 'cashier';
  localCompletedFlag: boolean;
}): OnboardingStep {
  const { localState, merchant, hasAuthToken, deviceRole, localCompletedFlag } = params;

  if (localCompletedFlag || merchant.onboardingCompleted) {
    return 'COMPLETED';
  }

  if (deviceRole === 'cashier' && merchant.merchantId && hasAuthToken) {
    return 'COMPLETED';
  }

  // User already authenticated via OTP or QR token before closing the app
  if (hasAuthToken && merchant.merchantId) {
    const localStep = normalizeOnboardingStepValue(localState.currentStep);
    const localIdx = getOnboardingStepIndex(localStep);
    const serverStep = normalizeOnboardingStepValue(merchant.onboardingStep);
    const serverIdx = getOnboardingStepIndex(serverStep);

    const highest = localIdx >= serverIdx ? localStep : serverStep;
    const minAuthedIdx = getOnboardingStepIndex('BUSINESS_PROFILE');
    if (getOnboardingStepIndex(highest) < minAuthedIdx) {
      return merchant.businessName?.trim() ? 'LANGUAGE_SELECTION' : 'BUSINESS_PROFILE';
    }
    if (highest === 'COMPLETED') {
      return 'COMPLETED';
    }
    return highest;
  }

  // Pre-auth interrupted flow (keep MOBILE_REGISTRATION / OTP_VERIFICATION / WELCOME)
  const localStep = normalizeOnboardingStepValue(localState.currentStep);
  if (localStep === 'OTP_VERIFICATION' && localState.phone) {
    return 'OTP_VERIFICATION';
  }
  if (localStep === 'MOBILE_REGISTRATION') {
    return 'MOBILE_REGISTRATION';
  }
  return 'WELCOME';
}
