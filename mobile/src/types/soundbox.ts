export type ThemePreference = 'light' | 'dark' | 'system';

export type VoiceLanguageCode =
  | 'en-IN'
  | 'hi-IN'
  | 'mr-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'bn-IN'
  | 'gu-IN';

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
  createdAt: string;
}

export type OnboardingStep =
  | 'WELCOME'
  | 'MOBILE_REGISTRATION'
  | 'OTP_VERIFICATION'
  | 'BUSINESS_PROFILE'
  | 'LANGUAGE_SELECTION'
  | 'NOTIFICATION_PERMISSION'
  | 'PAYMENT_APP_CONFIGURATION'
  | 'AUDIO_CONFIGURATION'
  | 'SOUND_TEST'
  | 'COMPLETED';

export type OnboardingAuthMode = 'register' | 'login' | 'cashier';

export interface OnboardingState {
  currentStep: OnboardingStep;
  completedSteps: OnboardingStep[];
  authMode: OnboardingAuthMode;
  countryCode: string;
  phone: string;
  phoneVerified: boolean;
  isExistingUser: boolean;
  notificationPermissionChecked: boolean;
  audioTested: boolean;
  soundTestPassed: boolean;
  updatedAt: string;
}

export interface AudioPrefsConfig {
  speechRate?: number;
  speechPitch?: number;
  announcementVolume?: number;
  playChime?: boolean;
  repeatAnnouncement?: boolean;
  announceAppName?: boolean;
  announcePayerName?: boolean;
  announceThankYou?: boolean;
  thankYouMessage?: string;
  voiceName?: string;
}

export interface MerchantProfile {
  merchantId: string;
  businessName: string;
  businessCategory?: string;
  ownerName?: string;
  businessAddress?: string;
  vpa: string;
  merchantCode: string;
  language: VoiceLanguageCode;
  onboardingStep?: OnboardingStep;
  onboardingCompleted?: boolean;
  audioPrefs?: AudioPrefsConfig;
  selectedApps?: string[];
  pairingCode: string;
  pairingCodeExpiresAt?: string | null;
  ownerPhone?: string | null;
  hasOwnerPin?: boolean;
  rawQrUri?: string;
  linkedAccountLast4?: string;
  qrAllowedPackages?: string[];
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
  connectedAt: string;
}

export interface BackgroundCapabilities {
  batteryUnrestricted?: boolean;
  appNotificationsGranted?: boolean;
  overlayGranted?: boolean;
  listenerBound?: boolean;
  foregroundServiceRunning?: boolean;
  smsBackupGranted?: boolean;
}

export interface RegisteredDevice {
  deviceId: string;
  merchantId: string;
  deviceName: string;
  role: string;
  platform?: string;
  lastPermissionStatus?: string | null;
  lastPermissionCheckedAt?: string | null;
  backgroundStatus?: string | null;
  backgroundCapabilities?: BackgroundCapabilities | null;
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
}

export interface SoundboxSettings {
  isSoundboxActive: boolean;
  playChime: boolean;
  announcePayerName: boolean;
  announceAppName: boolean;
  language: VoiceLanguageCode;
  speechRate: number;
  speechPitch: number;
  announcementVolume: number;
  repeatAnnouncement: boolean;
  useSystemTts: boolean;
  announceThankYou: boolean;
  thankYouMessage: string;
  voiceName: string;
  autoMaxVolume: boolean;
  keepScreenAwake: boolean;
  backendUrl: string;
  deviceName: string;
  deviceRole: 'owner' | 'cashier';
  androidListenerEnabled: boolean;
  universalListenAllApps: boolean;
  onlyAddedQrAlerts: boolean;
  foregroundServiceEnabled: boolean;
  hasCompletedOnboarding: boolean;
  themePreference: ThemePreference;
  watchedPackages: string[];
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
