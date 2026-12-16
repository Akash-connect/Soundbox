import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppState, Platform, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  AndroidListenerPermissionStatus,
  ConnectedDevice,
  DailySummary,
  MerchantProfile,
  NotificationDiagnosticEntry,
  PaymentMethodPreference,
  PaymentTransaction,
  RegisteredDevice,
  SavedShopQr,
  SocketConnectionState,
  SoundboxSettings,
  SubscriptionBillingMode,
  SubscriptionState,
  UpiAutopayAppId,
  VoiceLanguageCode,
} from '../types/soundbox';
import {
  SUBSCRIPTION_PLANS,
  SubscriptionTimelineSnapshot,
  UpgradePreview,
  buildDefaultSubscription,
  calculateUpgradePreview,
  cancelSubscriptionAutopayState,
  changeSubscriptionAutopayAppState,
  getSubscriptionTimelineSnapshot,
  normalizeAutopayAppId,
  reconcileSubscriptionState,
  resumeSubscriptionAutopayState,
  setSubscriptionPreferencesState,
  toggleSubscriptionReminderState,
  upgradeSubscriptionPlanState,
} from '../utils/subscription';
import {
  RazorpayUnavailableError,
  buildRazorpayCheckoutOptions,
  isRazorpaySdkAvailable,
  openRazorpayCheckout,
} from '../services/razorpayCheckout';
import { ThemePalette, getThemePalette } from '../constants/theme';
import {
  WATCHED_UPI_APPS,
  dedupeTransactionsList,
  inferQrProviderFromVpa,
  isNearDuplicatePayment,
  matchesAddedQrFilter,
  parseUpiNotification,
  resolveSenderDisplayName,
} from '../utils/upiParser';
import { buildAnnouncementText } from '../utils/voiceTemplates';
import { soundboxAudio } from '../services/soundboxAudio';
import {
  extractPaymentFromRemoteData,
  registerFcmBackgroundTask,
} from '../services/fcmBackgroundTask';
import {
  checkTtsLanguageAvailable,
  drainPendingNativeTransactions,
  ensureMaxMediaVolume,
  getAndroidListenerStatus,
  getAndroidSmsPermissionGranted,
  getHasSeenSensitiveRedaction,
  getMediaVolumePercent,
  getNativeWsState,
  getRecentNotificationsDiagnostic,
  isAndroidListenerBound,
  isBatteryOptimizationIgnored,
  isNativeAndroidListenerAvailable,
  openAndroidAppInfoSettings,
  openDndPolicySettings,
  openTtsVoiceInstallSettings,
  requestAndroidListenerRebind,
  requestAndroidNotificationAccess,
  requestAndroidSmsPermission,
  requestIgnoreBatteryOptimization,
  startAndroidForegroundService,
  stopAndroidForegroundService,
  subscribeToAndroidUpiNotifications,
  subscribeToForegroundStopped,
  subscribeToNativeRemoteEvents,
  subscribeToVolumeChanged,
  syncAudioPrefsToNative,
  syncAddedQrConfigToNative,
  syncAutoMaxVolumeToNative,
  syncBackendConfigToNative,
  syncSoundboxActiveToNative,
  syncUniversalListenToNative,
  syncVoiceLanguageToNative,
  syncVoiceNameToNative,
  syncWatchedPackagesToNative,
  tryClaimRemotePayment,
} from '../services/androidNotificationListener';
import {
  QrPinRequiredError,
  checkAdminMobileOnServer,
  createOwnerSession,
  createRazorpayCheckoutOnServer,
  exportTransactionsCsvFromServer,
  fetchCurrentSubscriptionFromServer,
  fetchMerchantAndTransactions,
  fetchTransactionsPage,
  getDefaultBackendUrl,
  ingestAndroidTransaction,
  isStaleLocalBackendUrl,
  loginAdminOnServer,
  normalizeBaseUrl,
  pairByCodeOnServer,
  pairByMobileOnServer,
  pairCashierOnServer,
  registerAdminOnServer,
  registerExpoPushToken,
  requestAdminPasswordResetOnServer,
  requestOtpOnServer,
  resetAdminPasswordOnServer,
  resolveQrChannelOnServer,
  revokeDeviceOnServer,
  toWsUrl,
  triggerSimulatedPayment,
  updateMerchantOnServer,
  updateSubscriptionPreferencesOnServer,
  verifyOtpOnServer,
  verifyRazorpayPaymentOnServer,
  sendTestCashierRingOnServer,
} from '../services/soundboxApi';

const STORAGE_MERCHANT_KEY = 'soundbox.merchant.v1';
const STORAGE_SETTINGS_KEY = 'soundbox.settings.v1';
const STORAGE_TRANSACTIONS_KEY = 'soundbox.transactions.v1';
const STORAGE_AUTH_KEY = 'soundbox.auth.v1';
const STORAGE_PENDING_INGEST_KEY = 'soundbox.pendingIngest.v1';
const STORAGE_INSTALLATION_ID_KEY = 'soundbox.installation_id.v1';

function generateInstallationId(): string {
  const randomUuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
  return `inst_${randomUuid}`;
}

function detectDefaultDeviceName(): string {
  if (Platform.OS === 'web') return 'Web Console';
  const constants = (Platform.constants || {}) as {
    Brand?: string;
    Manufacturer?: string;
    Model?: string;
  };
  const brand = String(constants.Brand || constants.Manufacturer || '').trim();
  const model = String(constants.Model || '').trim();
  if (model) {
    if (brand && !model.toLowerCase().startsWith(brand.toLowerCase())) {
      const prettyBrand = brand.charAt(0).toUpperCase() + brand.slice(1);
      return `${prettyBrand} ${model}`;
    }
    return model;
  }
  const expoDeviceName =
    typeof Constants.deviceName === 'string' ? Constants.deviceName.trim() : '';
  if (
    expoDeviceName &&
    !['generic', 'unknown', 'counter android', 'counter iphone'].includes(
      expoDeviceName.toLowerCase()
    )
  ) {
    return expoDeviceName;
  }
  return Platform.OS === 'ios' ? 'iPhone' : 'Android Device';
}

function isLegacyGenericDeviceName(name?: string | null): boolean {
  const normalized = String(name || '').trim().toLowerCase();
  return !normalized || normalized === 'counter android' || normalized === 'counter iphone';
}

let cachedNotifications: typeof import('expo-notifications') | null | undefined;
function getNotificationsModule(): typeof import('expo-notifications') | null {
  if (cachedNotifications !== undefined) return cachedNotifications;
  try {
    cachedNotifications = require('expo-notifications') as typeof import('expo-notifications');
  } catch {
    cachedNotifications = null;
  }
  return cachedNotifications;
}

getNotificationsModule()?.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

function detectDefaultVoiceLanguage(): VoiceLanguageCode {
  try {
    const loc = (Intl.DateTimeFormat().resolvedOptions().locale || '').toLowerCase();
    const map: Record<string, VoiceLanguageCode> = {
      hi: 'hi-IN',
      mr: 'mr-IN',
      ta: 'ta-IN',
      te: 'te-IN',
      kn: 'kn-IN',
      bn: 'bn-IN',
      gu: 'gu-IN',
      en: 'en-IN',
    };
    const prefix = loc.split(/[-_]/)[0];
    if (prefix && map[prefix]) return map[prefix];
  } catch {
    // Fallback below
  }
  return 'en-IN';
}

const EMPTY_MERCHANT: MerchantProfile = {
  merchantId: '',
  businessName: '',
  vpa: '',
  merchantCode: '',
  language: detectDefaultVoiceLanguage(),
  pairingCode: '',
};

const DEFAULT_SETTINGS: SoundboxSettings = {
  isSoundboxActive: false,
  playChime: true,
  announcePayerName: false,
  announceAppName: true,
  language: detectDefaultVoiceLanguage(),
  voiceProfileId: 'classic',
  voiceIdentifier: '',
  speechRate: 0.96,
  speechPitch: 1.0,
  autoMaxVolume: true,
  keepScreenAwake: true,
  backendUrl: getDefaultBackendUrl(),
  deviceName: detectDefaultDeviceName(),
  deviceRole: 'owner',
  androidListenerEnabled: true,
  universalListenAllApps: true,
  onlyAddedQrAlerts: true,
  foregroundServiceEnabled: true,
  hasSeenPreOnboarding: false,
  hasCompletedOnboarding: false,
  themePreference: 'light',
  watchedPackages: WATCHED_UPI_APPS.filter((a) => a.defaultEnabled).map(
    (a) => a.packageName
  ),
};

interface AuthSessionState {
  token: string | null;
  deviceId: string | null;
}

export interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
}

function computeSummary(transactions: PaymentTransaction[]): DailySummary {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const startIso = start.toISOString();

  const todayTx = transactions.filter((t) => t.createdAt >= startIso);
  const byApp: Record<string, number> = {};
  let todayTotal = 0;

  for (const tx of todayTx) {
    todayTotal += tx.amount;
    const key = tx.appName || 'UPI';
    byApp[key] = Math.round(((byApp[key] || 0) + tx.amount) * 100) / 100;
  }

  const allTimeTotal = transactions.reduce((sum, t) => sum + t.amount, 0);

  return {
    todayTotal: Math.round(todayTotal * 100) / 100,
    todayCount: todayTx.length,
    allTimeTotal: Math.round(allTimeTotal * 100) / 100,
    allTimeCount: transactions.length,
    byApp,
    latestTransaction: transactions[0] || null,
  };
}

function buildLocalCsv(list: PaymentTransaction[]): string {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const header = 'id,created_at,amount,currency,app_name,payer_name,payer_vpa,utr,source,status';
  const rows = list.map((t) =>
    [
      t.id,
      t.createdAt,
      t.amount,
      t.currency,
      t.appName,
      t.payerName,
      t.payerVpa || '',
      t.utr,
      t.source,
      t.status,
    ]
      .map(esc)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

interface SoundboxContextValue {
  hydrated: boolean;
  isSignedIn: boolean;
  isSyncingInitial: boolean;
  theme: ThemePalette;
  isDark: boolean;
  merchant: MerchantProfile;
  settings: SoundboxSettings;
  authSession: AuthSessionState;
  transactions: PaymentTransaction[];
  nextCursor: string | null;
  summary: DailySummary;
  connectedDevices: ConnectedDevice[];
  registeredDevices: RegisteredDevice[];
  socketState: SocketConnectionState;
  androidListenerStatus: AndroidListenerPermissionStatus;
  isListenerBound: boolean;
  smsPermissionGranted: boolean;
  sensitiveRedactedSeen: boolean;
  recentNotificationsLog: NotificationDiagnosticEntry[];
  ttsLanguageAvailable: boolean;
  batteryOptimizedOff: boolean;
  mediaVolumePercent: number;
  volumeDndBlocked: boolean;
  pendingSyncCount: number;
  isSpeaking: boolean;
  speakingQueueCount: number;
  latestArrival: PaymentTransaction | null;
  dismissLatestArrival: () => void;
  toast: ToastState | null;
  showToast: (message: string, tone?: 'success' | 'info' | 'error') => void;
  lastSpokenText: string;
  syncError: string | null;
  subscriptionSnapshot: SubscriptionTimelineSnapshot;
  razorpayNativeAvailable: boolean;
  razorpayConfiguredOnServer: boolean;
  startTrialSubscription: (
    autopayAppId?: UpiAutopayAppId,
    billingMode?: SubscriptionBillingMode,
    preferredMethod?: PaymentMethodPreference
  ) => Promise<void>;
  updateSubscriptionPreferences: (prefs: {
    billingMode?: SubscriptionBillingMode;
    preferredMethod?: PaymentMethodPreference;
    autopayAppId?: UpiAutopayAppId;
    reminderEnabled?: boolean;
  }) => Promise<void>;
  checkoutWithRazorpay: (input: {
    planId: 'monthly' | 'quarterly' | 'annual';
    billingMode: SubscriptionBillingMode;
    preferredMethod: PaymentMethodPreference;
    autopayAppId: UpiAutopayAppId;
    startWithTrial?: boolean;
    applyProration?: boolean;
  }) => Promise<{ subscription: SubscriptionState; amountPaid: number }>;
  upgradeSubscriptionPlan: (
    targetPlanId: 'monthly' | 'quarterly' | 'annual'
  ) => Promise<UpgradePreview>;
  changeSubscriptionAutopayApp: (autopayAppId: UpiAutopayAppId) => Promise<void>;
  toggleSubscriptionReminder: (enabled: boolean) => Promise<void>;
  cancelSubscriptionAutopay: () => Promise<void>;
  resumeSubscriptionAutopay: () => Promise<void>;
  updateSettings: (partial: Partial<SoundboxSettings>) => Promise<void>;
  saveMerchantProfile: (
    updates: Partial<MerchantProfile> & { regeneratePairingCode?: boolean; ownerPin?: string }
  ) => Promise<void>;
  savedQrs: SavedShopQr[];
  addSavedQr: (input: {
    vpa: string;
    businessName: string;
    merchantCode?: string;
    rawQrUri?: string;
    ownerPin?: string;
  }) => Promise<void>;
  switchActiveQr: (qrId: string) => Promise<void>;
  removeSavedQr: (qrId: string) => Promise<void>;
  signInWithQr: (input: {
    businessName: string;
    vpa: string;
    merchantCode?: string;
    rawQrUri?: string;
    linkedAccountLast4?: string;
    qrAllowedPackages?: string[];
    ownerPin?: string;
    language?: VoiceLanguageCode;
  }) => Promise<void>;
  checkMobileAvailable: (phone: string) => Promise<void>;
  registerAdminAccount: (input: {
    name: string;
    phone: string;
    password: string;
    language: VoiceLanguageCode;
    vpa: string;
    rawQrUri?: string;
    merchantCode?: string;
  }) => Promise<MerchantProfile>;
  loginAdmin: (phone: string, password: string) => Promise<MerchantProfile>;
  requestAdminPasswordReset: (phone: string) => Promise<{
    mode: 'otp' | 'vpa';
    phone: string;
    expiresInSeconds?: number;
    devOtpPreview?: string;
  }>;
  resetAdminPassword: (input: {
    phone: string;
    newPassword: string;
    otp?: string;
    vpa?: string;
  }) => Promise<MerchantProfile>;
  signOut: () => Promise<void>;
  authenticateOwner: (ownerPin?: string) => Promise<void>;
  requestOwnerOtp: (phone: string) => Promise<{ devOtpPreview?: string }>;
  verifyOwnerOtp: (phone: string, otp: string, newPin?: string) => Promise<void>;
  pairWithMerchantCode: (code: string) => Promise<MerchantProfile>;
  pairWithMerchantMobile: (mobileNumber: string) => Promise<MerchantProfile>;
  pairCashier: (input: {
    mobileNumber: string;
    pairingCode: string;
  }) => Promise<MerchantProfile>;
  revokeRegisteredDevice: (deviceId: string) => Promise<void>;
  refreshFromServer: () => Promise<void>;
  loadMoreTransactions: () => Promise<void>;
  syncReportHistory: () => Promise<void>;
  exportCsvReport: (opts?: { appName?: string; from?: string; to?: string; search?: string }) => Promise<string>;
  simulatePayment: (amount: number, appName?: string, payerName?: string) => Promise<void>;
  replayTransactionVoice: (tx: PaymentTransaction) => void;
  stopVoiceAlerts: () => void;
  playChimeTest: () => Promise<void>;
  testSampleAnnouncement: () => void;
  testCashierRing: () => Promise<{ deliveredDevices: number; pushTokenCount: number }>;
  retryPendingSync: () => Promise<void>;
  ingestLocalNotificationTest: (input: {
    packageName?: string;
    title?: string;
    body?: string;
  }) => { accepted: boolean; reason?: string; transaction?: PaymentTransaction };
  refreshAndroidDiagnostics: () => Promise<void>;
  refreshDiagnosticLog: () => Promise<void>;
  openAndroidNotificationSettings: () => Promise<void>;
  openAppInfoSettings: () => Promise<void>;
  requestSmsBackupAccess: () => Promise<boolean>;
  rebindAndroidListener: () => Promise<void>;
  requestBatteryWhitelist: () => Promise<void>;
  maximizeVolumeNow: () => Promise<void>;
  openDndPolicyAccess: () => Promise<void>;
  openTtsVoiceInstall: () => Promise<void>;
}

const SoundboxContext = createContext<SoundboxContextValue | null>(null);

export function SoundboxProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [hydrated, setHydrated] = useState(false);
  const [isSyncingInitial, setIsSyncingInitial] = useState(true);
  const [merchant, setMerchant] = useState<MerchantProfile>(EMPTY_MERCHANT);
  const [savedQrs, setSavedQrs] = useState<SavedShopQr[]>([]);
  const [settings, setSettings] = useState<SoundboxSettings>(DEFAULT_SETTINGS);
  const [authSession, setAuthSession] = useState<AuthSessionState>({
    token: null,
    deviceId: null,
  });
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [connectedDevices, setConnectedDevices] = useState<ConnectedDevice[]>([]);
  const [registeredDevices, setRegisteredDevices] = useState<RegisteredDevice[]>([]);
  const [socketState, setSocketState] = useState<SocketConnectionState>('disconnected');
  const [androidListenerStatus, setAndroidListenerStatus] =
    useState<AndroidListenerPermissionStatus>('unsupported_expo_go');
  const [isListenerBound, setIsListenerBound] = useState(false);
  const [smsPermissionGranted, setSmsPermissionGranted] = useState(false);
  const [sensitiveRedactedSeen, setSensitiveRedactedSeen] = useState(false);
  const [recentNotificationsLog, setRecentNotificationsLog] = useState<
    NotificationDiagnosticEntry[]
  >([]);
  const [ttsLanguageAvailable, setTtsLanguageAvailable] = useState(true);
  const [batteryOptimizedOff, setBatteryOptimizedOff] = useState(true);
  const [mediaVolumePercent, setMediaVolumePercent] = useState(100);
  const [volumeDndBlocked, setVolumeDndBlocked] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingQueueCount, setSpeakingQueueCount] = useState(0);
  const [latestArrival, setLatestArrival] = useState<PaymentTransaction | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [subscriptionClockMs, setSubscriptionClockMs] = useState<number>(() => Date.now());
  const [razorpayConfiguredOnServer, setRazorpayConfiguredOnServer] = useState(false);
  const razorpayNativeAvailable = useMemo(() => isRazorpaySdkAvailable(), []);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const merchantRef = useRef(merchant);
  merchantRef.current = merchant;
  const authRef = useRef(authSession);
  authRef.current = authSession;
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;

  const seenKeysRef = useRef<Set<string>>(new Set());
  const recentTxSignaturesRef = useRef<PaymentTransaction[]>([]);
  const pendingIngestRef = useRef<PaymentTransaction[]>([]);
  const arrivalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoResolveRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoResolveAttemptRef = useRef(0);
  const pinBlockedVpaRef = useRef('');
  const hasLoadedInitialServerRef = useRef(false);
  const reportSyncPromiseRef = useRef<Promise<void> | null>(null);
  const flushInFlightRef = useRef<Promise<void> | null>(null);
  const lastSyncErrorRef = useRef<string | null>(null);
  const installationIdRef = useRef<string>('');
  const resolveInFlightRef = useRef<
    Map<
      string,
      Promise<{
        merchant: MerchantProfile;
        device: RegisteredDevice;
        token: string;
        created?: boolean;
      }>
    >
  >(new Map());
  const [resolveRetryTick, setResolveRetryTick] = useState(0);
  const [nativeServiceFailed, setNativeServiceFailed] = useState(false);

  const isDark =
    settings.themePreference === 'dark' ||
    (settings.themePreference === 'system' && systemScheme === 'dark');
  const theme = useMemo(() => getThemePalette(isDark), [isDark]);

  const showToast = useCallback(
    (message: string, tone: 'success' | 'info' | 'error' = 'info') => {
      const id = Date.now();
      setToast({ id, message, tone });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 2600);
    },
    []
  );

  // Subscribe to audio speaking state
  useEffect(() => {
    return soundboxAudio.subscribe((state) => {
      setIsSpeaking(state.isSpeaking);
      setSpeakingQueueCount(state.queuedCount);
    });
  }, []);

  // Hydrate persisted state on launch
  useEffect(() => {
    (async () => {
      try {
        const [mRaw, sRaw, tRaw, aRaw, pRaw, savedInstallId] = await Promise.all([
          AsyncStorage.getItem(STORAGE_MERCHANT_KEY),
          AsyncStorage.getItem(STORAGE_SETTINGS_KEY),
          AsyncStorage.getItem(STORAGE_TRANSACTIONS_KEY),
          AsyncStorage.getItem(STORAGE_AUTH_KEY),
          AsyncStorage.getItem(STORAGE_PENDING_INGEST_KEY),
          AsyncStorage.getItem(STORAGE_INSTALLATION_ID_KEY),
        ]);
        const resolvedInstallId = savedInstallId?.trim() || generateInstallationId();
        installationIdRef.current = resolvedInstallId;
        if (!savedInstallId) {
          AsyncStorage.setItem(STORAGE_INSTALLATION_ID_KEY, resolvedInstallId).catch(() => { });
        }
        let migratedFromLegacyDemo = false;
        if (mRaw) {
          const parsedMerchant = JSON.parse(mRaw) as MerchantProfile;
          const cleanVpa = (parsedMerchant.vpa || '').trim().toLowerCase();
          const isLegacyDemoAccount =
            parsedMerchant.merchantId === 'demo-merchant' ||
            cleanVpa === 'lakshmistore@ybl';

          if (isLegacyDemoAccount || !cleanVpa.includes('@')) {
            migratedFromLegacyDemo = true;
            setMerchant(EMPTY_MERCHANT);
            await Promise.all([
              AsyncStorage.removeItem(STORAGE_MERCHANT_KEY),
              AsyncStorage.removeItem(STORAGE_AUTH_KEY),
              AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY),
              AsyncStorage.removeItem(STORAGE_PENDING_INGEST_KEY),
            ]).catch(() => { });
          } else {
            const safeMerchantId = !parsedMerchant.merchantId
              ? `local_${cleanVpa}`
              : parsedMerchant.merchantId;
            setMerchant({ ...EMPTY_MERCHANT, ...parsedMerchant, merchantId: safeMerchantId });
          }
        }
        if (sRaw) {
          const parsedSettings = JSON.parse(sRaw);
          const migratedBackendUrl = isStaleLocalBackendUrl(parsedSettings.backendUrl)
            ? getDefaultBackendUrl()
            : parsedSettings.backendUrl;
          const hadOnboarding = migratedFromLegacyDemo
            ? false
            : typeof parsedSettings.hasSeenPreOnboarding === 'boolean'
              ? parsedSettings.hasSeenPreOnboarding
              : Boolean(parsedSettings.hasCompletedOnboarding);
          const hydratedSub: SubscriptionState | undefined = parsedSettings.subscription
            ? reconcileSubscriptionState(parsedSettings.subscription, new Date())
            : hadOnboarding
              ? buildDefaultSubscription(new Date())
              : undefined;
          const mergedHydratedSettings: SoundboxSettings = {
            ...DEFAULT_SETTINGS,
            ...parsedSettings,
            deviceName: isLegacyGenericDeviceName(parsedSettings.deviceName)
              ? detectDefaultDeviceName()
              : parsedSettings.deviceName,
            backendUrl: migratedBackendUrl,
            hasSeenPreOnboarding: hadOnboarding,
            ...(hydratedSub ? { subscription: hydratedSub } : {}),
            ...(migratedFromLegacyDemo
              ? { hasCompletedOnboarding: false, isSoundboxActive: false }
              : {}),
            onlyAddedQrAlerts:
              typeof parsedSettings.onlyAddedQrAlerts === 'boolean'
                ? parsedSettings.onlyAddedQrAlerts
                : true,
          };
          setSettings(mergedHydratedSettings);
          if (!parsedSettings.subscription && hydratedSub) {
            AsyncStorage.setItem(
              STORAGE_SETTINGS_KEY,
              JSON.stringify(mergedHydratedSettings)
            ).catch(() => { });
          }
        }
        if (aRaw && !migratedFromLegacyDemo) {
          const parsedAuth = JSON.parse(aRaw) as AuthSessionState;
          authRef.current = parsedAuth;
          setAuthSession(parsedAuth);
        }
        if (pRaw && !migratedFromLegacyDemo) {
          const rawQueued = JSON.parse(pRaw) as PaymentTransaction[];
          const dedupedQueued: PaymentTransaction[] = [];
          for (const q of rawQueued) {
            if (!q || !Number.isFinite(Number(q.amount)) || Number(q.amount) <= 0) continue;
            const dup = dedupedQueued.some(
              (p) =>
                p.id === q.id ||
                (q.utr && p.utr === q.utr) ||
                isNearDuplicatePayment(p, q)
            );
            if (!dup) dedupedQueued.push(q);
          }
          pendingIngestRef.current = dedupedQueued;
          setPendingSyncCount(dedupedQueued.length);
        }
        if (tRaw && !migratedFromLegacyDemo) {
          const parsedTx = (JSON.parse(tRaw) as PaymentTransaction[]).map((item) => ({
            ...item,
            payerName: resolveSenderDisplayName(item),
          }));
          setTransactions(parsedTx);
          for (const tx of parsedTx) {
            seenKeysRef.current.add(tx.id);
            if (tx.utr) seenKeysRef.current.add(tx.utr);
          }
        }
      } catch {
        // Use defaults
      } finally {
        setHydrated(true);
        setTimeout(() => setIsSyncingInitial(false), 1200);
      }
    })();
  }, []);

  // Keep Screen Awake toggle
  useEffect(() => {
    if (!hydrated) return;
    if (settings.keepScreenAwake && settings.isSoundboxActive) {
      activateKeepAwakeAsync('soundbox-counter').catch(() => { });
    } else {
      deactivateKeepAwake('soundbox-counter').catch(() => { });
    }
  }, [hydrated, settings.keepScreenAwake, settings.isSoundboxActive]);

  const ensureInstallationId = useCallback(async (): Promise<string> => {
    if (installationIdRef.current) return installationIdRef.current;
    try {
      const existing = (await AsyncStorage.getItem(STORAGE_INSTALLATION_ID_KEY))?.trim();
      if (existing) {
        installationIdRef.current = existing;
        return existing;
      }
    } catch {
      // Ignore storage error
    }
    const created = generateInstallationId();
    installationIdRef.current = created;
    AsyncStorage.setItem(STORAGE_INSTALLATION_ID_KEY, created).catch(() => { });
    return created;
  }, []);

  const resolveQrChannelSerialized = useCallback(
    async (
      baseUrl: string,
      payload: Parameters<typeof resolveQrChannelOnServer>[1],
      token?: string | null
    ) => {
      const cleanVpaKey = String(payload.vpa || '').trim().toLowerCase();
      const existing = resolveInFlightRef.current.get(cleanVpaKey);
      if (existing) return existing;

      const installId = payload.installationId || (await ensureInstallationId());
      const promise = resolveQrChannelOnServer(
        baseUrl,
        {
          ...payload,
          deviceId: payload.deviceId || authRef.current.deviceId || undefined,
          installationId: installId,
        },
        token
      ).finally(() => {
        if (resolveInFlightRef.current.get(cleanVpaKey) === promise) {
          resolveInFlightRef.current.delete(cleanVpaKey);
        }
      });

      resolveInFlightRef.current.set(cleanVpaKey, promise);
      return promise;
    },
    [ensureInstallationId]
  );

  const persistAuth = useCallback(async (next: AuthSessionState) => {
    setAuthSession(next);
    authRef.current = next;
    await AsyncStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(next));
  }, []);

  const flushPendingIngest = useCallback(async () => {
    if (flushInFlightRef.current) {
      return flushInFlightRef.current;
    }

    const run = (async () => {
      if (settingsRef.current.deviceRole !== 'owner') return;
      lastSyncErrorRef.current = null;

      if (isNativeAndroidListenerAvailable()) {
        const pendingNative = await drainPendingNativeTransactions();
        for (const item of pendingNative) {
          if (item.source === 'cloud-sync') continue;
          if (!Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0) continue;
          const alreadyQueued = pendingIngestRef.current.some(
            (p) => (item.utr && p.utr === item.utr) || isNearDuplicatePayment(p, item)
          );
          if (!alreadyQueued) {
            const nativeTx: PaymentTransaction = {
              id: `native_${item.utr}_${item.createdAt}`,
              merchantId: merchantRef.current.merchantId,
              amount: item.amount,
              currency: 'INR',
              payerName: item.payerName || 'Customer',
              payerVpa: item.payerVpa || '',
              appName: item.appName || 'UPI',
              source: item.source || 'android-listener',
              utr: item.utr,
              status: 'SUCCESS',
              rawText: item.rawText,
              createdAt: new Date(item.createdAt || Date.now()).toISOString(),
            };
            pendingIngestRef.current = [...pendingIngestRef.current, nativeTx];
            seenKeysRef.current.add(nativeTx.id);
            if (nativeTx.utr) seenKeysRef.current.add(nativeTx.utr);
          }
        }
        setPendingSyncCount(pendingIngestRef.current.length);
      }

      if (pendingIngestRef.current.length === 0) return;

      let activeMerchantId = merchantRef.current.merchantId;
      let activeToken = authRef.current.token;

      const tryRefreshChannelAuth = async (forceFresh = false): Promise<boolean> => {
        const cleanVpa = (merchantRef.current.vpa || '').trim().toLowerCase();
        if (!cleanVpa.includes('@')) return false;
        if (!forceFresh && pinBlockedVpaRef.current === cleanVpa) return false;
        try {
          const resolved = await resolveQrChannelSerialized(
            settingsRef.current.backendUrl,
            {
              vpa: merchantRef.current.vpa,
              businessName: merchantRef.current.businessName,
              merchantCode: merchantRef.current.merchantCode,
              language: merchantRef.current.language,
              rawQrUri: merchantRef.current.rawQrUri,
              linkedAccountLast4: merchantRef.current.linkedAccountLast4,
              qrAllowedPackages: merchantRef.current.qrAllowedPackages,
              deviceName: settingsRef.current.deviceName,
              deviceId: forceFresh ? undefined : authRef.current.deviceId || undefined,
            },
            forceFresh ? null : activeToken
          );
          activeMerchantId = resolved.merchant.merchantId;
          activeToken = resolved.token;
          pinBlockedVpaRef.current = '';
          await persistAuth({ token: resolved.token, deviceId: resolved.device.deviceId });
          const mergedMerchant: MerchantProfile = {
            ...resolved.merchant,
            ...(merchantRef.current.rawQrUri ? { rawQrUri: merchantRef.current.rawQrUri } : {}),
            ...(merchantRef.current.linkedAccountLast4 !== undefined
              ? { linkedAccountLast4: merchantRef.current.linkedAccountLast4 }
              : {}),
            ...(merchantRef.current.qrAllowedPackages !== undefined
              ? { qrAllowedPackages: merchantRef.current.qrAllowedPackages }
              : {}),
          };
          merchantRef.current = mergedMerchant;
          setMerchant(mergedMerchant);
          setSyncError(null);
          AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => { });
          return true;
        } catch (err: any) {
          if (err instanceof QrPinRequiredError) {
            pinBlockedVpaRef.current = cleanVpa;
            lastSyncErrorRef.current = 'Owner PIN required in QR settings to sync payments.';
          } else {
            lastSyncErrorRef.current = err?.message || 'Could not authenticate shop session.';
          }
          return false;
        }
      };

      if (
        !activeMerchantId ||
        activeMerchantId === 'demo-merchant' ||
        activeMerchantId.startsWith('local_') ||
        !activeToken
      ) {
        const refreshed = await tryRefreshChannelAuth(false);
        if (!refreshed && (!activeMerchantId || activeMerchantId === 'demo-merchant' || activeMerchantId.startsWith('local_'))) {
          return;
        }
      }

      if (
        !activeMerchantId ||
        activeMerchantId === 'demo-merchant' ||
        activeMerchantId.startsWith('local_')
      ) {
        lastSyncErrorRef.current =
          lastSyncErrorRef.current || 'Shop QR not yet synced to cloud.';
        return;
      }

      const remaining: PaymentTransaction[] = [];
      let didForceReauth = false;

      for (const tx of pendingIngestRef.current) {
        const cleanAmt = Number(tx.amount);
        if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
          continue;
        }

        const dedupedInRemaining = remaining.some(
          (p) =>
            p.id === tx.id ||
            (tx.utr && p.utr === tx.utr) ||
            isNearDuplicatePayment(p, tx)
        );
        if (dedupedInRemaining) {
          continue;
        }

        const buildPayload = (merchantIdForTx: string) => ({
          merchantId: merchantIdForTx,
          amount: cleanAmt,
          payerName: tx.payerName || 'Customer',
          payerVpa: tx.payerVpa || '',
          appName: tx.appName || 'UPI',
          utr: tx.utr || `UTR${Date.now().toString().slice(-10)}`,
          rawText: tx.rawText || '',
          createdAt: tx.createdAt || new Date().toISOString(),
        });

        try {
          await ingestAndroidTransaction(
            settingsRef.current.backendUrl,
            buildPayload(activeMerchantId),
            activeToken
          );
        } catch (err: any) {
          const status = Number(err?.status || 0);
          if ((status === 401 || status === 403) && !didForceReauth) {
            didForceReauth = true;
            const reauthed = await tryRefreshChannelAuth(true);
            if (reauthed) {
              try {
                await ingestAndroidTransaction(
                  settingsRef.current.backendUrl,
                  buildPayload(activeMerchantId),
                  activeToken
                );
                continue;
              } catch (retryErr: any) {
                lastSyncErrorRef.current =
                  retryErr?.message || 'Cloud sync retry failed after re-auth.';
                if (Number(retryErr?.status) === 400) {
                  continue;
                }
                remaining.push(tx);
                continue;
              }
            }
          }

          // Drop malformed 400 payloads that can never pass server validation
          if (status === 400) {
            lastSyncErrorRef.current = err?.message || 'Skipped invalid payment payload.';
            continue;
          }

          lastSyncErrorRef.current = err?.message || 'Cloud sync unavailable';
          remaining.push(tx);
        }
      }

      pendingIngestRef.current = remaining;
      setPendingSyncCount(remaining.length);
      AsyncStorage.setItem(STORAGE_PENDING_INGEST_KEY, JSON.stringify(remaining)).catch(() => { });
    })().finally(() => {
      flushInFlightRef.current = null;
    });

    flushInFlightRef.current = run;
    return run;
  }, [persistAuth, resolveQrChannelSerialized]);

  const queueAndroidIngest = useCallback(
    async (tx: PaymentTransaction) => {
      if (settingsRef.current.deviceRole !== 'owner') return;
      if (!Number.isFinite(Number(tx.amount)) || Number(tx.amount) <= 0) return;
      const alreadyQueued = pendingIngestRef.current.some(
        (p) =>
          p.id === tx.id ||
          (tx.utr && p.utr === tx.utr) ||
          isNearDuplicatePayment(p, tx)
      );
      if (!alreadyQueued) {
        pendingIngestRef.current = [...pendingIngestRef.current, tx];
        setPendingSyncCount(pendingIngestRef.current.length);
        await AsyncStorage.setItem(
          STORAGE_PENDING_INGEST_KEY,
          JSON.stringify(pendingIngestRef.current)
        ).catch(() => { });
      }
      await flushPendingIngest();
    },
    [flushPendingIngest]
  );

  const handleIncomingTransaction = useCallback(
    async (tx: PaymentTransaction, announce = true, skipVoice = false) => {
      const normalizedTx: PaymentTransaction = {
        ...tx,
        payerName: resolveSenderDisplayName(tx),
      };
      if (
        seenKeysRef.current.has(normalizedTx.id) ||
        (normalizedTx.utr && seenKeysRef.current.has(normalizedTx.utr))
      ) {
        return;
      }
      const cutoffMs = Date.now() - 90_000;
      recentTxSignaturesRef.current = recentTxSignaturesRef.current.filter((item) => {
        const ms = new Date(item.createdAt).getTime();
        return Number.isFinite(ms) && ms >= cutoffMs;
      });
      if (
        recentTxSignaturesRef.current.some((prev) => isNearDuplicatePayment(prev, normalizedTx)) ||
        transactionsRef.current.some((prev) => isNearDuplicatePayment(prev, normalizedTx))
      ) {
        seenKeysRef.current.add(normalizedTx.id);
        if (normalizedTx.utr) seenKeysRef.current.add(normalizedTx.utr);
        return;
      }

      seenKeysRef.current.add(normalizedTx.id);
      if (normalizedTx.utr) seenKeysRef.current.add(normalizedTx.utr);
      recentTxSignaturesRef.current.push(normalizedTx);
      const isTestNotification =
        normalizedTx.source === 'simulator' ||
        normalizedTx.source === 'test-ring' ||
        Boolean((normalizedTx as any).isTest);
      if (!isTestNotification) {
        transactionsRef.current = dedupeTransactionsList([normalizedTx, ...transactionsRef.current]).slice(0, 300);

        setTransactions((prev) => {
          const next = dedupeTransactionsList([normalizedTx, ...prev]).slice(0, 300);
          AsyncStorage.setItem(STORAGE_TRANSACTIONS_KEY, JSON.stringify(next)).catch(() => { });
          return next;
        });
      }

      const isSubscriptionExpired =
        reconcileSubscriptionState(settingsRef.current.subscription, new Date()).status === 'expired';

      if (announce && !isSubscriptionExpired) {
        setLatestArrival(normalizedTx);
        if (arrivalTimerRef.current) clearTimeout(arrivalTimerRef.current);
        arrivalTimerRef.current = setTimeout(() => setLatestArrival(null), 7000);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => { }
        );

        if (skipVoice) {
          if (settingsRef.current.isSoundboxActive) {
            setLastSpokenText(
              buildAnnouncementText({
                amount: normalizedTx.amount,
                appName: normalizedTx.appName,
                payerName: normalizedTx.payerName,
                language: settingsRef.current.language,
                announceAppName: settingsRef.current.announceAppName,
                announcePayerName: settingsRef.current.announcePayerName,
              })
            );
          }
        } else {
          const spoken = soundboxAudio.announceTransaction(normalizedTx, settingsRef.current);
          if (spoken) setLastSpokenText(spoken);
        }
      }
    },
    []
  );

  const updateSettings = useCallback(async (partial: Partial<SoundboxSettings>) => {
    setSettings((prev) => {
      const next = {
        ...prev,
        ...partial,
        backendUrl: partial.backendUrl
          ? normalizeBaseUrl(partial.backendUrl)
          : prev.backendUrl,
      };
      AsyncStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next)).catch(() => { });
      return next;
    });
  }, []);

  // Keep subscription countdown and cycle progression fresh while app is active
  useEffect(() => {
    if (!hydrated) return;
    const syncClockAndReconcile = () => {
      const now = new Date();
      setSubscriptionClockMs(now.getTime());
      const existingSub = settingsRef.current.subscription;
      if (existingSub) {
        const reconciled = reconcileSubscriptionState(existingSub, now);
        if (reconciled !== existingSub) {
          void updateSettings({ subscription: reconciled });
        }
      } else if (
        settingsRef.current.hasSeenPreOnboarding ||
        settingsRef.current.hasCompletedOnboarding
      ) {
        void updateSettings({ subscription: buildDefaultSubscription(now) });
      }
    };
    syncClockAndReconcile();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        syncClockAndReconcile();
      }
    }, 60_000);
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncClockAndReconcile();
      }
    });
    return () => {
      clearInterval(timer);
      appSub.remove();
    };
  }, [hydrated, updateSettings]);

  const subscriptionSnapshot = useMemo(
    () =>
      getSubscriptionTimelineSnapshot(
        settings.subscription,
        new Date(subscriptionClockMs)
      ),
    [settings.subscription, subscriptionClockMs]
  );

  const startTrialSubscription = useCallback(
    async (
      autopayAppId?: UpiAutopayAppId,
      billingMode: SubscriptionBillingMode = 'autopay',
      preferredMethod: PaymentMethodPreference = 'any'
    ) => {
      const now = new Date();
      const nextSub = buildDefaultSubscription(
        now,
        normalizeAutopayAppId(autopayAppId),
        billingMode,
        preferredMethod
      );
      setSubscriptionClockMs(now.getTime());
      await updateSettings({ subscription: nextSub });
    },
    [updateSettings]
  );

  const updateSubscriptionPreferences = useCallback(
    async (prefs: {
      billingMode?: SubscriptionBillingMode;
      preferredMethod?: PaymentMethodPreference;
      autopayAppId?: UpiAutopayAppId;
      reminderEnabled?: boolean;
    }) => {
      const now = new Date();
      const nextSub = setSubscriptionPreferencesState(
        settingsRef.current.subscription,
        prefs,
        now
      );
      setSubscriptionClockMs(now.getTime());
      await updateSettings({ subscription: nextSub });

      const activeId = merchantRef.current.merchantId;
      if (
        activeId &&
        !activeId.startsWith('local_') &&
        settingsRef.current.deviceRole === 'owner'
      ) {
        try {
          const res = await updateSubscriptionPreferencesOnServer(
            settingsRef.current.backendUrl,
            {
              merchantId: activeId,
              ...prefs,
            },
            authRef.current.token
          );
          if (res?.subscription) {
            await updateSettings({
              subscription: reconcileSubscriptionState(res.subscription, new Date()),
            });
          }
        } catch {
          // Keep local preference saved offline or if server not reachable
        }
      }
    },
    [updateSettings]
  );

  const checkoutWithRazorpay = useCallback(
    async (input: {
      planId: 'monthly' | 'quarterly' | 'annual';
      billingMode: SubscriptionBillingMode;
      preferredMethod: PaymentMethodPreference;
      autopayAppId: UpiAutopayAppId;
      startWithTrial?: boolean;
      applyProration?: boolean;
    }) => {
      if (settingsRef.current.deviceRole !== 'owner') {
        throw new Error('Only the Shop Admin account can authorize Razorpay payments.');
      }

      let activeMerchant = merchantRef.current;
      let activeToken = authRef.current.token;

      const needsCloudResolution =
        !activeMerchant.merchantId ||
        activeMerchant.merchantId === 'demo-merchant' ||
        activeMerchant.merchantId.startsWith('local_') ||
        !activeToken;

      if (needsCloudResolution) {
        if (activeMerchant.vpa && activeMerchant.vpa.includes('@')) {
          try {
            const resolved = await resolveQrChannelSerialized(
              settingsRef.current.backendUrl,
              {
                vpa: activeMerchant.vpa,
                businessName: activeMerchant.businessName,
                merchantCode: activeMerchant.merchantCode,
                language: activeMerchant.language,
                rawQrUri: activeMerchant.rawQrUri,
                linkedAccountLast4: activeMerchant.linkedAccountLast4,
                qrAllowedPackages: activeMerchant.qrAllowedPackages,
                deviceName: settingsRef.current.deviceName,
                deviceId: authRef.current.deviceId || undefined,
              },
              activeToken
            );
            activeToken = resolved.token;
            activeMerchant = {
              ...resolved.merchant,
              ...(activeMerchant.rawQrUri ? { rawQrUri: activeMerchant.rawQrUri } : {}),
              ...(activeMerchant.linkedAccountLast4 !== undefined
                ? { linkedAccountLast4: activeMerchant.linkedAccountLast4 }
                : {}),
              ...(activeMerchant.qrAllowedPackages !== undefined
                ? { qrAllowedPackages: activeMerchant.qrAllowedPackages }
                : {}),
            };
            await persistAuth({
              token: resolved.token,
              deviceId: resolved.device.deviceId,
            });
            merchantRef.current = activeMerchant;
            setMerchant(activeMerchant);
            setSyncError(null);
            await AsyncStorage.setItem(
              STORAGE_MERCHANT_KEY,
              JSON.stringify(activeMerchant)
            ).catch(() => { });
          } catch (resolveErr: any) {
            if (resolveErr instanceof QrPinRequiredError) {
              throw new Error(
                'Owner PIN required for this shop QR before activating Razorpay.'
              );
            }
            throw new Error(
              resolveErr?.message ||
                'Unable to reach server to verify your Shop Admin session. Check internet and try again.'
            );
          }
        } else {
          throw new Error('Sign in with your Shop Admin account before activating Razorpay.');
        }
      }

      if (!isRazorpaySdkAvailable()) {
        throw new RazorpayUnavailableError();
      }

      const now = new Date();
      const preview = calculateUpgradePreview(
        settingsRef.current.subscription,
        input.planId,
        now
      );
      const isTrial = input.billingMode === 'autopay' && Boolean(input.startWithTrial);
      const amountRupees = isTrial
        ? 0
        : input.billingMode === 'manual' && input.applyProration !== false
          ? preview.payableToday
          : SUBSCRIPTION_PLANS[input.planId].price;
      const creditApplied =
        !isTrial && input.billingMode === 'manual' && input.applyProration !== false
          ? preview.prorationCredit
          : 0;

      const serverCheckout = await createRazorpayCheckoutOnServer(
        settingsRef.current.backendUrl,
        {
          merchantId: activeMerchant.merchantId,
          planId: input.planId,
          billingMode: input.billingMode,
          preferredMethod: input.preferredMethod,
          preferredUpiApp: input.autopayAppId,
          startWithTrial: isTrial,
          amountOverride: amountRupees,
          creditApplied,
        },
        activeToken
      );

      const planMeta = SUBSCRIPTION_PLANS[input.planId];
      const options = buildRazorpayCheckoutOptions({
        serverPayload: serverCheckout,
        preferredMethod: input.preferredMethod,
        autopayAppId: input.autopayAppId,
        description: isTrial
          ? `₹0 Trial • ${planMeta.billingLabel} AutoPay`
          : input.billingMode === 'autopay'
            ? `${planMeta.name} (${planMeta.billingLabel}) AutoPay`
            : `${planMeta.name} One-Time Payment`,
        businessName: activeMerchant.businessName,
        ownerPhone: activeMerchant.ownerPhone,
      });

      const paymentRes = await openRazorpayCheckout(options);
      const verified = await verifyRazorpayPaymentOnServer(
        settingsRef.current.backendUrl,
        {
          merchantId: activeMerchant.merchantId,
          planId: input.planId,
          billingMode: input.billingMode,
          preferredMethod: input.preferredMethod,
          preferredUpiApp: input.autopayAppId,
          startWithTrial: isTrial,
          amountRupees,
          creditApplied,
          razorpay_payment_id: paymentRes.razorpay_payment_id,
          razorpay_subscription_id: paymentRes.razorpay_subscription_id,
          razorpay_order_id: paymentRes.razorpay_order_id,
          razorpay_signature: paymentRes.razorpay_signature,
        },
        activeToken
      );

      const reconciled = reconcileSubscriptionState(verified.subscription, new Date());
      setSubscriptionClockMs(Date.now());
      await updateSettings({ subscription: reconciled });

      return {
        subscription: reconciled,
        amountPaid: amountRupees,
      };
    },
    [persistAuth, updateSettings]
  );

  const upgradeSubscriptionPlan = useCallback(
    async (targetPlanId: 'monthly' | 'quarterly' | 'annual') => {
      const now = new Date();
      const { subscription: nextSub, preview } = upgradeSubscriptionPlanState(
        settingsRef.current.subscription,
        targetPlanId,
        now
      );
      setSubscriptionClockMs(now.getTime());
      await updateSettings({ subscription: nextSub });
      return preview;
    },
    [updateSettings]
  );

  const changeSubscriptionAutopayApp = useCallback(
    async (autopayAppId: UpiAutopayAppId) => {
      const now = new Date();
      const nextSub = changeSubscriptionAutopayAppState(
        settingsRef.current.subscription,
        autopayAppId,
        now
      );
      setSubscriptionClockMs(now.getTime());
      await updateSettings({ subscription: nextSub });
      const activeId = merchantRef.current.merchantId;
      if (
        activeId &&
        !activeId.startsWith('local_') &&
        settingsRef.current.deviceRole === 'owner'
      ) {
        void updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, autopayAppId },
          authRef.current.token
        ).catch(() => { });
      }
    },
    [updateSettings]
  );

  const toggleSubscriptionReminder = useCallback(
    async (enabled: boolean) => {
      const now = new Date();
      const nextSub = toggleSubscriptionReminderState(
        settingsRef.current.subscription,
        enabled,
        now
      );
      setSubscriptionClockMs(now.getTime());
      await updateSettings({ subscription: nextSub });
      const activeId = merchantRef.current.merchantId;
      if (
        activeId &&
        !activeId.startsWith('local_') &&
        settingsRef.current.deviceRole === 'owner'
      ) {
        void updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, reminderEnabled: enabled },
          authRef.current.token
        ).catch(() => { });
      }
    },
    [updateSettings]
  );

  const cancelSubscriptionAutopay = useCallback(async () => {
    const now = new Date();
    const nextSub = cancelSubscriptionAutopayState(
      settingsRef.current.subscription,
      now
    );
    setSubscriptionClockMs(now.getTime());
    await updateSettings({ subscription: nextSub });
    const activeId = merchantRef.current.merchantId;
    if (
      activeId &&
      !activeId.startsWith('local_') &&
      settingsRef.current.deviceRole === 'owner'
    ) {
      try {
        const res = await updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, action: 'cancel' },
          authRef.current.token
        );
        if (res?.subscription) {
          await updateSettings({
            subscription: reconcileSubscriptionState(res.subscription, new Date()),
          });
        }
      } catch {
        // Keep local cancellation state
      }
    }
  }, [updateSettings]);

  const resumeSubscriptionAutopay = useCallback(async () => {
    const now = new Date();
    const nextSub = resumeSubscriptionAutopayState(
      settingsRef.current.subscription,
      now
    );
    setSubscriptionClockMs(now.getTime());
    await updateSettings({ subscription: nextSub });
    const activeId = merchantRef.current.merchantId;
    if (
      activeId &&
      !activeId.startsWith('local_') &&
      settingsRef.current.deviceRole === 'owner'
    ) {
      try {
        const res = await updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, action: 'resume' },
          authRef.current.token
        );
        if (res?.subscription) {
          await updateSettings({
            subscription: reconcileSubscriptionState(res.subscription, new Date()),
          });
        }
      } catch {
        // Keep local resumed state
      }
    }
  }, [updateSettings]);

  const authenticateOwner = useCallback(
    async (ownerPin?: string) => {
      const installationId = await ensureInstallationId();
      const session = await createOwnerSession(settingsRef.current.backendUrl, {
        merchantId: merchantRef.current.merchantId,
        ownerPin,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
        installationId,
      });
      await persistAuth({ token: session.token, deviceId: session.device.deviceId });
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));
      await updateSettings({ deviceRole: 'owner' });
    },
    [ensureInstallationId, persistAuth, updateSettings]
  );

  const requestOwnerOtp = useCallback(async (phone: string) => {
    return requestOtpOnServer(settingsRef.current.backendUrl, {
      phone,
      merchantId: merchantRef.current.merchantId,
    });
  }, []);

  const verifyOwnerOtp = useCallback(
    async (phone: string, otp: string, newPin?: string) => {
      const installationId = await ensureInstallationId();
      const session = await verifyOtpOnServer(settingsRef.current.backendUrl, {
        phone,
        otp,
        merchantId: merchantRef.current.merchantId,
        ownerPin: newPin,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
        installationId,
      });
      await persistAuth({ token: session.token, deviceId: session.device.deviceId });
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));
      await updateSettings({ deviceRole: 'owner' });
    },
    [ensureInstallationId, persistAuth, updateSettings]
  );

  const refreshFromServer = useCallback(async () => {
    const currentSettings = settingsRef.current;
    const currentMerchant = merchantRef.current;
    if (
      !currentMerchant.merchantId ||
      currentMerchant.merchantId === 'demo-merchant' ||
      currentMerchant.merchantId.startsWith('local_') ||
      !currentMerchant.vpa.includes('@')
    ) {
      setIsSyncingInitial(false);
      return;
    }
    try {
      let token = authRef.current.token;
      if (!token && currentSettings.deviceRole === 'owner') {
        try {
          const installationId = await ensureInstallationId();
          const session = await createOwnerSession(currentSettings.backendUrl, {
            merchantId: currentMerchant.merchantId,
            deviceName: currentSettings.deviceName,
            deviceId: authRef.current.deviceId || undefined,
            installationId,
          });
          token = session.token;
          await persistAuth({ token: session.token, deviceId: session.device.deviceId });
        } catch {
          // Owner PIN or OTP may be required
        }
      }

      await flushPendingIngest();

      const data = await fetchMerchantAndTransactions(
        currentSettings.backendUrl,
        currentMerchant.merchantId,
        token
      );
      setSyncError(null);
      setNextCursor(data.nextCursor);
      if (data.merchant) {
        const localVpaNorm = (merchantRef.current.vpa || '').trim().toLowerCase();
        const serverVpaNorm = (data.merchant.vpa || '').trim().toLowerCase();
        // Never allow stale server data to overwrite a newer user-added QR VPA
        if (!localVpaNorm || !serverVpaNorm || localVpaNorm === serverVpaNorm) {
          const mergedMerchant: MerchantProfile = {
            ...data.merchant,
            ...(merchantRef.current.rawQrUri
              ? { rawQrUri: merchantRef.current.rawQrUri }
              : {}),
            ...(merchantRef.current.linkedAccountLast4 !== undefined
              ? { linkedAccountLast4: merchantRef.current.linkedAccountLast4 }
              : {}),
            ...(merchantRef.current.qrAllowedPackages !== undefined
              ? { qrAllowedPackages: merchantRef.current.qrAllowedPackages }
              : {}),
          };
          setMerchant(mergedMerchant);
          AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => { });
        }
      }
      const wasHydratedFromServer = hasLoadedInitialServerRef.current;
      hasLoadedInitialServerRef.current = true;
      setConnectedDevices(data.connectedDevices);
      setRegisteredDevices(data.registeredDevices);

      if (currentSettings.deviceRole === 'owner' || currentSettings.deviceRole === 'cashier') {
        try {
          const subRes = await fetchCurrentSubscriptionFromServer(
            currentSettings.backendUrl,
            currentMerchant.merchantId,
            token
          );
          setRazorpayConfiguredOnServer(Boolean(subRes.razorpayConfigured));
          const serverSub = subRes.subscription;
          if (serverSub) {
            const reconciledServer = reconcileSubscriptionState(serverSub, new Date());
            const localSub = settingsRef.current.subscription;
            const localReconciled = localSub
              ? reconcileSubscriptionState(localSub, new Date())
              : undefined;
            const hasPaidOrMandateOnServer =
              reconciledServer.status === 'active' ||
              Boolean(reconciledServer.gatewayPaymentId) ||
              Boolean(reconciledServer.gatewaySubscriptionId);
            const canAdoptServer =
              !localReconciled ||
              hasPaidOrMandateOnServer ||
              reconciledServer.status === 'expired';
            if (canAdoptServer) {
              setSubscriptionClockMs(Date.now());
              await updateSettings({ subscription: reconciledServer });
            }
          }
        } catch {
          // Ignore transient subscription fetch error offline
        }
      }
      if (Array.isArray(data.transactions) && data.transactions.length > 0) {
        const normalizedServerTxs = data.transactions.map((item) => ({
          ...item,
          payerName: resolveSenderDisplayName(item),
        }));
        const nowMs = Date.now();
        const unseenRecent: PaymentTransaction[] = [];
        for (const item of normalizedServerTxs) {
          const alreadyKnown =
            seenKeysRef.current.has(item.id) ||
            (Boolean(item.utr) && seenKeysRef.current.has(item.utr)) ||
            recentTxSignaturesRef.current.some((prev) => isNearDuplicatePayment(prev, item));
          if (!alreadyKnown && wasHydratedFromServer && settingsRef.current.isSoundboxActive) {
            const txTime = new Date(item.createdAt).getTime();
            if (
              Number.isFinite(txTime) &&
              txTime >= nowMs - 90_000 &&
              txTime <= nowMs + 120_000
            ) {
              unseenRecent.push(item);
            }
          }
        }

        if (unseenRecent.length > 0) {
          for (const recentTx of unseenRecent.slice(0, 3)) {
            const claimed = isNativeAndroidListenerAvailable()
              ? await tryClaimRemotePayment(
                recentTx.utr || '',
                recentTx.amount,
                recentTx.id,
                recentTx.appName,
                recentTx.payerName
              )
              : true;
            await handleIncomingTransaction(recentTx, claimed, !claimed);
          }
        }

        setTransactions((prev) => {
          const merged = dedupeTransactionsList([...normalizedServerTxs, ...prev])
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 1200);
          for (const item of merged) {
            seenKeysRef.current.add(item.id);
            if (item.utr) seenKeysRef.current.add(item.utr);
          }
          AsyncStorage.setItem(
            STORAGE_TRANSACTIONS_KEY,
            JSON.stringify(merged.slice(0, 300))
          ).catch(() => { });
          return merged;
        });
      }
    } catch (err: any) {
      const status = Number(err?.status || 0);
      if (status === 401 || status === 403) {
        await persistAuth({ token: null, deviceId: authRef.current.deviceId });
      }
      setSyncError(err?.message || 'Offline mode (server unreachable)');
    } finally {
      setIsSyncingInitial(false);
    }
  }, [persistAuth, flushPendingIngest, handleIncomingTransaction, ensureInstallationId]);

  const loadMoreTransactions = useCallback(async () => {
    if (!nextCursor) return;
    try {
      const page = await fetchTransactionsPage(
        settingsRef.current.backendUrl,
        merchantRef.current.merchantId,
        { limit: 50, cursor: nextCursor },
        authRef.current.token
      );
      setNextCursor(page.nextCursor);
      if (page.transactions.length > 0) {
        const normalizedPage = page.transactions.map((item) => ({
          ...item,
          payerName: resolveSenderDisplayName(item),
        }));
        setTransactions((prev) => {
          const merged = dedupeTransactionsList([...prev, ...normalizedPage]).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt)
          );
          for (const item of merged) {
            seenKeysRef.current.add(item.id);
            if (item.utr) seenKeysRef.current.add(item.utr);
          }
          return merged;
        });
      }
    } catch {
      // Ignore pagination errors offline
    }
  }, [nextCursor]);

  const syncReportHistory = useCallback(async () => {
    if (reportSyncPromiseRef.current) {
      return reportSyncPromiseRef.current;
    }

    const activeMerchantId = merchantRef.current.merchantId;
    const activeVpa = merchantRef.current.vpa;
    if (!activeMerchantId || !activeVpa || !activeVpa.includes('@')) {
      return;
    }

    const job = (async () => {
      try {
        const prevYearStart = new Date(new Date().getFullYear() - 1, 0, 1, 0, 0, 0, 0);
        const fromIso = prevYearStart.toISOString();
        const collected: PaymentTransaction[] = [];
        let cursor: string | null = null;

        for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
          const page = await fetchTransactionsPage(
            settingsRef.current.backendUrl,
            merchantRef.current.merchantId,
            {
              limit: 200,
              cursor,
              from: fromIso,
            },
            authRef.current.token
          );

          if (Array.isArray(page.transactions) && page.transactions.length > 0) {
            for (const item of page.transactions) {
              collected.push({
                ...item,
                payerName: resolveSenderDisplayName(item),
              });
            }
          }

          if (!page.nextCursor || !page.transactions || page.transactions.length === 0) {
            break;
          }
          cursor = page.nextCursor;
        }

        if (collected.length > 0) {
          setTransactions((prev) => {
            const merged = dedupeTransactionsList([...collected, ...prev])
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .slice(0, 1200);
            for (const item of merged) {
              seenKeysRef.current.add(item.id);
              if (item.utr) seenKeysRef.current.add(item.utr);
            }
            AsyncStorage.setItem(
              STORAGE_TRANSACTIONS_KEY,
              JSON.stringify(merged.slice(0, 300))
            ).catch(() => { });
            return merged;
          });
        }
        setSyncError(null);
      } catch (err: any) {
        setSyncError(err?.message || 'Offline mode (showing cached reports)');
      } finally {
        reportSyncPromiseRef.current = null;
      }
    })();

    reportSyncPromiseRef.current = job;
    return job;
  }, []);

  const exportCsvReport = useCallback(
    async (opts: { appName?: string; from?: string; to?: string; search?: string } = {}) => {
      try {
        return await exportTransactionsCsvFromServer(
          settingsRef.current.backendUrl,
          merchantRef.current.merchantId,
          opts,
          authRef.current.token
        );
      } catch {
        return buildLocalCsv(transactions);
      }
    },
    [transactions]
  );

  const refreshDiagnosticLog = useCallback(async () => {
    const entries = await getRecentNotificationsDiagnostic();
    setRecentNotificationsLog(entries);
  }, []);

  // Connect & maintain live WebSocket to Soundbox backend
  // On Android when Soundbox Foreground Service runs, native OkHttp WebSocket keeps
  // real-time connection alive even when screen is locked or app is backgrounded.
  useEffect(() => {
    if (!hydrated) return;

    if (
      !merchant.merchantId ||
      merchant.merchantId === 'demo-merchant' ||
      merchant.merchantId.startsWith('local_')
    ) {
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }
      setSocketState('disconnected');
      return;
    }

    const useNativeForegroundWs =
      Platform.OS === 'android' &&
      isNativeAndroidListenerAvailable() &&
      settings.isSoundboxActive &&
      settings.foregroundServiceEnabled &&
      !nativeServiceFailed;

    if (useNativeForegroundWs) {
      let prevState: string = 'disconnected';
      void getNativeWsState().then((s) => {
        if (s === 'connected' || s === 'connecting' || s === 'disconnected' || s === 'error') {
          prevState = s;
          setSocketState(s);
          if (s === 'connected') {
            void refreshFromServer();
          }
        }
      });

      const unsubNative = subscribeToNativeRemoteEvents({
        onWsStateChanged: (nextState) => {
          setSocketState(nextState);
          if (nextState === 'connected' && prevState !== 'connected') {
            setSyncError(null);
            void refreshFromServer();
          } else if (nextState === 'error' && settingsRef.current.deviceRole === 'cashier') {
            void refreshFromServer();
          }
          prevState = nextState;
        },
        onRemotePayment: (remoteTx, alreadyAnnounced) => {
          const tx: PaymentTransaction = {
            id: String(remoteTx.id || `ws_${Date.now()}`),
            merchantId: String(remoteTx.merchantId || merchantRef.current.merchantId),
            amount: Number(remoteTx.amount),
            currency: String(remoteTx.currency || 'INR'),
            payerName: String(remoteTx.payerName || 'Customer'),
            payerVpa: String(remoteTx.payerVpa || ''),
            appName: String(remoteTx.appName || 'UPI'),
            source: String(remoteTx.source || 'cloud-sync'),
            utr: String(remoteTx.utr || ''),
            status: 'SUCCESS',
            rawText: String(remoteTx.rawText || ''),
            createdAt: String(remoteTx.createdAt || new Date().toISOString()),
          };
          if (Number.isFinite(tx.amount) && tx.amount > 0) {
            void handleIncomingTransaction(tx, true, alreadyAnnounced);
            void refreshDiagnosticLog();
          }
        },
        onDevicePresence: (devices) => {
          setConnectedDevices(devices);
        },
        onDeviceRevoked: () => {
          void persistAuth({ token: null, deviceId: authRef.current.deviceId });
          setSyncError('This device access was revoked by the shop owner.');
        },
      });

      return () => {
        unsubNative();
      };
    }

    let cancelled = false;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
      }

      setSocketState('connecting');
      const wsUrl = toWsUrl(
        settings.backendUrl,
        merchant.merchantId,
        settings.deviceName,
        settings.deviceRole,
        authSession.token,
        authSession.deviceId
      );

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setSocketState('connected');
        setSyncError(null);
        void refreshFromServer();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'PAYMENT_RECEIVED' && msg.transaction) {
            const tx = msg.transaction as PaymentTransaction;
            void (async () => {
              const claimed = isNativeAndroidListenerAvailable()
                ? await tryClaimRemotePayment(
                  tx.utr || '',
                  tx.amount,
                  tx.id,
                  tx.appName,
                  tx.payerName
                )
                : true;
              await handleIncomingTransaction(tx, true, !claimed);
            })();
          } else if (msg.type === 'DEVICE_PRESENCE' && Array.isArray(msg.devices)) {
            setConnectedDevices(msg.devices);
          } else if (msg.type === 'DEVICE_REVOKED') {
            void persistAuth({ token: null, deviceId: authRef.current.deviceId });
            setSyncError('This device access was revoked by the shop owner.');
          }
        } catch {
          // Ignore invalid JSON frames
        }
      };

      ws.onerror = () => {
        if (!cancelled) setSocketState('error');
      };

      ws.onclose = () => {
        if (cancelled) return;
        setSocketState('disconnected');
        attempt += 1;
        const delayMs = Math.min(15000, 1500 * Math.pow(1.5, attempt));
        reconnectTimerRef.current = setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [
    hydrated,
    settings.backendUrl,
    settings.deviceName,
    settings.deviceRole,
    settings.isSoundboxActive,
    settings.foregroundServiceEnabled,
    nativeServiceFailed,
    merchant.merchantId,
    merchant.vpa,
    authSession.token,
    authSession.deviceId,
    handleIncomingTransaction,
    refreshFromServer,
    refreshDiagnosticLog,
    persistAuth,
  ]);

  // Foreground live sync fallback: polls server every 5s while app is open so Cashier/Owner never miss payments or history
  useEffect(() => {
    if (!hydrated || !merchant.merchantId || merchant.merchantId.startsWith('local_') || !merchant.vpa.includes('@')) {
      return;
    }
    void refreshFromServer();
    const pollTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void refreshFromServer();
      }
    }, 5000);
    return () => clearInterval(pollTimer);
  }, [hydrated, merchant.merchantId, merchant.vpa, authSession.token, refreshFromServer]);

  // Register notification permission, background FCM task & native FCM + Expo push tokens
  useEffect(() => {
    if (!hydrated || Platform.OS === 'web') return;

    void registerFcmBackgroundTask();

    const Notifications = getNotificationsModule();
    if (!Notifications) return;

    const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      const tx = extractPaymentFromRemoteData(data);
      const activeId = merchantRef.current.merchantId;
      if (tx && activeId && (!tx.merchantId || tx.merchantId === activeId)) {
        void (async () => {
          const claimed = isNativeAndroidListenerAvailable()
            ? await tryClaimRemotePayment(
              tx.utr || '',
              tx.amount,
              tx.id,
              tx.appName,
              tx.payerName
            )
            : true;
          await handleIncomingTransaction(tx, true, !claimed);
        })();
      }
    });

    (async () => {
      try {
        if (Platform.OS === 'android') {
          // App only reads payment notifications; remove any legacy alert channel and never send payment notifications.
          await Notifications.deleteNotificationChannelAsync('soundbox-payments').catch(() => { });
        }

        const activeId = merchantRef.current.merchantId;
        if (!activeId || activeId === 'demo-merchant' || activeId.startsWith('local_')) {
          return;
        }

        const deviceTokenResp = await Notifications.getDevicePushTokenAsync().catch(() => null);
        if (deviceTokenResp?.data && typeof deviceTokenResp.data === 'string') {
          await registerExpoPushToken(
            settingsRef.current.backendUrl,
            activeId,
            deviceTokenResp.data,
            `${settingsRef.current.deviceName} (FCM)`,
            authRef.current.token
          ).catch(() => { });
        }

        const expoTokenResp = await Notifications.getExpoPushTokenAsync().catch(() => null);
        if (expoTokenResp?.data) {
          await registerExpoPushToken(
            settingsRef.current.backendUrl,
            activeId,
            expoTokenResp.data,
            settingsRef.current.deviceName,
            authRef.current.token
          ).catch(() => { });
        }
      } catch {
        // Ignore when running without projectId in Expo Go
      }
    })();

    return () => {
      receivedSub.remove();
    };
  }, [
    hydrated,
    merchant.merchantId,
    authSession.token,
    settings.deviceName,
    handleIncomingTransaction,
  ]);

  const refreshAndroidDiagnostics = useCallback(async () => {
    const [status, bound, smsOk, redacted, batteryOff, maxRes, langAvail, diagLog] =
      await Promise.all([
        getAndroidListenerStatus(),
        isAndroidListenerBound(),
        getAndroidSmsPermissionGranted(),
        getHasSeenSensitiveRedaction(),
        isBatteryOptimizationIgnored(),
        getMediaVolumePercent().then((pct) => ({
          percent: pct,
          isFixed: false,
          dndBlocked: false,
        })),
        checkTtsLanguageAvailable(settingsRef.current.language),
        getRecentNotificationsDiagnostic(),
      ]);
    setAndroidListenerStatus(status);
    setIsListenerBound(bound);
    setSmsPermissionGranted(smsOk);
    setSensitiveRedactedSeen(redacted);
    setBatteryOptimizedOff(batteryOff);
    setMediaVolumePercent(maxRes.percent);
    setVolumeDndBlocked(maxRes.dndBlocked);
    setTtsLanguageAvailable(langAvail);
    setRecentNotificationsLog(diagLog);

    if (status === 'authorized' && !bound) {
      await requestAndroidListenerRebind();
    }

    const pending = await drainPendingNativeTransactions();
    for (const item of pending) {
      const tx: PaymentTransaction = {
        id: `native_${item.utr}_${item.createdAt}`,
        merchantId: merchantRef.current.merchantId,
        amount: item.amount,
        currency: 'INR',
        payerName: item.payerName || 'Customer',
        payerVpa: item.payerVpa || '',
        appName: item.appName || 'UPI',
        source: item.source || 'android-listener',
        utr: item.utr,
        status: 'SUCCESS',
        rawText: item.rawText,
        createdAt: new Date(item.createdAt || Date.now()).toISOString(),
      };
      await handleIncomingTransaction(tx, false);
      if (item.source !== 'cloud-sync') {
        await queueAndroidIngest(tx);
      }
    }
  }, [handleIncomingTransaction, queueAndroidIngest]);

  // Android Native Notification Listener + Foreground Service lifecycle
  useEffect(() => {
    if (!hydrated) return;
    let serviceSetupCancelled = false;
    void refreshAndroidDiagnostics();
    const effectivePackages = settings.universalListenAllApps
      ? []
      : settings.watchedPackages;
    const resolvedQrPackages =
      merchant.qrAllowedPackages && merchant.qrAllowedPackages.length > 0
        ? merchant.qrAllowedPackages
        : inferQrProviderFromVpa(merchant.vpa).packages;

    const effectiveSoundboxActive =
      settings.isSoundboxActive && subscriptionSnapshot.status !== 'expired';

    void (async () => {
      await Promise.all([
        syncSoundboxActiveToNative(effectiveSoundboxActive),
        syncAutoMaxVolumeToNative(settings.autoMaxVolume),
        syncUniversalListenToNative(settings.universalListenAllApps),
        syncWatchedPackagesToNative(effectivePackages),
        syncAddedQrConfigToNative({
          onlyAddedQr: settings.onlyAddedQrAlerts,
          vpa: merchant.vpa,
          businessName: merchant.businessName,
          accountLast4: merchant.linkedAccountLast4,
          allowedPackages: resolvedQrPackages,
        }),
        syncVoiceLanguageToNative(settings.language),
        syncVoiceNameToNative(settings.voiceIdentifier),
        syncAudioPrefsToNative({
          rate: settings.speechRate,
          pitch: settings.speechPitch,
          playChime: settings.playChime,
          announceAppName: settings.announceAppName,
          announcePayerName: settings.announcePayerName,
        }),
        syncBackendConfigToNative({
          backendUrl: settings.backendUrl,
          merchantId: merchant.merchantId,
          authToken: authSession.token,
          deviceRole: settings.deviceRole,
          deviceName: settings.deviceName,
          deviceId: authSession.deviceId,
        }),
      ]);

      if (serviceSetupCancelled || !isNativeAndroidListenerAvailable()) return;

      if (
        effectiveSoundboxActive &&
        settings.foregroundServiceEnabled &&
        merchant.merchantId &&
        merchant.merchantId !== 'demo-merchant' &&
        !merchant.merchantId.startsWith('local_')
      ) {
        const started = await startAndroidForegroundService(
          merchant.businessName || 'BOL PAISA'
        );
        setNativeServiceFailed(!started);
      } else {
        setNativeServiceFailed(false);
        await stopAndroidForegroundService();
      }
    })();

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshAndroidDiagnostics();
        void refreshFromServer();
        setResolveRetryTick((prev) => prev + 1);
      }
    });

    const stopSub = subscribeToForegroundStopped(() => {
      void updateSettings({ isSoundboxActive: false });
    });

    const volSub = subscribeToVolumeChanged((pct) => {
      setMediaVolumePercent(pct);
    });

    if (!settings.androidListenerEnabled || settings.deviceRole === 'cashier') {
      return () => {
        serviceSetupCancelled = true;
        appSub.remove();
        stopSub();
        volSub();
      };
    }

    const unsub = subscribeToAndroidUpiNotifications(
      effectivePackages,
      (parsed, alreadyAnnounced, packageName, nativeUploading) => {
        if (settingsRef.current.onlyAddedQrAlerts) {
          const qrMatch = matchesAddedQrFilter({
            packageName,
            rawText: parsed.rawText,
            addedQrVpa: merchantRef.current.vpa,
            allowedPackages: merchantRef.current.qrAllowedPackages,
            linkedAccountLast4: merchantRef.current.linkedAccountLast4,
          });
          if (!qrMatch.matched) {
            void refreshDiagnosticLog();
            return;
          }
        }
        const tx: PaymentTransaction = {
          id: `ntf_${parsed.utr || Date.now()}`,
          merchantId: merchantRef.current.merchantId,
          amount: parsed.amount,
          currency: 'INR',
          payerName: parsed.payerName,
          payerVpa: parsed.payerVpa,
          appName: parsed.appName,
          source: 'android-listener',
          utr: parsed.utr,
          status: 'SUCCESS',
          rawText: parsed.rawText,
          createdAt: new Date().toISOString(),
        };
        void handleIncomingTransaction(tx, true, alreadyAnnounced);
        if (!nativeUploading || authRef.current.token) {
          void queueAndroidIngest(tx);
        }
        void refreshDiagnosticLog();
      }
    );

    return () => {
      serviceSetupCancelled = true;
      appSub.remove();
      stopSub();
      volSub();
      unsub();
    };
  }, [
    hydrated,
    settings.androidListenerEnabled,
    settings.universalListenAllApps,
    settings.onlyAddedQrAlerts,
    settings.foregroundServiceEnabled,
    settings.isSoundboxActive,
    subscriptionSnapshot.status,
    settings.autoMaxVolume,
    settings.watchedPackages,
    settings.language,
    settings.speechRate,
    settings.speechPitch,
    settings.playChime,
    settings.announceAppName,
    settings.announcePayerName,
    settings.backendUrl,
    settings.deviceRole,
    merchant.merchantId,
    merchant.businessName,
    merchant.vpa,
    merchant.linkedAccountLast4,
    merchant.qrAllowedPackages,
    settings.deviceName,
    authSession.token,
    authSession.deviceId,
    refreshAndroidDiagnostics,
    refreshDiagnosticLog,
    handleIncomingTransaction,
    queueAndroidIngest,
    updateSettings,
  ]);

  // Auto-resolve shared QR channel on launch & schedule backoff retries when offline or waking Render
  const autoResolvedVpaRef = useRef<string>('');
  useEffect(() => {
    if (!hydrated || settings.deviceRole !== 'owner') return;
    const vpa = (merchant.vpa || '').trim().toLowerCase();
    if (!vpa.includes('@')) return;
    if (pinBlockedVpaRef.current === vpa) return;

    const needsResolve =
      !merchant.merchantId ||
      merchant.merchantId === 'demo-merchant' ||
      merchant.merchantId.startsWith('local_') ||
      !authSession.token;
    if (!needsResolve) {
      autoResolveAttemptRef.current = 0;
      return;
    }
    const sig = `${merchant.merchantId}|${vpa}|${settings.backendUrl}|${resolveRetryTick}`;
    if (autoResolvedVpaRef.current === sig) return;
    autoResolvedVpaRef.current = sig;

    if (autoResolveRetryTimerRef.current) {
      clearTimeout(autoResolveRetryTimerRef.current);
      autoResolveRetryTimerRef.current = null;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await resolveQrChannelSerialized(
          settingsRef.current.backendUrl,
          {
            vpa: merchant.vpa,
            businessName: merchant.businessName,
            merchantCode: merchant.merchantCode,
            language: merchant.language,
            rawQrUri: merchant.rawQrUri,
            linkedAccountLast4: merchant.linkedAccountLast4,
            qrAllowedPackages: merchant.qrAllowedPackages,
            deviceName: settingsRef.current.deviceName,
            deviceId: authRef.current.deviceId || undefined,
          },
          authRef.current.token
        );
        if (cancelled) return;
        autoResolveAttemptRef.current = 0;
        pinBlockedVpaRef.current = '';
        await persistAuth({ token: res.token, deviceId: res.device.deviceId });
        const merged: MerchantProfile = {
          ...res.merchant,
          ...(merchantRef.current.rawQrUri ? { rawQrUri: merchantRef.current.rawQrUri } : {}),
          ...(merchantRef.current.linkedAccountLast4 !== undefined
            ? { linkedAccountLast4: merchantRef.current.linkedAccountLast4 }
            : {}),
          ...(merchantRef.current.qrAllowedPackages !== undefined
            ? { qrAllowedPackages: merchantRef.current.qrAllowedPackages }
            : {}),
        };
        setMerchant(merged);
        setSyncError(null);
        await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(merged));
        await updateSettings({ deviceRole: 'owner' });
        await flushPendingIngest();
      } catch (err: any) {
        if (cancelled) return;
        if (err instanceof QrPinRequiredError) {
          pinBlockedVpaRef.current = vpa;
          setSyncError(
            `Owner PIN required to sync ${merchant.vpa}. Open QR -> Edit / Scan and enter Owner PIN.`
          );
          return;
        }
        autoResolveAttemptRef.current += 1;
        const attemptNum = autoResolveAttemptRef.current;
        const delayMs = Math.min(45000, 8000 * Math.pow(1.6, Math.min(attemptNum - 1, 3)));
        setSyncError(
          `${err?.message || 'Cloud sync unavailable'} — retrying multi-device sync automatically.`
        );
        autoResolveRetryTimerRef.current = setTimeout(() => {
          setResolveRetryTick((prev) => prev + 1);
        }, delayMs);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    hydrated,
    settings.deviceRole,
    merchant.merchantId,
    merchant.vpa,
    merchant.businessName,
    merchant.merchantCode,
    merchant.language,
    merchant.rawQrUri,
    merchant.linkedAccountLast4,
    merchant.qrAllowedPackages,
    settings.backendUrl,
    authSession.token,
    resolveRetryTick,
    persistAuth,
    updateSettings,
    flushPendingIngest,
    resolveQrChannelSerialized,
  ]);

  const saveMerchantProfile = useCallback(
    async (
      updates: Partial<MerchantProfile> & { regeneratePairingCode?: boolean; ownerPin?: string }
    ) => {
      const prevMerchantSnapshot = merchantRef.current;
      const prevMerchantId = prevMerchantSnapshot.merchantId;
      const prevAuthSnapshot = authRef.current;
      const cleanNewVpa = (updates.vpa ?? prevMerchantSnapshot.vpa).trim();
      pinBlockedVpaRef.current = '';
      const vpaChanged = Boolean(
        updates.vpa &&
        updates.vpa.trim().toLowerCase() !== prevMerchantSnapshot.vpa.trim().toLowerCase()
      );
      const localMerchantId =
        vpaChanged || !prevMerchantSnapshot.merchantId || prevMerchantSnapshot.merchantId === 'demo-merchant'
          ? `local_${cleanNewVpa.toLowerCase()}`
          : prevMerchantSnapshot.merchantId;

      const localNext: MerchantProfile = {
        ...prevMerchantSnapshot,
        ...updates,
        merchantId: localMerchantId,
        vpa: cleanNewVpa,
        rawQrUri:
          updates.rawQrUri !== undefined
            ? updates.rawQrUri
            : vpaChanged
              ? undefined
              : prevMerchantSnapshot.rawQrUri,
        qrAllowedPackages:
          updates.qrAllowedPackages !== undefined
            ? updates.qrAllowedPackages
            : vpaChanged
              ? undefined
              : prevMerchantSnapshot.qrAllowedPackages,
        linkedAccountLast4:
          updates.linkedAccountLast4 !== undefined
            ? updates.linkedAccountLast4.replace(/\D/g, '').slice(-4)
            : prevMerchantSnapshot.linkedAccountLast4,
      };
      setMerchant(localNext);
      AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(localNext)).catch(() => { });

      if (vpaChanged) {
        hasLoadedInitialServerRef.current = false;
        seenKeysRef.current.clear();
        setTransactions([]);
        setConnectedDevices([]);
        setRegisteredDevices([]);
        await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => { });
        await persistAuth({ token: null, deviceId: prevAuthSnapshot.deviceId });
      }

      const shouldResolveByQr =
        localNext.vpa.includes('@') &&
        (vpaChanged ||
          !localNext.merchantId ||
          localNext.merchantId === 'demo-merchant' ||
          localNext.merchantId.startsWith('local_') ||
          Boolean(updates.ownerPin) ||
          !authRef.current.token);

      if (shouldResolveByQr && !updates.regeneratePairingCode) {
        try {
          const resolved = await resolveQrChannelSerialized(
            settingsRef.current.backendUrl,
            {
              vpa: localNext.vpa,
              businessName: localNext.businessName,
              merchantCode: localNext.merchantCode,
              language: localNext.language,
              ownerPin: updates.ownerPin,
              pairingCode: updates.pairingCode,
              rawQrUri: updates.rawQrUri ?? localNext.rawQrUri,
              linkedAccountLast4:
                updates.linkedAccountLast4 !== undefined
                  ? localNext.linkedAccountLast4
                  : undefined,
              qrAllowedPackages:
                updates.qrAllowedPackages !== undefined
                  ? localNext.qrAllowedPackages
                  : undefined,
              deviceName: settingsRef.current.deviceName,
              deviceId: prevAuthSnapshot.deviceId || undefined,
              updateMetadata: Boolean(
                updates.businessName ||
                updates.language ||
                updates.ownerPin ||
                updates.pairingCode ||
                updates.rawQrUri !== undefined ||
                updates.linkedAccountLast4 !== undefined ||
                updates.qrAllowedPackages !== undefined
              ),
            },
            vpaChanged ? null : prevAuthSnapshot.token
          );
          await persistAuth({ token: resolved.token, deviceId: resolved.device.deviceId });
          await updateSettings({ deviceRole: 'owner' });

          const mergedMerchant: MerchantProfile = {
            ...resolved.merchant,
            ...(localNext.rawQrUri ? { rawQrUri: localNext.rawQrUri } : {}),
            ...(localNext.linkedAccountLast4 !== undefined
              ? { linkedAccountLast4: localNext.linkedAccountLast4 }
              : {}),
            ...(localNext.qrAllowedPackages !== undefined
              ? { qrAllowedPackages: localNext.qrAllowedPackages }
              : {}),
          };
          setMerchant(mergedMerchant);
          setSyncError(null);
          await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant));
          if (mergedMerchant.merchantId !== prevMerchantId) {
            hasLoadedInitialServerRef.current = false;
            seenKeysRef.current.clear();
            setTransactions([]);
            await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => { });
          }
          await flushPendingIngest();
          return;
        } catch (err: any) {
          if (err instanceof QrPinRequiredError) {
            setMerchant(prevMerchantSnapshot);
            await persistAuth(prevAuthSnapshot);
            AsyncStorage.setItem(
              STORAGE_MERCHANT_KEY,
              JSON.stringify(prevMerchantSnapshot)
            ).catch(() => { });
            throw err;
          }
          if (updates.pairingCode && (err?.status === 400 || err?.status === 409)) {
            setMerchant(prevMerchantSnapshot);
            AsyncStorage.setItem(
              STORAGE_MERCHANT_KEY,
              JSON.stringify(prevMerchantSnapshot)
            ).catch(() => { });
            throw err;
          }
          setSyncError(
            `${err?.message || 'Cloud sync unavailable'} — saved locally, retrying multi-device sync.`
          );
          setResolveRetryTick((prev) => prev + 1);
          return;
        }
      }

      try {
        const serverMerchant = await updateMerchantOnServer(
          settingsRef.current.backendUrl,
          {
            merchantId: localNext.merchantId,
            businessName: localNext.businessName,
            vpa: localNext.vpa,
            merchantCode: localNext.merchantCode,
            language: localNext.language,
            regeneratePairingCode: updates.regeneratePairingCode,
            pairingCode: updates.pairingCode,
            rawQrUri: updates.rawQrUri,
            linkedAccountLast4: updates.linkedAccountLast4,
            qrAllowedPackages: updates.qrAllowedPackages,
            ownerPin: updates.ownerPin,
          },
          authRef.current.token
        );
        const mergedMerchant: MerchantProfile = {
          ...serverMerchant,
          ...(localNext.rawQrUri ? { rawQrUri: localNext.rawQrUri } : {}),
          ...(localNext.linkedAccountLast4 !== undefined
            ? { linkedAccountLast4: localNext.linkedAccountLast4 }
            : {}),
          ...(localNext.qrAllowedPackages !== undefined
            ? { qrAllowedPackages: localNext.qrAllowedPackages }
            : {}),
        };
        setMerchant(mergedMerchant);
        setSyncError(null);
        AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => { });
      } catch (err: any) {
        if (updates.pairingCode || updates.regeneratePairingCode || updates.ownerPin) {
          setMerchant(prevMerchantSnapshot);
          AsyncStorage.setItem(
            STORAGE_MERCHANT_KEY,
            JSON.stringify(prevMerchantSnapshot)
          ).catch(() => { });
          throw err;
        }
        setSyncError(`${err?.message || 'Offline'} — QR settings saved locally.`);
      }
    },
    [persistAuth, updateSettings, flushPendingIngest, resolveQrChannelSerialized]
  );

  const signInWithQr = useCallback(
    async (input: {
      businessName: string;
      vpa: string;
      merchantCode?: string;
      rawQrUri?: string;
      linkedAccountLast4?: string;
      qrAllowedPackages?: string[];
      ownerPin?: string;
      language?: VoiceLanguageCode;
    }) => {
      const cleanVpa = input.vpa.trim();
      const derivedName = input.businessName.trim() || cleanVpa.split('@')[0] || 'Merchant';
      await saveMerchantProfile({
        businessName: derivedName,
        vpa: cleanVpa,
        merchantCode: input.merchantCode?.trim() || '',
        rawQrUri: input.rawQrUri,
        linkedAccountLast4: input.linkedAccountLast4,
        qrAllowedPackages: input.qrAllowedPackages,
        ownerPin: input.ownerPin,
        language: input.language || settingsRef.current.language,
      });
      await updateSettings({
        hasSeenPreOnboarding: true,
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        onlyAddedQrAlerts: settingsRef.current.onlyAddedQrAlerts ?? true,
        deviceRole: 'owner',
        ...(settingsRef.current.subscription
          ? {}
          : { subscription: buildDefaultSubscription(new Date()) }),
      });
    },
    [saveMerchantProfile, updateSettings]
  );

  const signOut = useCallback(async () => {
    soundboxAudio.stopAll();
    if (isNativeAndroidListenerAvailable()) {
      await stopAndroidForegroundService();
      await syncSoundboxActiveToNative(false);
      await syncBackendConfigToNative({
        backendUrl: settingsRef.current.backendUrl,
        merchantId: '',
        authToken: '',
        deviceRole: 'owner',
        deviceName: settingsRef.current.deviceName,
        deviceId: '',
      });
      await syncAddedQrConfigToNative({
        onlyAddedQr: true,
        vpa: '',
        businessName: '',
        accountLast4: '',
        allowedPackages: [],
      });
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    autoResolvedVpaRef.current = '';
    autoResolveAttemptRef.current = 0;
    pinBlockedVpaRef.current = '';
    hasLoadedInitialServerRef.current = false;
    if (autoResolveRetryTimerRef.current) {
      clearTimeout(autoResolveRetryTimerRef.current);
      autoResolveRetryTimerRef.current = null;
    }
    seenKeysRef.current.clear();
    recentTxSignaturesRef.current = [];
    transactionsRef.current = [];
    pendingIngestRef.current = [];
    setPendingSyncCount(0);
    setSocketState('disconnected');
    setConnectedDevices([]);
    setRegisteredDevices([]);
    setTransactions([]);
    setNextCursor(null);
    setLatestArrival(null);
    setLastSpokenText('');
    setSyncError(null);
    setSavedQrs([]);
    setMerchant(EMPTY_MERCHANT);
    await persistAuth({ token: null, deviceId: null });
    await Promise.all([
      AsyncStorage.removeItem(STORAGE_MERCHANT_KEY),
      AsyncStorage.removeItem(STORAGE_AUTH_KEY),
      AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY),
      AsyncStorage.removeItem(STORAGE_PENDING_INGEST_KEY),
      AsyncStorage.removeItem('@soundbox/saved_qrs_v1'),
    ]).catch(() => { });
    await updateSettings({
      hasCompletedOnboarding: false,
      isSoundboxActive: false,
      deviceRole: 'owner',
    });
  }, [persistAuth, updateSettings]);

  const applyAuthenticatedSession = useCallback(
    async (
      session: { merchant: MerchantProfile; device: RegisteredDevice; token: string },
      role: 'owner' | 'cashier',
      preferredLanguage?: VoiceLanguageCode
    ) => {
      autoResolvedVpaRef.current = '';
      autoResolveAttemptRef.current = 0;
      pinBlockedVpaRef.current = '';
      hasLoadedInitialServerRef.current = false;
      setSyncError(null);
      setNativeServiceFailed(false);

      const nextAuth: AuthSessionState = {
        token: session.token,
        deviceId: session.device.deviceId,
      };
      authRef.current = nextAuth;
      await persistAuth(nextAuth);

      seenKeysRef.current.clear();
      recentTxSignaturesRef.current = [];
      transactionsRef.current = [];
      setTransactions([]);
      await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => { });

      merchantRef.current = session.merchant;
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));

      const nextLang = preferredLanguage || session.merchant.language || settingsRef.current.language;
      const ensuredSub =
        settingsRef.current.subscription || buildDefaultSubscription(new Date());
      settingsRef.current = {
        ...settingsRef.current,
        deviceRole: role,
        language: nextLang,
        hasSeenPreOnboarding: true,
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        onlyAddedQrAlerts: settingsRef.current.onlyAddedQrAlerts ?? true,
        subscription: ensuredSub,
      };
      await updateSettings({
        deviceRole: role,
        language: nextLang,
        hasSeenPreOnboarding: true,
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        onlyAddedQrAlerts: settingsRef.current.onlyAddedQrAlerts ?? true,
        subscription: ensuredSub,
      });

      setIsSyncingInitial(true);
      await refreshFromServer();
      return session.merchant;
    },
    [persistAuth, updateSettings, refreshFromServer]
  );

  const checkMobileAvailable = useCallback(async (phone: string) => {
    await checkAdminMobileOnServer(settingsRef.current.backendUrl, phone);
  }, []);

  const registerAdminAccount = useCallback(
    async (input: {
      name: string;
      phone: string;
      password: string;
      language: VoiceLanguageCode;
      vpa: string;
      rawQrUri?: string;
      merchantCode?: string;
    }) => {
      const installationId = await ensureInstallationId();
      const session = await registerAdminOnServer(settingsRef.current.backendUrl, {
        name: input.name,
        phone: input.phone,
        password: input.password,
        language: input.language,
        vpa: input.vpa,
        rawQrUri: input.rawQrUri,
        merchantCode: input.merchantCode,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
        installationId,
      });
      return applyAuthenticatedSession(session, 'owner', input.language);
    },
    [applyAuthenticatedSession, ensureInstallationId]
  );

  const loginAdmin = useCallback(
    async (phone: string, password: string) => {
      const installationId = await ensureInstallationId();
      const session = await loginAdminOnServer(settingsRef.current.backendUrl, {
        phone,
        password,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
        installationId,
      });
      return applyAuthenticatedSession(session, 'owner', session.merchant.language);
    },
    [applyAuthenticatedSession, ensureInstallationId]
  );

  const requestAdminPasswordReset = useCallback(async (phone: string) => {
    return requestAdminPasswordResetOnServer(settingsRef.current.backendUrl, phone);
  }, []);

  const resetAdminPassword = useCallback(
    async (input: { phone: string; newPassword: string; otp?: string; vpa?: string }) => {
      const installationId = await ensureInstallationId();
      const session = await resetAdminPasswordOnServer(settingsRef.current.backendUrl, {
        phone: input.phone,
        newPassword: input.newPassword,
        otp: input.otp,
        vpa: input.vpa,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
        installationId,
      });
      return applyAuthenticatedSession(session, 'owner', session.merchant.language);
    },
    [applyAuthenticatedSession, ensureInstallationId]
  );

  const pairWithMerchantCode = useCallback(
    async (code: string) => {
      const installationId = await ensureInstallationId();
      const session = await pairByCodeOnServer(
        settingsRef.current.backendUrl,
        code,
        settingsRef.current.deviceName,
        authRef.current.deviceId || undefined,
        installationId
      );
      return applyAuthenticatedSession(session, 'cashier');
    },
    [applyAuthenticatedSession, ensureInstallationId]
  );

  const pairWithMerchantMobile = useCallback(
    async (mobileNumber: string) => {
      const installationId = await ensureInstallationId();
      const session = await pairByMobileOnServer(
        settingsRef.current.backendUrl,
        mobileNumber,
        settingsRef.current.deviceName,
        authRef.current.deviceId || undefined,
        installationId
      );
      return applyAuthenticatedSession(session, 'cashier');
    },
    [applyAuthenticatedSession, ensureInstallationId]
  );

  const pairCashier = useCallback(
    async (input: { mobileNumber: string; pairingCode: string }) => {
      const installationId = await ensureInstallationId();
      const session = await pairCashierOnServer(settingsRef.current.backendUrl, {
        mobileNumber: input.mobileNumber,
        pairingCode: input.pairingCode,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
        installationId,
      });
      return applyAuthenticatedSession(session, 'cashier');
    },
    [applyAuthenticatedSession, ensureInstallationId]
  );

  const revokeRegisteredDevice = useCallback(
    async (deviceId: string) => {
      await revokeDeviceOnServer(
        settingsRef.current.backendUrl,
        merchantRef.current.merchantId,
        deviceId,
        authRef.current.token
      );
      await refreshFromServer();
    },
    [refreshFromServer]
  );

  const simulatePayment = useCallback(
    async (amount: number, appName = 'UPI', payerName = 'Customer') => {
      try {
        await triggerSimulatedPayment(
          settingsRef.current.backendUrl,
          {
            merchantId: merchantRef.current.merchantId,
            amount,
            appName,
            payerName,
          },
          authRef.current.token
        );
      } catch {
        const localTx: PaymentTransaction = {
          id: `local_${Date.now()}`,
          merchantId: merchantRef.current.merchantId,
          amount,
          currency: 'INR',
          payerName,
          appName,
          source: 'simulator',
          utr: `LOC${Date.now().toString().slice(-9)}`,
          status: 'SUCCESS',
          createdAt: new Date().toISOString(),
        };
        await handleIncomingTransaction(localTx, true);
      }
    },
    [handleIncomingTransaction]
  );

  const replayTransactionVoice = useCallback((tx: PaymentTransaction) => {
    const spoken = soundboxAudio.announceTransaction(tx, settingsRef.current, true);
    if (spoken) setLastSpokenText(spoken);
  }, []);

  const stopVoiceAlerts = useCallback(() => {
    soundboxAudio.stopAll();
    showToast('Voice playback stopped', 'info');
  }, [showToast]);

  const playChimeTest = useCallback(async () => {
    await soundboxAudio.playChimeOnly();
  }, []);

  const testSampleAnnouncement = useCallback(() => {
    const spoken = soundboxAudio.announceTransaction(
      { amount: 500, appName: 'PhonePe', payerName: 'Customer' },
      settingsRef.current,
      true
    );
    if (spoken) setLastSpokenText(spoken);
  }, []);

  const testCashierRing = useCallback(async () => {
    if (!merchantRef.current.merchantId || !authRef.current.token) {
      throw new Error('Sign in as Admin first');
    }
    return sendTestCashierRingOnServer(
      settingsRef.current.backendUrl,
      merchantRef.current.merchantId,
      authRef.current.token
    );
  }, []);

  const retryPendingSync = useCallback(async () => {
    await flushPendingIngest();
    if (pendingIngestRef.current.length === 0) {
      await refreshFromServer();
      showToast(
        lastSyncErrorRef.current
          ? lastSyncErrorRef.current
          : 'All pending payments synced to cloud',
        lastSyncErrorRef.current ? 'info' : 'success'
      );
    } else {
      showToast(
        lastSyncErrorRef.current ||
          `${pendingIngestRef.current.length} payment(s) still waiting for network`,
        'error'
      );
    }
  }, [flushPendingIngest, refreshFromServer, showToast]);

  const ingestLocalNotificationTest = useCallback(
    (input: { packageName?: string; title?: string; body?: string }) => {
      const parsed = parseUpiNotification(input);
      if (!parsed.isPaymentCredit) {
        return { accepted: false, reason: parsed.reason };
      }
      if (settingsRef.current.onlyAddedQrAlerts) {
        const qrMatch = matchesAddedQrFilter({
          packageName: input.packageName,
          rawText: parsed.rawText,
          addedQrVpa: merchantRef.current.vpa,
          allowedPackages: merchantRef.current.qrAllowedPackages,
          linkedAccountLast4: merchantRef.current.linkedAccountLast4,
        });
        if (!qrMatch.matched) {
          return {
            accepted: false,
            reason: `Ignored (Other QR): ${qrMatch.reason || 'Does not match Added QR'}`,
          };
        }
      }
      const tx: PaymentTransaction = {
        id: `test_ntf_${Date.now()}`,
        merchantId: merchantRef.current.merchantId,
        amount: parsed.amount,
        currency: 'INR',
        payerName: parsed.payerName,
        payerVpa: parsed.payerVpa,
        appName: parsed.appName,
        source: 'android-listener',
        utr: parsed.utr,
        status: 'SUCCESS',
        rawText: parsed.rawText,
        createdAt: new Date().toISOString(),
      };
      void handleIncomingTransaction(tx, true);
      void queueAndroidIngest(tx);
      return { accepted: true, transaction: tx };
    },
    [handleIncomingTransaction, queueAndroidIngest]
  );

  const openAndroidNotificationSettings = useCallback(async () => {
    await requestAndroidNotificationAccess();
  }, []);

  const openAppInfoSettings = useCallback(async () => {
    await openAndroidAppInfoSettings();
  }, []);

  const requestSmsBackupAccess = useCallback(async () => {
    const ok = await requestAndroidSmsPermission();
    setSmsPermissionGranted(ok);
    if (!ok) {
      showToast(
        'If blocked on APK install: open App Info -> 3 dots -> Allow restricted settings, then retry.',
        'info'
      );
    } else {
      showToast('Direct Bank SMS backup enabled', 'success');
    }
    return ok;
  }, [showToast]);

  const rebindAndroidListener = useCallback(async () => {
    await requestAndroidListenerRebind();
    setTimeout(() => void refreshAndroidDiagnostics(), 600);
  }, [refreshAndroidDiagnostics]);

  const requestBatteryWhitelist = useCallback(async () => {
    await requestIgnoreBatteryOptimization();
  }, []);

  const maximizeVolumeNow = useCallback(async () => {
    const res = await ensureMaxMediaVolume(true);
    setMediaVolumePercent(res.percent);
    setVolumeDndBlocked(res.dndBlocked);
    if (res.dndBlocked) {
      showToast('Do Not Disturb blocked volume change. Tap Allow DND.', 'info');
    } else if (res.percent >= 95) {
      showToast('Volume set to 100%', 'success');
    }
  }, [showToast]);

  const openDndPolicyAccess = useCallback(async () => {
    await openDndPolicySettings();
  }, []);

  const openTtsVoiceInstall = useCallback(async () => {
    await openTtsVoiceInstallSettings();
  }, []);

  const summary = useMemo(() => computeSummary(transactions), [transactions]);

  // Hydrate saved QRs & keep active merchant QR synced in savedQrs
  useEffect(() => {
    AsyncStorage.getItem('@soundbox/saved_qrs_v1')
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setSavedQrs(parsed);
        }
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const cleanVpa = (merchant.vpa || '').trim().toLowerCase();
    if (!cleanVpa || !cleanVpa.includes('@')) return;

    setSavedQrs((prev) => {
      const idx = prev.findIndex((q) => q.vpa.trim().toLowerCase() === cleanVpa);
      let next: SavedShopQr[];
      if (idx >= 0) {
        const existing = prev[idx];
        if (
          existing.businessName === (merchant.businessName || 'Shop QR') &&
          existing.rawQrUri === merchant.rawQrUri &&
          existing.merchantCode === merchant.merchantCode
        ) {
          return prev;
        }
        next = [...prev];
        next[idx] = {
          ...existing,
          businessName: merchant.businessName || existing.businessName,
          rawQrUri: merchant.rawQrUri ?? existing.rawQrUri,
          merchantCode: merchant.merchantCode ?? existing.merchantCode,
        };
      } else {
        next = [
          {
            id: `qr_${Date.now()}`,
            vpa: merchant.vpa.trim(),
            businessName: merchant.businessName || 'Shop QR',
            merchantCode: merchant.merchantCode || '',
            rawQrUri: merchant.rawQrUri,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ];
      }
      AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(next)).catch(() => { });
      return next;
    });
  }, [hydrated, merchant.vpa, merchant.businessName, merchant.rawQrUri, merchant.merchantCode]);

  const addSavedQr = useCallback(
    async (input: {
      vpa: string;
      businessName: string;
      merchantCode?: string;
      rawQrUri?: string;
      ownerPin?: string;
    }) => {
      await saveMerchantProfile({
        vpa: input.vpa,
        businessName: input.businessName,
        merchantCode: input.merchantCode || '',
        rawQrUri: input.rawQrUri,
        ownerPin: input.ownerPin,
      });
    },
    [saveMerchantProfile]
  );

  const switchActiveQr = useCallback(
    async (qrId: string) => {
      const target = savedQrs.find((q) => q.id === qrId);
      if (!target) return;
      await saveMerchantProfile({
        vpa: target.vpa,
        businessName: target.businessName,
        merchantCode: target.merchantCode || '',
        rawQrUri: target.rawQrUri,
      });
    },
    [savedQrs, saveMerchantProfile]
  );

  const removeSavedQr = useCallback(
    async (qrId: string) => {
      setSavedQrs((prev) => {
        const next = prev.filter((q) => q.id !== qrId);
        AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(next)).catch(() => { });
        return next;
      });
    },
    []
  );
  const isSignedIn = Boolean(
    hydrated && merchant.vpa && merchant.vpa.includes('@') && merchant.merchantId
  );

  const value: SoundboxContextValue = {
    hydrated,
    isSignedIn,
    isSyncingInitial,
    theme,
    isDark,
    merchant,
    settings,
    authSession,
    transactions,
    nextCursor,
    summary,
    connectedDevices,
    registeredDevices,
    socketState,
    androidListenerStatus,
    isListenerBound,
    smsPermissionGranted,
    sensitiveRedactedSeen,
    recentNotificationsLog,
    ttsLanguageAvailable,
    batteryOptimizedOff,
    mediaVolumePercent,
    volumeDndBlocked,
    pendingSyncCount,
    isSpeaking,
    speakingQueueCount,
    latestArrival,
    dismissLatestArrival: () => setLatestArrival(null),
    toast,
    showToast,
    lastSpokenText,
    syncError,
    subscriptionSnapshot,
    razorpayNativeAvailable,
    razorpayConfiguredOnServer,
    startTrialSubscription,
    updateSubscriptionPreferences,
    checkoutWithRazorpay,
    upgradeSubscriptionPlan,
    changeSubscriptionAutopayApp,
    toggleSubscriptionReminder,
    cancelSubscriptionAutopay,
    resumeSubscriptionAutopay,
    updateSettings,
    saveMerchantProfile,
    savedQrs,
    addSavedQr,
    switchActiveQr,
    removeSavedQr,
    signInWithQr,
    checkMobileAvailable,
    registerAdminAccount,
    loginAdmin,
    requestAdminPasswordReset,
    resetAdminPassword,
    signOut,
    authenticateOwner,
    requestOwnerOtp,
    verifyOwnerOtp,
    pairWithMerchantCode,
    pairWithMerchantMobile,
    pairCashier,
    revokeRegisteredDevice,
    refreshFromServer,
    loadMoreTransactions,
    syncReportHistory,
    exportCsvReport,
    simulatePayment,
    replayTransactionVoice,
    stopVoiceAlerts,
    playChimeTest,
    testSampleAnnouncement,
    testCashierRing,
    retryPendingSync,
    ingestLocalNotificationTest,
    refreshAndroidDiagnostics,
    refreshDiagnosticLog,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    requestSmsBackupAccess,
    rebindAndroidListener,
    requestBatteryWhitelist,
    maximizeVolumeNow,
    openDndPolicyAccess,
    openTtsVoiceInstall,
  };

  return <SoundboxContext.Provider value={value}>{children}</SoundboxContext.Provider>;
}

export function useSoundbox() {
  const ctx = useContext(SoundboxContext);
  if (!ctx) {
    throw new Error('useSoundbox must be used inside SoundboxProvider');
  }
  return ctx;
}
