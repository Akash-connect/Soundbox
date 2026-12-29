export type ThemePreference = 'light' | 'dark' | 'system';

export type SubscriptionPlanId = 'trial' | 'monthly' | 'quarterly' | 'annual';

export type SubscriptionStatus = 'trial' | 'active' | 'cancelled' | 'expired';

export type SubscriptionBillingMode = 'autopay' | 'manual';

export type PaymentMethodPreference =
  | 'any'
  | 'upi'
  | 'card'
  | 'netbanking'
  | 'wallet';

export type MandateStatus =
  | 'pending'
  | 'authenticated'
  | 'active'
  | 'paused'
  | 'cancelled'
  | 'halted'
  | 'manual';

export type UpiAutopayAppId = 'paytm' | 'phonepe' | 'gpay' | 'upi';

export interface SubscriptionInvoice {
  id: string;
  date: string;
  title: string;
  planId: SubscriptionPlanId;
  amount: number;
  creditApplied?: number;
  status: 'TRIAL' | 'PAID' | 'REFUNDED';
  paymentMethod: string;
  externalPaymentId?: string;
}

export interface SubscriptionState {
  merchantId?: string;
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  billingMode?: SubscriptionBillingMode;
  preferredMethod?: PaymentMethodPreference;
  autopayAppId: UpiAutopayAppId;
  gateway?: 'razorpay';
  gatewaySubscriptionId?: string | null;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  mandateStatus?: MandateStatus;
  maxAmount?: number;
  trialStartedAt: string;
  trialEndsAt: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  autoRenew: boolean;
  reminderEnabled: boolean;
  cancelledAt?: string | null;
  invoices: SubscriptionInvoice[];
}

export type VoiceLanguageCode =
  | 'en-IN'
  | 'hi-IN'
  | 'mr-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'bn-IN'
  | 'gu-IN'
  | 'ml-IN'
  | 'pa-IN'
  | 'or-IN';

export type PaymentAppName =
  | 'PhonePe'
  | 'Google Pay'
  | 'Paytm'
  | 'BHIM'
  | 'Amazon Pay'
  | 'CRED'
  | 'WhatsApp Pay'
  | 'Navi'
  | 'super.money'
  | 'Bank SMS'
  | 'UPI'
  | string;

export type TransactionSource =
  | 'simulator'
  | 'razorpay-webhook'
  | 'phonepe-webhook'
  | 'generic-webhook'
  | 'android-listener'
  | 'fcm-push'
  | string;

export interface PaymentTransaction {
  id: string;
  merchantId: string;
  amount: number;
  currency: string;
  payerName: string;
  payerVpa?: string;
  appName: PaymentAppName;
  source: TransactionSource;
  utr: string;
  externalId?: string | null;
  status: 'SUCCESS';
  rawText?: string;
  branchNote?: string;
  createdAt: string;
}

export interface MerchantProfile {
  merchantId: string;
  businessName: string;
  vpa: string;
  merchantCode: string;
  language: VoiceLanguageCode;
  pairingCode: string;
  pairingCodeExpiresAt?: string | null;
  ownerPhone?: string | null;
  hasOwnerPin?: boolean;
  rawQrUri?: string;
  linkedAccountLast4?: string;
  qrAllowedPackages?: string[];
  branchNote?: string;
}

export interface NotificationDiagnosticEntry {
  ts: number;
  pkg: string;
  preview: string;
  outcome: string;
}

export interface ConnectedDevice {
  id: string;
  deviceId?: string | null;
  deviceName: string;
  role: string;
  cashierPhone?: string | null;
  connectedAt: string;
}

export interface RegisteredDevice {
  deviceId: string;
  merchantId: string;
  deviceName: string;
  role: string;
  cashierPhone?: string | null;
  hideTotals?: boolean;
  revoked: boolean;
  lastSeenAt: string;
}

export interface DailySummary {
  todayTotal: number;
  todayCount: number;
  allTimeTotal: number;
  allTimeCount: number;
  byApp: Record<string, number>;
  latestTransaction: PaymentTransaction | null;
  totalsHidden?: boolean;
}

export interface SoundboxSettings {
  isSoundboxActive: boolean;
  playChime: boolean;
  announcePayerName: boolean;
  announceAppName: boolean;
  language: VoiceLanguageCode;
  voiceProfileId?: string;
  voiceIdentifier?: string;
  speechRate: number;
  speechPitch: number;
  autoMaxVolume: boolean;
  keepScreenAwake: boolean;
  backendUrl: string;
  deviceName: string;
  deviceRole: 'owner' | 'cashier';
  cashierHideTotals?: boolean;
  androidListenerEnabled: boolean;
  universalListenAllApps: boolean;
  foregroundServiceEnabled: boolean;
  hasSeenPreOnboarding?: boolean;
  hasCompletedOnboarding: boolean;
  themePreference: ThemePreference;
  watchedPackages: string[];
  subscription?: SubscriptionState;
}

export type SocketConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export type AndroidListenerPermissionStatus =
  | 'authorized'
  | 'denied'
  | 'unsupported_expo_go'
  | 'unsupported_ios';

export interface SavedShopQr {
  id: string;
  merchantId?: string;
  vpa: string;
  businessName: string;
  merchantCode?: string;
  rawQrUri?: string;
  linkedAccountLast4?: string;
  qrAllowedPackages?: string[];
  branchNote?: string;
  createdAt: string;
}
