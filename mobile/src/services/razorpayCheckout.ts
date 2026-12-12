import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import {
  PaymentMethodPreference,
  SubscriptionBillingMode,
  UpiAutopayAppId,
} from '@/src/types/soundbox';

export interface RazorpayCheckoutSuccess {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_subscription_id?: string;
  razorpay_signature: string;
}

export interface RazorpayServerCheckoutPayload {
  mode: SubscriptionBillingMode;
  keyId: string;
  planKey: 'monthly' | 'quarterly' | 'annual';
  subscriptionId?: string;
  orderId?: string;
  amountPaise: number;
  amountRupees: number;
  currency?: string;
  merchantName?: string;
  ownerPhone?: string | null;
}

export class RazorpayUnavailableError extends Error {
  code = 'RAZORPAY_NATIVE_UNAVAILABLE';
  constructor(
    message = 'Razorpay Checkout requires a native Android/iOS dev or APK build (not available in Expo Go or Web).'
  ) {
    super(message);
    this.name = 'RazorpayUnavailableError';
  }
}

export class RazorpayCancelledError extends Error {
  code = 'RAZORPAY_CANCELLED';
  constructor(message = 'Payment authorization was cancelled') {
    super(message);
    this.name = 'RazorpayCancelledError';
  }
}

const UPI_APP_PACKAGE_MAP: Record<Exclude<UpiAutopayAppId, 'upi'>, string> = {
  phonepe: 'com.phonepe.app',
  gpay: 'com.google.android.apps.nbu.paisa.user',
  paytm: 'net.one97.paytm',
};

export function isRazorpaySdkAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  const hasCheckout = Boolean(
    NativeModules?.RNRazorpayCheckout ||
    TurboModuleRegistry.get('RNRazorpayCheckout')
  );
  const hasEmitter = Boolean(
    NativeModules?.RazorpayEventEmitter ||
    TurboModuleRegistry.get('RazorpayEventEmitter')
  );
  return hasCheckout && hasEmitter;
}

function normalizeTenDigitPhone(phone?: string | null): string | undefined {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return undefined;
}

export function buildRazorpayCheckoutOptions(input: {
  serverPayload: RazorpayServerCheckoutPayload;
  preferredMethod: PaymentMethodPreference;
  autopayAppId: UpiAutopayAppId;
  description: string;
  businessName?: string;
  ownerPhone?: string | null;
}): Record<string, unknown> {
  const { serverPayload, preferredMethod, autopayAppId, description } = input;
  const contact = normalizeTenDigitPhone(
    input.ownerPhone || serverPayload.ownerPhone
  );
  const name = input.businessName || serverPayload.merchantName || 'BOL PAISA';

  const prefill: Record<string, string> = {
    name,
    ...(contact ? { contact } : {}),
  };

  if (preferredMethod !== 'any') {
    prefill.method = preferredMethod;
  }

  const options: Record<string, unknown> = {
    key: serverPayload.keyId,
    name: 'BOL PAISA',
    description,
    currency: serverPayload.currency || 'INR',
    prefill,
    theme: { color: '#5F259F' },
    notes: {
      billingMode: serverPayload.mode,
      preferredMethod,
      autopayAppId,
    },
  };

  if (serverPayload.mode === 'autopay' && serverPayload.subscriptionId) {
    options.subscription_id = serverPayload.subscriptionId;
    options.recurring = '1';
  } else if (serverPayload.orderId) {
    options.order_id = serverPayload.orderId;
    options.amount = String(serverPayload.amountPaise);
  }

  // Provide targeted UPI app package hint when user picked a specific UPI app
  if (
    (preferredMethod === 'upi' || preferredMethod === 'any') &&
    autopayAppId !== 'upi'
  ) {
    const pkg = UPI_APP_PACKAGE_MAP[autopayAppId];
    if (pkg && preferredMethod === 'upi') {
      options.upi_app_package = pkg;
    }
  }

  return options;
}

export async function openRazorpayCheckout(
  options: Record<string, unknown>
): Promise<RazorpayCheckoutSuccess> {
  if (!isRazorpaySdkAvailable()) {
    throw new RazorpayUnavailableError();
  }

  // Lazy require so Expo Go / Web never executes `new NativeEventEmitter(undefined)`
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native-razorpay');
  const RazorpayCheckout = mod?.default || mod;
  if (!RazorpayCheckout?.open) {
    throw new RazorpayUnavailableError();
  }

  try {
    const result = (await RazorpayCheckout.open(options)) as RazorpayCheckoutSuccess;
    if (!result?.razorpay_payment_id || !result?.razorpay_signature) {
      throw new Error('Incomplete Razorpay payment response');
    }
    return result;
  } catch (err: any) {
    const code = Number(err?.code);
    const desc = String(err?.description || err?.message || '');
    if (code === 0 || code === 2 || /cancel/i.test(desc)) {
      throw new RazorpayCancelledError(desc || 'Payment cancelled');
    }
    throw new Error(desc || 'Razorpay payment failed');
  }
}
