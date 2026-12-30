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
  SUBSCRIPTION_TRIAL_ENABLED,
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
  QrRouteTarget,
  WATCHED_UPI_APPS,
  dedupeTransactionsList,
  isNearDuplicatePayment,
  matchPaymentToSavedQr,
  parseUpiNotification,
  resolveSenderDisplayName,
  shouldPreferPaymentCandidate,
} from '../utils/upiParser';
import {
  DEFAULT_VOICE_MODEL_ID,
  buildAnnouncementText,
  getVoiceModelById,
  inferSystemVoiceGender,
} from '../utils/voiceTemplates';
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
  getMediaVolumePercent,
  getNativeFcmToken,
  getNativeWsState,
  getRecentNotificationsDiagnostic,
  hasNativeVoiceProfileSupport,
  isAndroidForegroundServiceRunning,
  isAndroidListenerBound,
  isBatteryOptimizationIgnored,
  isNativeAndroidListenerAvailable,
  openAndroidAppInfoSettings,
  openDndPolicySettings,
  openTtsVoiceInstallSettings,
  requestAndroidListenerRebind,
  requestAndroidNotificationAccess,
  requestIgnoreBatteryOptimization,
  startAndroidForegroundService,
  stopAndroidForegroundService,
  subscribeToAndroidUpiNotifications,
  subscribeToFcmTokenRefresh,
  subscribeToForegroundStopped,
  subscribeToNativeRemoteEvents,
  subscribeToVolumeChanged,
  syncAudioPrefsToNative,
  syncAutoMaxVolumeToNative,
  syncBackendConfigToNative,
  syncBranchNoteToNative,
  syncQrRosterToNative,
  syncSoundboxActiveToNative,
  syncUniversalListenToNative,
  syncVoiceLanguageToNative,
  syncVoiceNameToNative,
  syncVoiceProfileToNative,
  syncWatchedPackagesToNative,
  tryClaimRemotePayment,
} from '../services/androidNotificationListener';
import {
  QrPinRequiredError,
  OwnedQrSessionEntry,
  assignCashierQrOnServer,
  checkAdminMobileOnServer,
  createOwnerSession,
  createRazorpayCheckoutOnServer,
  exportTransactionsCsvFromServer,
  fetchCashierAssignmentOnServer,
  fetchCurrentSubscriptionFromServer,
  fetchMerchantAndTransactions,
  fetchOwnedQrsFromServer,
  fetchTransactionsPage,
  getDefaultBackendUrl,
  ingestAndroidTransaction,
  isStaleLocalBackendUrl,
  linkOwnedQrsOnServer,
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
  updateCashierDeviceSettingsOnServer,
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
const STORAGE_ORG_SUBSCRIPTIONS_KEY = '@soundbox/org_subscriptions_v1';
const STORAGE_OWNER_TOKENS_KEY = '@soundbox/owner_tokens_v1';

function isRealMerchantId(id?: string | null): boolean {
  const s = String(id || '').trim();
  return Boolean(s && s !== 'demo-merchant' && !s.startsWith('local_'));
}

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
  if (
    Platform.OS === 'android' &&
    (Constants.appOwnership === 'expo' ||
      String(Constants.executionEnvironment) === 'storeClient')
  ) {
    cachedNotifications = null;
    return null;
  }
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
      ml: 'ml-IN',
      pa: 'pa-IN',
      or: 'or-IN',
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
  voiceProfileId: DEFAULT_VOICE_MODEL_ID,
  voiceIdentifier: '',
  speechRate: 0.96,
  speechPitch: 1.0,
  autoMaxVolume: true,
  keepScreenAwake: true,
  backendUrl: getDefaultBackendUrl(),
  deviceName: detectDefaultDeviceName(),
  deviceRole: 'owner',
  cashierHideTotals: false,
  androidListenerEnabled: true,
  universalListenAllApps: false,
  foregroundServiceEnabled: true,
  hasSeenPreOnboarding: !SUBSCRIPTION_TRIAL_ENABLED,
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
  const header = 'id,created_at,amount,currency,app_name,payer_name,payer_vpa,utr,source,status,branch_note';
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
      t.branchNote || '',
    ]
      .map(esc)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

interface SoundboxContextValue {
  hydrated: boolean;
  isSignedIn: boolean;
  isCashierTotalsHidden: boolean;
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
    updates: Partial<MerchantProfile> & { regeneratePairingCode?: boolean; ownerPin?: string },
    options?: { preserveTransactions?: boolean }
  ) => Promise<void>;
  savedQrs: SavedShopQr[];
  addSavedQr: (input: {
    vpa: string;
    businessName: string;
    merchantCode?: string;
    rawQrUri?: string;
    linkedAccountLast4?: string;
    qrAllowedPackages?: string[];
    branchNote?: string;
    ownerPin?: string;
  }) => Promise<SavedShopQr>;
  updateSavedQrNote: (qrId: string, branchNote: string) => Promise<void>;
  switchActiveQr: (qrId: string) => Promise<void>;
  removeSavedQr: (qrId: string) => Promise<void>;
  signInWithQr: (input: {
    businessName: string;
    vpa: string;
    merchantCode?: string;
    rawQrUri?: string;
    branchNote?: string;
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
  assignCashierToQr: (
    deviceId: string,
    currentMerchantId: string,
    targetQrId: string
  ) => Promise<void>;
  setCashierHideTotals: (deviceId: string, hideTotals: boolean) => Promise<void>;
  refreshFromServer: () => Promise<void>;
  loadMoreTransactions: () => Promise<void>;
  syncReportHistory: () => Promise<void>;
  fetchTransactionsForRange: (fromIso: string, toIso?: string) => Promise<void>;
  exportCsvReport: (opts?: { appName?: string; branchNote?: string; from?: string; to?: string; search?: string }) => Promise<string>;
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
  const savedQrsRef = useRef(savedQrs);
  savedQrsRef.current = savedQrs;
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
  const merchantMutationSeqRef = useRef(0);
  const orgSubscriptionsRef = useRef<Record<string, SubscriptionState>>({});
  const ownerTokensRef = useRef<Record<string, { token: string; deviceId: string }>>({});
  const [ownerTokensTick, setOwnerTokensTick] = useState(0);
  const nextCursorsByMerchantRef = useRef<Record<string, string | null>>({});
  const refreshFromServerRef = useRef<() => Promise<void>>(async () => { });
  const ownedSyncTokenRef = useRef<string>('');
  const resolveInFlightRef = useRef<
    Map<
      string,
      Promise<{
        merchant: MerchantProfile;
        device: RegisteredDevice;
        token: string;
        created?: boolean;
        subscription?: SubscriptionState | null;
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
        const [mRaw, sRaw, tRaw, aRaw, pRaw, savedInstallId, orgSubsRaw, ownerTokensRaw] = await Promise.all([
          AsyncStorage.getItem(STORAGE_MERCHANT_KEY),
          AsyncStorage.getItem(STORAGE_SETTINGS_KEY),
          AsyncStorage.getItem(STORAGE_TRANSACTIONS_KEY),
          AsyncStorage.getItem(STORAGE_AUTH_KEY),
          AsyncStorage.getItem(STORAGE_PENDING_INGEST_KEY),
          AsyncStorage.getItem(STORAGE_INSTALLATION_ID_KEY),
          AsyncStorage.getItem(STORAGE_ORG_SUBSCRIPTIONS_KEY),
          AsyncStorage.getItem(STORAGE_OWNER_TOKENS_KEY),
        ]);
        if (ownerTokensRaw) {
          try {
            const parsedTokens = JSON.parse(ownerTokensRaw) as Record<
              string,
              { token: string; deviceId: string }
            >;
            const cleanTokens: Record<string, { token: string; deviceId: string }> = {};
            if (parsedTokens && typeof parsedTokens === 'object') {
              for (const [key, val] of Object.entries(parsedTokens)) {
                if (
                  isRealMerchantId(key) &&
                  val &&
                  typeof val.token === 'string' &&
                  val.token.trim()
                ) {
                  cleanTokens[key] = {
                    token: val.token.trim(),
                    deviceId: String(val.deviceId || '').trim(),
                  };
                }
              }
            }
            ownerTokensRef.current = cleanTokens;
          } catch {
            ownerTokensRef.current = {};
          }
        }
        if (orgSubsRaw) {
          try {
            const parsedOrgSubs = JSON.parse(orgSubsRaw) as Record<string, SubscriptionState>;
            const sanitizedMap: Record<string, SubscriptionState> = {};
            if (parsedOrgSubs && typeof parsedOrgSubs === 'object') {
              for (const [key, val] of Object.entries(parsedOrgSubs)) {
                if (
                  isRealMerchantId(key) &&
                  val &&
                  typeof val === 'object' &&
                  val.merchantId === key
                ) {
                  sanitizedMap[key] = reconcileSubscriptionState(val, new Date());
                }
              }
            }
            orgSubscriptionsRef.current = sanitizedMap;
          } catch {
            orgSubscriptionsRef.current = {};
          }
        }
        const resolvedInstallId = savedInstallId?.trim() || generateInstallationId();
        installationIdRef.current = resolvedInstallId;
        if (!savedInstallId) {
          AsyncStorage.setItem(STORAGE_INSTALLATION_ID_KEY, resolvedInstallId).catch(() => { });
        }
        let migratedFromLegacyDemo = false;
        let hydratedMerchantId = '';
        let hydratedCashierTotalsHidden = false;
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
              AsyncStorage.removeItem(STORAGE_ORG_SUBSCRIPTIONS_KEY),
            ]).catch(() => { });
            orgSubscriptionsRef.current = {};
          } else {
            const safeMerchantId = !parsedMerchant.merchantId
              ? `local_${cleanVpa}`
              : parsedMerchant.merchantId;
            hydratedMerchantId = safeMerchantId;
            setMerchant({ ...EMPTY_MERCHANT, ...parsedMerchant, merchantId: safeMerchantId });
          }
        }
        if (sRaw) {
          const parsedSettings = JSON.parse(sRaw);
          const migratedBackendUrl = isStaleLocalBackendUrl(parsedSettings.backendUrl)
            ? getDefaultBackendUrl()
            : parsedSettings.backendUrl;
          const hadOnboarding = !SUBSCRIPTION_TRIAL_ENABLED
            ? true
            : migratedFromLegacyDemo
              ? false
              : typeof parsedSettings.hasSeenPreOnboarding === 'boolean'
                ? parsedSettings.hasSeenPreOnboarding
                : Boolean(parsedSettings.hasCompletedOnboarding);
          const rawSub = parsedSettings.subscription as SubscriptionState | undefined;
          let hydratedSub: SubscriptionState | undefined;
          if (SUBSCRIPTION_TRIAL_ENABLED) {
            if (isRealMerchantId(hydratedMerchantId)) {
              if (rawSub && (!rawSub.merchantId || rawSub.merchantId === hydratedMerchantId)) {
                hydratedSub = {
                  ...reconcileSubscriptionState(rawSub, new Date()),
                  merchantId: hydratedMerchantId,
                };
              } else if (orgSubscriptionsRef.current[hydratedMerchantId]) {
                hydratedSub = reconcileSubscriptionState(
                  orgSubscriptionsRef.current[hydratedMerchantId],
                  new Date()
                );
              } else if (hadOnboarding) {
                hydratedSub = buildDefaultSubscription(
                  new Date(),
                  'paytm',
                  'autopay',
                  'any',
                  hydratedMerchantId
                );
              }
              if (hydratedSub) {
                orgSubscriptionsRef.current[hydratedMerchantId] = hydratedSub;
                AsyncStorage.setItem(
                  STORAGE_ORG_SUBSCRIPTIONS_KEY,
                  JSON.stringify(orgSubscriptionsRef.current)
                ).catch(() => { });
              }
            } else {
              if (rawSub && !isRealMerchantId(rawSub.merchantId)) {
                hydratedSub = reconcileSubscriptionState(rawSub, new Date());
              } else if (hadOnboarding) {
                hydratedSub = buildDefaultSubscription(new Date());
              }
            }
          }
          let migratedWatchedPackages: string[] | undefined = Array.isArray(parsedSettings.watchedPackages)
            ? [...parsedSettings.watchedPackages]
            : undefined;
          if (migratedWatchedPackages) {
            if (migratedWatchedPackages.includes('com.msf.kbank.mobile')) {
              for (const kPkg of [
                'com.kotak.bank.mobile',
                'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge',
              ]) {
                if (!migratedWatchedPackages.includes(kPkg)) {
                  migratedWatchedPackages.push(kPkg);
                }
              }
            }
            if (
              migratedWatchedPackages.includes('com.google.android.apps.messaging') &&
              !migratedWatchedPackages.includes('com.android.messaging')
            ) {
              migratedWatchedPackages.push('com.android.messaging');
            }
          }

          const legacyProfile = parsedSettings.voiceProfileId
            ? getVoiceModelById(parsedSettings.voiceProfileId).id
            : parsedSettings.voiceIdentifier &&
                inferSystemVoiceGender({
                  identifier: parsedSettings.voiceIdentifier,
                  name: parsedSettings.voiceIdentifier,
                }) === 'male'
              ? 'male_voice'
              : DEFAULT_VOICE_MODEL_ID;

          const hydratedTotalsLocked =
            parsedSettings.deviceRole === 'cashier' &&
            !migratedFromLegacyDemo &&
            Boolean(parsedSettings.cashierHideTotals);
          const mergedHydratedSettings: SoundboxSettings = {
            ...DEFAULT_SETTINGS,
            ...parsedSettings,
            voiceProfileId: legacyProfile,
            voiceIdentifier: '',
            ...(migratedWatchedPackages ? { watchedPackages: migratedWatchedPackages } : {}),
            universalListenAllApps: false,
            deviceName: isLegacyGenericDeviceName(parsedSettings.deviceName)
              ? detectDefaultDeviceName()
              : parsedSettings.deviceName,
            backendUrl: migratedBackendUrl,
            cashierHideTotals: hydratedTotalsLocked,
            ...(hydratedTotalsLocked ? { isSoundboxActive: true } : {}),
            hasSeenPreOnboarding: hadOnboarding,
            subscription: hydratedSub,
            ...(migratedFromLegacyDemo
              ? { hasCompletedOnboarding: false, isSoundboxActive: false }
              : {}),
          };
          hydratedCashierTotalsHidden = hydratedTotalsLocked;
          setSettings(mergedHydratedSettings);
          if (rawSub !== hydratedSub) {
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
          if (
            isRealMerchantId(hydratedMerchantId) &&
            parsedAuth?.token &&
            (!sRaw || JSON.parse(sRaw)?.deviceRole !== 'cashier')
          ) {
            ownerTokensRef.current = {
              ...ownerTokensRef.current,
              [hydratedMerchantId]: {
                token: parsedAuth.token,
                deviceId: parsedAuth.deviceId || '',
              },
            };
          }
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
          const cutoffIso = hydratedCashierTotalsHidden
            ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
            : '';
          const parsedTx = (JSON.parse(tRaw) as PaymentTransaction[])
            .filter((item) => !cutoffIso || (item?.createdAt || '') >= cutoffIso)
            .map((item) => ({
              ...item,
              payerName: resolveSenderDisplayName(item),
            }));
          transactionsRef.current = parsedTx;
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

      const activeVpaKey = (merchantRef.current.vpa || '').trim().toLowerCase();
      const isPrimaryVpa = Boolean(activeVpaKey && cleanVpaKey === activeVpaKey);
      const installId = payload.installationId || (await ensureInstallationId());
      const promise = resolveQrChannelOnServer(
        baseUrl,
        {
          ...payload,
          deviceId: payload.deviceId || (isPrimaryVpa ? authRef.current.deviceId : undefined) || undefined,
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

  const saveOwnerToken = useCallback(
    (merchantId: string, token: string, deviceId?: string | null) => {
      if (!isRealMerchantId(merchantId) || !token) return;
      const cleanToken = token.trim();
      const cleanDeviceId = String(deviceId || '').trim();
      const prev = ownerTokensRef.current[merchantId];
      if (prev && prev.token === cleanToken && prev.deviceId === cleanDeviceId) {
        return;
      }
      ownerTokensRef.current = {
        ...ownerTokensRef.current,
        [merchantId]: {
          token: cleanToken,
          deviceId: cleanDeviceId,
        },
      };
      setOwnerTokensTick((t) => t + 1);
      AsyncStorage.setItem(
        STORAGE_OWNER_TOKENS_KEY,
        JSON.stringify(ownerTokensRef.current)
      ).catch(() => { });
    },
    []
  );

  const persistAuth = useCallback(
    async (next: AuthSessionState) => {
      setAuthSession(next);
      authRef.current = next;
      await AsyncStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(next));
      const activeId = merchantRef.current.merchantId;
      if (
        settingsRef.current.deviceRole !== 'cashier' &&
        next.token &&
        isRealMerchantId(activeId)
      ) {
        saveOwnerToken(activeId, next.token, next.deviceId);
      }
    },
    [saveOwnerToken]
  );

  const ensureQrOwnerSession = useCallback(
    async (qr: SavedShopQr): Promise<{
      merchantId: string;
      token: string;
      deviceId: string;
    }> => {
      const existingId = String(qr.merchantId || '').trim();
      if (isRealMerchantId(existingId) && ownerTokensRef.current[existingId]?.token) {
        return {
          merchantId: existingId,
          token: ownerTokensRef.current[existingId].token,
          deviceId: ownerTokensRef.current[existingId].deviceId,
        };
      }
      const activeId = merchantRef.current.merchantId;
      if (
        isRealMerchantId(activeId) &&
        authRef.current.token &&
        qr.vpa.trim().toLowerCase() === (merchantRef.current.vpa || '').trim().toLowerCase()
      ) {
        saveOwnerToken(activeId, authRef.current.token, authRef.current.deviceId);
        return {
          merchantId: activeId,
          token: authRef.current.token,
          deviceId: authRef.current.deviceId || '',
        };
      }

      const resolved = await resolveQrChannelSerialized(
        settingsRef.current.backendUrl,
        {
          vpa: qr.vpa,
          businessName: qr.businessName,
          merchantCode: qr.merchantCode,
          rawQrUri: qr.rawQrUri,
          ...(qr.linkedAccountLast4 ? { linkedAccountLast4: qr.linkedAccountLast4 } : {}),
          ...(qr.qrAllowedPackages ? { qrAllowedPackages: qr.qrAllowedPackages } : {}),
          ...(qr.branchNote ? { branchNote: qr.branchNote } : {}),
          deviceName: settingsRef.current.deviceName,
        },
        authRef.current.token || null
      );
      const mId = resolved.merchant.merchantId;
      saveOwnerToken(mId, resolved.token, resolved.device.deviceId);
      setSavedQrs((prev) => {
        const idx = prev.findIndex(
          (item) =>
            item.id === qr.id ||
            item.vpa.trim().toLowerCase() === qr.vpa.trim().toLowerCase()
        );
        if (idx === -1) return prev;
        const cur = prev[idx];
        const nextNote = resolved.merchant.branchNote ?? cur.branchNote ?? '';
        const nextLast4 = resolved.merchant.linkedAccountLast4 ?? cur.linkedAccountLast4 ?? '';
        const nextPkgs = resolved.merchant.qrAllowedPackages ?? cur.qrAllowedPackages;
        if (
          cur.merchantId === mId &&
          (cur.branchNote || '') === nextNote &&
          (cur.linkedAccountLast4 || '') === nextLast4 &&
          JSON.stringify(cur.qrAllowedPackages || []) === JSON.stringify(nextPkgs || [])
        ) {
          return prev;
        }
        const next = [...prev];
        next[idx] = {
          ...cur,
          merchantId: mId,
          businessName: resolved.merchant.businessName || cur.businessName,
          branchNote: nextNote,
          ...(nextLast4 ? { linkedAccountLast4: nextLast4 } : {}),
          ...(nextPkgs && nextPkgs.length > 0 ? { qrAllowedPackages: nextPkgs } : {}),
        };
        AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(next)).catch(() => { });
        return next;
      });
      return {
        merchantId: mId,
        token: resolved.token,
        deviceId: resolved.device.deviceId,
      };
    },
    [resolveQrChannelSerialized, saveOwnerToken]
  );

  const mergeOwnedQrsIntoState = useCallback(
    (ownedEntries: OwnedQrSessionEntry[]) => {
      if (!Array.isArray(ownedEntries) || ownedEntries.length === 0) return;
      let tokenUpdated = false;
      const nextMap = { ...ownerTokensRef.current };
      for (const entry of ownedEntries) {
        const mId = String(entry?.merchant?.merchantId || '').trim();
        const tok = String(entry?.token || '').trim();
        const devId = String(entry?.device?.deviceId || '').trim();
        if (!isRealMerchantId(mId) || !tok) continue;
        const existing = nextMap[mId];
        if (!existing || existing.token !== tok || existing.deviceId !== devId) {
          nextMap[mId] = { token: tok, deviceId: devId };
          tokenUpdated = true;
        }
      }
      if (tokenUpdated) {
        ownerTokensRef.current = nextMap;
        setOwnerTokensTick((t) => t + 1);
        AsyncStorage.setItem(STORAGE_OWNER_TOKENS_KEY, JSON.stringify(nextMap)).catch(() => { });
      }

      setSavedQrs((prev) => {
        const byVpa = new Map<string, SavedShopQr>();
        for (const item of prev) {
          const cleanVpa = (item.vpa || '').trim().toLowerCase();
          if (cleanVpa) byVpa.set(cleanVpa, item);
        }
        let changed = false;
        for (const entry of ownedEntries) {
          const m = entry?.merchant;
          const cleanVpa = (m?.vpa || '').trim().toLowerCase();
          if (!cleanVpa || !cleanVpa.includes('@')) continue;
          const existing = byVpa.get(cleanVpa);
          if (!existing) {
            byVpa.set(cleanVpa, {
              id: `qr_${m.merchantId}`,
              merchantId: m.merchantId,
              vpa: m.vpa.trim(),
              businessName: m.businessName || 'Shop QR',
              merchantCode: m.merchantCode || '',
              rawQrUri: m.rawQrUri,
              linkedAccountLast4: m.linkedAccountLast4 || '',
              ...(m.qrAllowedPackages ? { qrAllowedPackages: m.qrAllowedPackages } : {}),
              branchNote: m.branchNote || '',
              createdAt: new Date().toISOString(),
            });
            changed = true;
          } else {
            const nextNote = m.branchNote || existing.branchNote || '';
            const nextLast4 = m.linkedAccountLast4 ?? existing.linkedAccountLast4 ?? '';
            const nextPkgs = m.qrAllowedPackages ?? existing.qrAllowedPackages;
            if (
              existing.merchantId !== m.merchantId ||
              existing.businessName !== (m.businessName || existing.businessName) ||
              (existing.branchNote || '') !== nextNote ||
              (existing.linkedAccountLast4 || '') !== nextLast4 ||
              JSON.stringify(existing.qrAllowedPackages || []) !== JSON.stringify(nextPkgs || [])
            ) {
              byVpa.set(cleanVpa, {
                ...existing,
                merchantId: m.merchantId,
                businessName: m.businessName || existing.businessName,
                merchantCode: m.merchantCode ?? existing.merchantCode,
                rawQrUri: m.rawQrUri ?? existing.rawQrUri,
                linkedAccountLast4: nextLast4,
                ...(nextPkgs && nextPkgs.length > 0 ? { qrAllowedPackages: nextPkgs } : {}),
                branchNote: nextNote,
              });
              changed = true;
            }
          }
        }
        if (!changed) return prev;
        const merged = Array.from(byVpa.values());
        AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(merged)).catch(() => { });
        return merged;
      });
    },
    []
  );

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
            const matchedQr = !isRealMerchantId(item.merchantId)
              ? matchPaymentToSavedQr<QrRouteTarget>(
                  {
                    rawText: item.rawText,
                    payerVpa: item.payerVpa,
                    appName: item.appName,
                  },
                  savedQrsRef.current,
                  {
                    id: 'active',
                    merchantId: merchantRef.current.merchantId,
                    vpa: merchantRef.current.vpa,
                    businessName: merchantRef.current.businessName,
                    branchNote: merchantRef.current.branchNote,
                  }
                )
              : null;
            const targetMerchantId = isRealMerchantId(item.merchantId)
              ? String(item.merchantId).trim()
              : (matchedQr?.merchantId && isRealMerchantId(matchedQr.merchantId)
                  ? matchedQr.merchantId
                  : merchantRef.current.merchantId);
            const resolvedBranchNote = (
              item.branchNote ||
              (targetMerchantId === merchantRef.current.merchantId
                ? merchantRef.current.branchNote
                : matchedQr?.branchNote) ||
              ''
            ).trim();
            const nativeTx: PaymentTransaction = {
              id: `native_${item.utr}_${item.createdAt}`,
              merchantId: targetMerchantId,
              amount: item.amount,
              currency: 'INR',
              payerName: item.payerName || 'Customer',
              payerVpa: item.payerVpa || '',
              appName: item.appName || 'UPI',
              source: item.source || 'android-listener',
              utr: item.utr,
              status: 'SUCCESS',
              rawText: item.rawText,
              ...(resolvedBranchNote ? { branchNote: resolvedBranchNote } : {}),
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
              ...(merchantRef.current.branchNote
                ? { branchNote: merchantRef.current.branchNote }
                : {}),
              deviceName: settingsRef.current.deviceName,
              deviceId: forceFresh ? undefined : authRef.current.deviceId || undefined,
            },
            forceFresh ? null : activeToken
          );
          activeMerchantId = resolved.merchant.merchantId;
          activeToken = resolved.token;
          pinBlockedVpaRef.current = '';
          saveOwnerToken(activeMerchantId, resolved.token, resolved.device.deviceId);
          await persistAuth({ token: resolved.token, deviceId: resolved.device.deviceId });
          const mergedMerchant: MerchantProfile = {
            ...resolved.merchant,
            ...(merchantRef.current.rawQrUri ? { rawQrUri: merchantRef.current.rawQrUri } : {}),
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

        let targetMerchantIdForTx = isRealMerchantId(tx.merchantId)
          ? tx.merchantId
          : activeMerchantId;
        let targetTokenForTx =
          ownerTokensRef.current[targetMerchantIdForTx]?.token ||
          (targetMerchantIdForTx === activeMerchantId ? activeToken : null);

        if (!targetTokenForTx && targetMerchantIdForTx !== activeMerchantId) {
          const matchingSaved = savedQrsRef.current.find(
            (q) => q.merchantId === targetMerchantIdForTx
          );
          if (matchingSaved) {
            try {
              const ensured = await ensureQrOwnerSession(matchingSaved);
              targetMerchantIdForTx = ensured.merchantId;
              targetTokenForTx = ensured.token;
            } catch {
              targetMerchantIdForTx = activeMerchantId;
              targetTokenForTx = activeToken;
            }
          } else {
            targetMerchantIdForTx = activeMerchantId;
            targetTokenForTx = activeToken;
          }
        }

        const buildPayload = (merchantIdForTx: string) => {
          const savedTarget = savedQrsRef.current.find(
            (q) => q.merchantId === merchantIdForTx
          );
          const resolvedBranch = (
            tx.branchNote ||
            savedTarget?.branchNote ||
            (merchantIdForTx === activeMerchantId ? merchantRef.current.branchNote : '') ||
            ''
          ).trim();
          return {
            merchantId: merchantIdForTx,
            amount: cleanAmt,
            payerName: tx.payerName || 'Customer',
            payerVpa: tx.payerVpa || '',
            appName: tx.appName || 'UPI',
            utr: tx.utr || `UTR${Date.now().toString().slice(-10)}`,
            rawText: tx.rawText || '',
            ...(resolvedBranch ? { branchNote: resolvedBranch } : {}),
            createdAt: tx.createdAt || new Date().toISOString(),
          };
        };

        try {
          await ingestAndroidTransaction(
            settingsRef.current.backendUrl,
            buildPayload(targetMerchantIdForTx),
            targetTokenForTx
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
  }, [ensureQrOwnerSession, persistAuth, resolveQrChannelSerialized, saveOwnerToken]);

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
      const dupRecent = recentTxSignaturesRef.current.find((prev) =>
        isNearDuplicatePayment(prev, normalizedTx)
      );
      const dupExisting =
        dupRecent ||
        transactionsRef.current.find((prev) =>
          isNearDuplicatePayment(prev, normalizedTx)
        );
      if (dupExisting) {
        seenKeysRef.current.add(normalizedTx.id);
        if (normalizedTx.utr) seenKeysRef.current.add(normalizedTx.utr);
        if (shouldPreferPaymentCandidate(normalizedTx, dupExisting)) {
          recentTxSignaturesRef.current = dedupeTransactionsList([
            normalizedTx,
            ...recentTxSignaturesRef.current,
          ]);
          const isTestNtf =
            normalizedTx.source === 'simulator' ||
            normalizedTx.source === 'test-ring' ||
            Boolean((normalizedTx as any).isTest);
          if (!isTestNtf) {
            transactionsRef.current = dedupeTransactionsList([
              normalizedTx,
              ...transactionsRef.current,
            ]).slice(0, 300);
            setTransactions((prev) => {
              const next = dedupeTransactionsList([
                normalizedTx,
                ...prev,
              ]).slice(0, 300);
              AsyncStorage.setItem(
                STORAGE_TRANSACTIONS_KEY,
                JSON.stringify(next)
              ).catch(() => {});
              return next;
            });
          }
        }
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
        SUBSCRIPTION_TRIAL_ENABLED &&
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
      settingsRef.current = next;
      AsyncStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next)).catch(() => { });
      return next;
    });
  }, []);

  const persistOrgSubscription = useCallback(
    async (nextSub: SubscriptionState, targetMerchantId?: string) => {
      const explicitTarget = String(targetMerchantId || nextSub.merchantId || '').trim();
      const activeId = (merchantRef.current.merchantId || '').trim();
      const ownerId = explicitTarget || (isRealMerchantId(activeId) ? activeId : '');
      const scopedSub: SubscriptionState = ownerId
        ? { ...nextSub, merchantId: ownerId }
        : { ...nextSub, merchantId: undefined };

      if (isRealMerchantId(ownerId)) {
        orgSubscriptionsRef.current = {
          ...orgSubscriptionsRef.current,
          [ownerId]: scopedSub,
        };
        AsyncStorage.setItem(
          STORAGE_ORG_SUBSCRIPTIONS_KEY,
          JSON.stringify(orgSubscriptionsRef.current)
        ).catch(() => { });
      }

      if (!ownerId || !activeId || ownerId === activeId) {
        settingsRef.current = { ...settingsRef.current, subscription: scopedSub };
        await updateSettings({ subscription: scopedSub });
      }
      return scopedSub;
    },
    [updateSettings]
  );

  const resolveScopedOrgSubscription = useCallback(
    (
      targetMerchantId?: string | null,
      candidateSub?: SubscriptionState | null,
      now: Date = new Date()
    ): SubscriptionState => {
      const cleanId = String(targetMerchantId || '').trim();
      if (isRealMerchantId(cleanId)) {
        if (candidateSub && candidateSub.merchantId === cleanId) {
          return { ...reconcileSubscriptionState(candidateSub, now), merchantId: cleanId };
        }
        const cached = orgSubscriptionsRef.current[cleanId];
        if (cached && cached.merchantId === cleanId) {
          return { ...reconcileSubscriptionState(cached, now), merchantId: cleanId };
        }
        return buildDefaultSubscription(now, 'paytm', 'autopay', 'any', cleanId);
      }
      if (candidateSub && !isRealMerchantId(candidateSub.merchantId)) {
        return reconcileSubscriptionState(candidateSub, now);
      }
      return buildDefaultSubscription(now, 'paytm', 'autopay', 'any', cleanId || undefined);
    },
    []
  );

  // Keep subscription countdown and cycle progression fresh while app is active
  useEffect(() => {
    if (!hydrated || !SUBSCRIPTION_TRIAL_ENABLED) return;
    const syncClockAndReconcile = () => {
      const now = new Date();
      setSubscriptionClockMs(now.getTime());
      const activeId = (merchantRef.current.merchantId || '').trim();
      const existingSub = settingsRef.current.subscription;

      if (isRealMerchantId(activeId)) {
        if (!existingSub || existingSub.merchantId !== activeId) {
          const scoped = resolveScopedOrgSubscription(activeId, existingSub, now);
          void persistOrgSubscription(scoped, activeId);
          return;
        }
        const reconciled = reconcileSubscriptionState(existingSub, now);
        if (reconciled !== existingSub) {
          void persistOrgSubscription(reconciled, activeId);
        }
        return;
      }

      if (existingSub && isRealMerchantId(existingSub.merchantId)) {
        void updateSettings({ subscription: undefined });
        return;
      }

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
  }, [hydrated, persistOrgSubscription, resolveScopedOrgSubscription, updateSettings]);

  const effectiveMerchantSubscription = useMemo(() => {
    const sub = settings.subscription;
    const activeId = (merchant.merchantId || '').trim();
    if (isRealMerchantId(activeId)) {
      if (sub && sub.merchantId === activeId) {
        return sub;
      }
      const cached = orgSubscriptionsRef.current[activeId];
      if (cached && cached.merchantId === activeId) {
        return cached;
      }
      return buildDefaultSubscription(
        new Date(subscriptionClockMs),
        'paytm',
        'autopay',
        'any',
        activeId
      );
    }
    if (sub && isRealMerchantId(sub.merchantId)) {
      return undefined;
    }
    return sub;
  }, [settings.subscription, merchant.merchantId, subscriptionClockMs]);

  const subscriptionSnapshot = useMemo(
    () =>
      getSubscriptionTimelineSnapshot(
        effectiveMerchantSubscription,
        new Date(subscriptionClockMs)
      ),
    [effectiveMerchantSubscription, subscriptionClockMs]
  );

  const startTrialSubscription = useCallback(
    async (
      autopayAppId?: UpiAutopayAppId,
      billingMode: SubscriptionBillingMode = 'autopay',
      preferredMethod: PaymentMethodPreference = 'any'
    ) => {
      const now = new Date();
      const activeId = (merchantRef.current.merchantId || '').trim();
      const nextSub = buildDefaultSubscription(
        now,
        normalizeAutopayAppId(autopayAppId),
        billingMode,
        preferredMethod,
        isRealMerchantId(activeId) ? activeId : undefined
      );
      setSubscriptionClockMs(now.getTime());
      await persistOrgSubscription(nextSub, isRealMerchantId(activeId) ? activeId : undefined);
    },
    [persistOrgSubscription]
  );

  const updateSubscriptionPreferences = useCallback(
    async (prefs: {
      billingMode?: SubscriptionBillingMode;
      preferredMethod?: PaymentMethodPreference;
      autopayAppId?: UpiAutopayAppId;
      reminderEnabled?: boolean;
    }) => {
      const now = new Date();
      const activeId = (merchantRef.current.merchantId || '').trim();
      const currentScoped = resolveScopedOrgSubscription(
        activeId,
        settingsRef.current.subscription,
        now
      );
      const nextSub = setSubscriptionPreferencesState(currentScoped, prefs, now);
      setSubscriptionClockMs(now.getTime());
      await persistOrgSubscription(nextSub, activeId);

      if (
        isRealMerchantId(activeId) &&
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
          if (
            res?.subscription &&
            merchantRef.current.merchantId === activeId &&
            (!res.subscription.merchantId || res.subscription.merchantId === activeId)
          ) {
            await persistOrgSubscription(
              reconcileSubscriptionState({ ...res.subscription, merchantId: activeId }, new Date()),
              activeId
            );
          }
        } catch {
          // Keep local preference saved offline or if server not reachable
        }
      }
    },
    [persistOrgSubscription, resolveScopedOrgSubscription]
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
                deviceName: settingsRef.current.deviceName,
                deviceId: authRef.current.deviceId || undefined,
              },
              activeToken
            );
            activeToken = resolved.token;
            activeMerchant = {
              ...resolved.merchant,
              ...(activeMerchant.rawQrUri ? { rawQrUri: activeMerchant.rawQrUri } : {}),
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
            if (resolved.subscription) {
              await persistOrgSubscription(
                reconcileSubscriptionState(
                  { ...resolved.subscription, merchantId: activeMerchant.merchantId },
                  new Date()
                ),
                activeMerchant.merchantId
              );
            }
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
      const scopedLocalSub = resolveScopedOrgSubscription(
        activeMerchant.merchantId,
        settingsRef.current.subscription,
        now
      );
      const preview = calculateUpgradePreview(
        scopedLocalSub,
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

      const reconciled = reconcileSubscriptionState(
        { ...verified.subscription, merchantId: activeMerchant.merchantId },
        new Date()
      );
      setSubscriptionClockMs(Date.now());
      await persistOrgSubscription(reconciled, activeMerchant.merchantId);

      return {
        subscription: reconciled,
        amountPaid: amountRupees,
      };
    },
    [persistAuth, persistOrgSubscription, resolveQrChannelSerialized, resolveScopedOrgSubscription]
  );

  const upgradeSubscriptionPlan = useCallback(
    async (targetPlanId: 'monthly' | 'quarterly' | 'annual') => {
      const now = new Date();
      const activeId = (merchantRef.current.merchantId || '').trim();
      const currentScoped = resolveScopedOrgSubscription(
        activeId,
        settingsRef.current.subscription,
        now
      );
      const { subscription: nextSub, preview } = upgradeSubscriptionPlanState(
        currentScoped,
        targetPlanId,
        now
      );
      setSubscriptionClockMs(now.getTime());
      await persistOrgSubscription(nextSub, isRealMerchantId(activeId) ? activeId : undefined);
      return preview;
    },
    [persistOrgSubscription, resolveScopedOrgSubscription]
  );

  const changeSubscriptionAutopayApp = useCallback(
    async (autopayAppId: UpiAutopayAppId) => {
      const now = new Date();
      const activeId = (merchantRef.current.merchantId || '').trim();
      const currentScoped = resolveScopedOrgSubscription(
        activeId,
        settingsRef.current.subscription,
        now
      );
      const nextSub = changeSubscriptionAutopayAppState(
        currentScoped,
        autopayAppId,
        now
      );
      setSubscriptionClockMs(now.getTime());
      await persistOrgSubscription(nextSub, isRealMerchantId(activeId) ? activeId : undefined);
      if (
        isRealMerchantId(activeId) &&
        settingsRef.current.deviceRole === 'owner'
      ) {
        void updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, autopayAppId },
          authRef.current.token
        ).catch(() => { });
      }
    },
    [persistOrgSubscription, resolveScopedOrgSubscription]
  );

  const toggleSubscriptionReminder = useCallback(
    async (enabled: boolean) => {
      const now = new Date();
      const activeId = (merchantRef.current.merchantId || '').trim();
      const currentScoped = resolveScopedOrgSubscription(
        activeId,
        settingsRef.current.subscription,
        now
      );
      const nextSub = toggleSubscriptionReminderState(
        currentScoped,
        enabled,
        now
      );
      setSubscriptionClockMs(now.getTime());
      await persistOrgSubscription(nextSub, isRealMerchantId(activeId) ? activeId : undefined);
      if (
        isRealMerchantId(activeId) &&
        settingsRef.current.deviceRole === 'owner'
      ) {
        void updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, reminderEnabled: enabled },
          authRef.current.token
        ).catch(() => { });
      }
    },
    [persistOrgSubscription, resolveScopedOrgSubscription]
  );

  const cancelSubscriptionAutopay = useCallback(async () => {
    const now = new Date();
    const activeId = (merchantRef.current.merchantId || '').trim();
    const currentScoped = resolveScopedOrgSubscription(
      activeId,
      settingsRef.current.subscription,
      now
    );
    const nextSub = cancelSubscriptionAutopayState(currentScoped, now);
    setSubscriptionClockMs(now.getTime());
    await persistOrgSubscription(nextSub, isRealMerchantId(activeId) ? activeId : undefined);
    if (
      isRealMerchantId(activeId) &&
      settingsRef.current.deviceRole === 'owner'
    ) {
      try {
        const res = await updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, action: 'cancel' },
          authRef.current.token
        );
        if (
          res?.subscription &&
          merchantRef.current.merchantId === activeId &&
          (!res.subscription.merchantId || res.subscription.merchantId === activeId)
        ) {
          await persistOrgSubscription(
            reconcileSubscriptionState({ ...res.subscription, merchantId: activeId }, new Date()),
            activeId
          );
        }
      } catch {
        // Keep local cancellation state
      }
    }
  }, [persistOrgSubscription, resolveScopedOrgSubscription]);

  const resumeSubscriptionAutopay = useCallback(async () => {
    const now = new Date();
    const activeId = (merchantRef.current.merchantId || '').trim();
    const currentScoped = resolveScopedOrgSubscription(
      activeId,
      settingsRef.current.subscription,
      now
    );
    const nextSub = resumeSubscriptionAutopayState(currentScoped, now);
    setSubscriptionClockMs(now.getTime());
    await persistOrgSubscription(nextSub, isRealMerchantId(activeId) ? activeId : undefined);
    if (
      isRealMerchantId(activeId) &&
      settingsRef.current.deviceRole === 'owner'
    ) {
      try {
        const res = await updateSubscriptionPreferencesOnServer(
          settingsRef.current.backendUrl,
          { merchantId: activeId, action: 'resume' },
          authRef.current.token
        );
        if (
          res?.subscription &&
          merchantRef.current.merchantId === activeId &&
          (!res.subscription.merchantId || res.subscription.merchantId === activeId)
        ) {
          await persistOrgSubscription(
            reconcileSubscriptionState({ ...res.subscription, merchantId: activeId }, new Date()),
            activeId
          );
        }
      } catch {
        // Keep local resumed state
      }
    }
  }, [persistOrgSubscription, resolveScopedOrgSubscription]);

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

  const applyCashierHideTotalsFlag = useCallback(
    async (nextHidden: boolean, { silent = false }: { silent?: boolean } = {}) => {
      if (settingsRef.current.deviceRole !== 'cashier') return;
      const normalized = Boolean(nextHidden);
      if (Boolean(settingsRef.current.cashierHideTotals) === normalized) return;

      if (normalized) {
        const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const recentOnly = transactionsRef.current.filter(
          (t) => t.createdAt >= cutoffIso
        );
        transactionsRef.current = recentOnly;
        setTransactions(recentOnly);
        setNextCursor(null);
        AsyncStorage.setItem(
          STORAGE_TRANSACTIONS_KEY,
          JSON.stringify(recentOnly.slice(0, 300))
        ).catch(() => { });
      }

      settingsRef.current = {
        ...settingsRef.current,
        cashierHideTotals: normalized,
        ...(normalized ? { isSoundboxActive: true } : {}),
      };
      await updateSettings({
        cashierHideTotals: normalized,
        ...(normalized ? { isSoundboxActive: true } : {}),
      });
      if (!silent) {
        showToast(
          normalized
            ? 'Total revenue & settings locked by Shop Admin'
            : 'Total revenue & settings unlocked by Shop Admin',
          'info'
        );
      }
    },
    [showToast, updateSettings]
  );

  const applyCashierQrAssignment = useCallback(
    async (assignment: {
      merchant: MerchantProfile;
      device: RegisteredDevice;
      token: string;
      subscription?: SubscriptionState | null;
    }) => {
      if (settingsRef.current.deviceRole !== 'cashier') return;
      if (!assignment?.merchant?.merchantId) return;

      const prevId = merchantRef.current.merchantId;
      const nextId = assignment.merchant.merchantId;
      const changedMerchant = prevId !== nextId;

      if (typeof assignment.device?.hideTotals === 'boolean') {
        await applyCashierHideTotalsFlag(assignment.device.hideTotals, {
          silent: changedMerchant,
        });
      }

      merchantMutationSeqRef.current += 1;
      const nextAuth: AuthSessionState = {
        token: assignment.token || authRef.current.token,
        deviceId: assignment.device?.deviceId || authRef.current.deviceId,
      };
      authRef.current = nextAuth;
      setAuthSession(nextAuth);
      await AsyncStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(nextAuth)).catch(() => { });

      if (changedMerchant) {
        hasLoadedInitialServerRef.current = false;
        nextCursorsByMerchantRef.current = {};
        seenKeysRef.current.clear();
        recentTxSignaturesRef.current = [];
        transactionsRef.current = [];
        setTransactions([]);
        setLatestArrival(null);
        await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => { });
      }

      merchantRef.current = assignment.merchant;
      setMerchant(assignment.merchant);
      void syncBranchNoteToNative(assignment.merchant.branchNote);
      await AsyncStorage.setItem(
        STORAGE_MERCHANT_KEY,
        JSON.stringify(assignment.merchant)
      ).catch(() => { });

      if (changedMerchant) {
        const assignedEntry: SavedShopQr[] = assignment.merchant.vpa?.includes('@')
          ? [
              {
                id: `qr_${Date.now()}`,
                merchantId: assignment.merchant.merchantId,
                vpa: assignment.merchant.vpa,
                businessName: assignment.merchant.businessName || 'Shop QR',
                merchantCode: assignment.merchant.merchantCode || '',
                rawQrUri: assignment.merchant.rawQrUri,
                linkedAccountLast4: assignment.merchant.linkedAccountLast4 || '',
                ...(assignment.merchant.qrAllowedPackages
                  ? { qrAllowedPackages: assignment.merchant.qrAllowedPackages }
                  : {}),
                branchNote: assignment.merchant.branchNote || '',
                createdAt: new Date().toISOString(),
              },
            ]
          : [];
        setSavedQrs(assignedEntry);
        await AsyncStorage.setItem(
          '@soundbox/saved_qrs_v1',
          JSON.stringify(assignedEntry)
        ).catch(() => { });
      }

      if (assignment.subscription) {
        const reconciled = reconcileSubscriptionState(
          { ...assignment.subscription, merchantId: nextId },
          new Date()
        );
        setSubscriptionClockMs(Date.now());
        await persistOrgSubscription(reconciled, nextId);
      } else if (changedMerchant) {
        const fallbackSub = resolveScopedOrgSubscription(nextId);
        setSubscriptionClockMs(Date.now());
        await persistOrgSubscription(fallbackSub, nextId);
      }

      if (changedMerchant) {
        const label =
          assignment.merchant.branchNote ||
          assignment.merchant.vpa ||
          assignment.merchant.businessName;
        showToast(`Assigned QR updated: ${label}`, 'info');
        void refreshFromServerRef.current();
      }
    },
    [applyCashierHideTotalsFlag, persistOrgSubscription, resolveScopedOrgSubscription, showToast]
  );

  const refreshFromServer = useCallback(async () => {
    const currentSettings = settingsRef.current;
    const currentMerchant = merchantRef.current;
    const seqAtFetchStart = merchantMutationSeqRef.current;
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
      if (currentSettings.deviceRole === 'cashier' && (token || authRef.current.deviceId)) {
        try {
          const assigned = await fetchCashierAssignmentOnServer(
            currentSettings.backendUrl,
            token,
            authRef.current.deviceId
          );
          if (assigned?.merchant?.merchantId) {
            if (assigned.merchant.merchantId !== currentMerchant.merchantId) {
              await applyCashierQrAssignment(assigned);
              return;
            }
            if (typeof assigned.device?.hideTotals === 'boolean') {
              await applyCashierHideTotalsFlag(assigned.device.hideTotals);
            }
            if (assigned.token && assigned.token !== token) {
              token = assigned.token;
              await persistAuth({
                token: assigned.token,
                deviceId: assigned.device?.deviceId || authRef.current.deviceId,
              });
            }
          }
        } catch (assignErr: any) {
          if (Number(assignErr?.status) === 401) {
            await persistAuth({ token: null, deviceId: authRef.current.deviceId });
            setSyncError('This device access was revoked by the shop owner.');
            return;
          }
        }
      }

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
      if (data.merchant && merchantMutationSeqRef.current === seqAtFetchStart) {
        const localVpaNorm = (merchantRef.current.vpa || '').trim().toLowerCase();
        const serverVpaNorm = (data.merchant.vpa || '').trim().toLowerCase();
        // Never allow stale server data to overwrite a newer user-added QR VPA
        if (!localVpaNorm || !serverVpaNorm || localVpaNorm === serverVpaNorm) {
          const mergedMerchant: MerchantProfile = {
            ...data.merchant,
            ...(merchantRef.current.rawQrUri
              ? { rawQrUri: merchantRef.current.rawQrUri }
              : {}),
          };
          merchantRef.current = mergedMerchant;
          setMerchant(mergedMerchant);
          void syncBranchNoteToNative(mergedMerchant.branchNote);
          AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => { });
        }
      }
      const wasHydratedFromServer = hasLoadedInitialServerRef.current;
      hasLoadedInitialServerRef.current = true;

      let combinedConnectedDevices = [...data.connectedDevices];
      let combinedRegisteredDevices = [...data.registeredDevices];
      let combinedServerTransactions = [...(data.transactions || [])];

      const nextCursorsMap: Record<string, string | null> = {};
      nextCursorsMap[currentMerchant.merchantId] = data.nextCursor || null;

      if (currentSettings.deviceRole === 'owner') {
        const extraTargets = savedQrsRef.current
          .filter(
            (q) =>
              q.merchantId &&
              isRealMerchantId(q.merchantId) &&
              q.merchantId !== currentMerchant.merchantId &&
              Boolean(ownerTokensRef.current[q.merchantId]?.token)
          );
        if (extraTargets.length > 0) {
          const extraResults = await Promise.allSettled(
            extraTargets.map((q) =>
              fetchMerchantAndTransactions(
                currentSettings.backendUrl,
                q.merchantId!,
                ownerTokensRef.current[q.merchantId!]!.token
              )
            )
          );
          const connectedById = new Map<string, ConnectedDevice>();
          for (const c of combinedConnectedDevices) {
            connectedById.set(c.deviceId || c.id, c);
          }
          const registeredById = new Map<string, RegisteredDevice>();
          for (const r of combinedRegisteredDevices) {
            registeredById.set(r.deviceId, r);
          }
          const extraMerchantsById = new Map<string, MerchantProfile>();

          for (const res of extraResults) {
            if (res.status !== 'fulfilled') continue;
            const extra = res.value;
            if (extra.merchant?.merchantId) {
              extraMerchantsById.set(extra.merchant.merchantId, extra.merchant);
              nextCursorsMap[extra.merchant.merchantId] = extra.nextCursor || null;
            }
            for (const c of extra.connectedDevices || []) {
              const key = c.deviceId || c.id;
              if (!connectedById.has(key)) connectedById.set(key, c);
            }
            for (const r of extra.registeredDevices || []) {
              if (!registeredById.has(r.deviceId)) registeredById.set(r.deviceId, r);
            }
            if (Array.isArray(extra.transactions) && extra.transactions.length > 0) {
              combinedServerTransactions.push(...extra.transactions);
            }
          }

          combinedConnectedDevices = Array.from(connectedById.values());
          combinedRegisteredDevices = Array.from(registeredById.values()).sort(
            (a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)
          );

          if (extraMerchantsById.size > 0) {
            setSavedQrs((prev) => {
              let changed = false;
              const next = prev.map((item) => {
                if (!item.merchantId) return item;
                const fresh = extraMerchantsById.get(item.merchantId);
                if (!fresh) return item;
                const nextNote = fresh.branchNote || '';
                const nextBiz = fresh.businessName || item.businessName;
                const nextLast4 = fresh.linkedAccountLast4 || '';
                const nextPkgs = fresh.qrAllowedPackages;
                if (
                  (item.branchNote || '') === nextNote &&
                  item.businessName === nextBiz &&
                  (item.linkedAccountLast4 || '') === nextLast4 &&
                  JSON.stringify(item.qrAllowedPackages || []) === JSON.stringify(nextPkgs || [])
                ) {
                  return item;
                }
                changed = true;
                return {
                  ...item,
                  businessName: nextBiz,
                  branchNote: nextNote,
                  linkedAccountLast4: nextLast4,
                  ...(nextPkgs && nextPkgs.length > 0 ? { qrAllowedPackages: nextPkgs } : {}),
                };
              });
              if (!changed) return prev;
              AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(next)).catch(() => { });
              return next;
            });
          }
        }
      }

      nextCursorsByMerchantRef.current = nextCursorsMap;
      const anyHasMore = Object.values(nextCursorsMap).some(Boolean);
      setNextCursor(anyHasMore ? (data.nextCursor || '__multi__') : null);

      setConnectedDevices(combinedConnectedDevices);
      setRegisteredDevices(combinedRegisteredDevices);

      if (currentSettings.deviceRole === 'cashier' && authRef.current.deviceId) {
        const selfDevice = combinedRegisteredDevices.find(
          (d) => d.deviceId === authRef.current.deviceId
        );
        if (selfDevice && typeof selfDevice.hideTotals === 'boolean') {
          await applyCashierHideTotalsFlag(selfDevice.hideTotals);
        }
      }

      if (SUBSCRIPTION_TRIAL_ENABLED && (currentSettings.deviceRole === 'owner' || currentSettings.deviceRole === 'cashier')) {
        const targetMerchantId = currentMerchant.merchantId;
        try {
          const subRes = await fetchCurrentSubscriptionFromServer(
            currentSettings.backendUrl,
            targetMerchantId,
            token
          );
          if (merchantRef.current.merchantId !== targetMerchantId) {
            return;
          }
          setRazorpayConfiguredOnServer(Boolean(subRes.razorpayConfigured));
          const serverSub = subRes.subscription;
          if (serverSub) {
            if (serverSub.merchantId && serverSub.merchantId !== targetMerchantId) {
              return;
            }
            const reconciledServer = reconcileSubscriptionState(
              { ...serverSub, merchantId: targetMerchantId },
              new Date()
            );
            setSubscriptionClockMs(Date.now());
            await persistOrgSubscription(reconciledServer, targetMerchantId);
          } else {
            const currentLocal = settingsRef.current.subscription;
            if (!currentLocal || currentLocal.merchantId !== targetMerchantId) {
              const fallbackSub = resolveScopedOrgSubscription(targetMerchantId);
              setSubscriptionClockMs(Date.now());
              await persistOrgSubscription(fallbackSub, targetMerchantId);
            }
          }
        } catch {
          // Ignore transient subscription fetch error offline
        }
      }
      if (combinedServerTransactions.length > 0) {
        const normalizedServerTxs = combinedServerTransactions.map((item) => ({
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
              txTime >= nowMs - 180_000 &&
              txTime <= nowMs + 300_000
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
          const isRestrictedCashier =
            settingsRef.current.deviceRole === 'cashier' &&
            Boolean(settingsRef.current.cashierHideTotals);
          const cutoffIso = isRestrictedCashier
            ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
            : '';
          const merged = dedupeTransactionsList([...normalizedServerTxs, ...prev])
            .filter((item) => !cutoffIso || item.createdAt >= cutoffIso)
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
  }, [applyCashierHideTotalsFlag, applyCashierQrAssignment, persistAuth, persistOrgSubscription, resolveScopedOrgSubscription, flushPendingIngest, handleIncomingTransaction, ensureInstallationId]);

  const loadMoreTransactions = useCallback(async () => {
    if (!nextCursor) return;
    if (settingsRef.current.deviceRole === 'cashier' && settingsRef.current.cashierHideTotals) {
      return;
    }
    const targets: Array<{ merchantId: string; token: string | null; cursor: string }> = [];
    const activeId = merchantRef.current.merchantId;
    const cursorEntries = Object.entries(nextCursorsByMerchantRef.current);
    if (cursorEntries.length > 0) {
      for (const [mId, cur] of cursorEntries) {
        if (!cur) continue;
        const tok =
          mId === activeId
            ? authRef.current.token
            : ownerTokensRef.current[mId]?.token || null;
        targets.push({ merchantId: mId, token: tok, cursor: cur });
      }
    } else if (nextCursor !== '__multi__' && isRealMerchantId(activeId)) {
      targets.push({
        merchantId: activeId,
        token: authRef.current.token,
        cursor: nextCursor,
      });
    }
    if (targets.length === 0) return;

    try {
      const results = await Promise.allSettled(
        targets.map(async (t) => ({
          merchantId: t.merchantId,
          page: await fetchTransactionsPage(
            settingsRef.current.backendUrl,
            t.merchantId,
            { limit: 50, cursor: t.cursor },
            t.token
          ),
        }))
      );
      const nextMap = { ...nextCursorsByMerchantRef.current };
      const allFetched: PaymentTransaction[] = [];
      for (const res of results) {
        if (res.status !== 'fulfilled') continue;
        const { merchantId: mId, page } = res.value;
        nextMap[mId] = page.nextCursor || null;
        for (const item of page.transactions || []) {
          allFetched.push({
            ...item,
            payerName: resolveSenderDisplayName(item),
          });
        }
      }
      nextCursorsByMerchantRef.current = nextMap;
      const anyHasMore = Object.values(nextMap).some(Boolean);
      const activeCursor = nextMap[activeId] || null;
      setNextCursor(anyHasMore ? (activeCursor || '__multi__') : null);

      if (allFetched.length > 0) {
        setTransactions((prev) => {
          const merged = dedupeTransactionsList([...prev, ...allFetched]).sort((a, b) =>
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

  const fetchTransactionsForRange = useCallback(
    async (fromIso: string, toIso?: string) => {
      if (settingsRef.current.deviceRole === 'cashier' && settingsRef.current.cashierHideTotals) {
        return;
      }
      const activeMerchantId = merchantRef.current.merchantId;
      const activeVpa = merchantRef.current.vpa;
      if (!isRealMerchantId(activeMerchantId) || !activeVpa || !activeVpa.includes('@')) {
        return;
      }

      const targets: Array<{ merchantId: string; token: string | null }> = [
        { merchantId: activeMerchantId, token: authRef.current.token },
      ];
      if (settingsRef.current.deviceRole === 'owner') {
        for (const q of savedQrsRef.current) {
          if (
            q.merchantId &&
            isRealMerchantId(q.merchantId) &&
            q.merchantId !== activeMerchantId &&
            ownerTokensRef.current[q.merchantId]?.token
          ) {
            targets.push({
              merchantId: q.merchantId,
              token: ownerTokensRef.current[q.merchantId].token,
            });
          }
        }
      }

      const collected: PaymentTransaction[] = [];
      for (const target of targets) {
        let rangeCursor: string | null = null;
        for (let pageIndex = 0; pageIndex < 5; pageIndex++) {
          const page: {
            transactions: PaymentTransaction[];
            nextCursor: string | null;
          } | null = await fetchTransactionsPage(
            settingsRef.current.backendUrl,
            target.merchantId,
            {
              limit: 200,
              cursor: rangeCursor,
              from: fromIso,
              ...(toIso ? { to: toIso } : {}),
            },
            target.token
          ).catch(() => null);

          if (merchantRef.current.merchantId !== activeMerchantId) {
            return;
          }
          if (!page) break;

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
          rangeCursor = page.nextCursor;
        }
      }

      if (collected.length > 0 && merchantRef.current.merchantId === activeMerchantId) {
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
    },
    []
  );

  const syncReportHistory = useCallback(async () => {
    if (settingsRef.current.deviceRole === 'cashier' && settingsRef.current.cashierHideTotals) {
      return;
    }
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
        await fetchTransactionsForRange(prevYearStart.toISOString());
      } catch (err: any) {
        setSyncError(err?.message || 'Offline mode (showing cached reports)');
      } finally {
        reportSyncPromiseRef.current = null;
      }
    })();

    reportSyncPromiseRef.current = job;
    return job;
  }, [fetchTransactionsForRange]);

  refreshFromServerRef.current = refreshFromServer;

  const exportCsvReport = useCallback(
    async (opts: { appName?: string; branchNote?: string; from?: string; to?: string; search?: string } = {}) => {
      if (settingsRef.current.deviceRole === 'cashier' && settingsRef.current.cashierHideTotals) {
        throw new Error('Payment export is restricted by the shop owner');
      }
      const activeId = merchantRef.current.merchantId;
      const targets: Array<{ merchantId: string; token: string | null }> = [
        { merchantId: activeId, token: authRef.current.token },
      ];
      if (settingsRef.current.deviceRole === 'owner') {
        for (const q of savedQrsRef.current) {
          if (
            q.merchantId &&
            isRealMerchantId(q.merchantId) &&
            q.merchantId !== activeId &&
            ownerTokensRef.current[q.merchantId]?.token
          ) {
            targets.push({
              merchantId: q.merchantId,
              token: ownerTokensRef.current[q.merchantId].token,
            });
          }
        }
      }
      try {
        if (targets.length === 1) {
          return await exportTransactionsCsvFromServer(
            settingsRef.current.backendUrl,
            targets[0].merchantId,
            opts,
            targets[0].token
          );
        }
        const csvResults = await Promise.allSettled(
          targets.map((t) =>
            exportTransactionsCsvFromServer(
              settingsRef.current.backendUrl,
              t.merchantId,
              opts,
              t.token
            )
          )
        );
        let headerLine = '';
        const dataLines: string[] = [];
        for (const res of csvResults) {
          if (res.status !== 'fulfilled' || !res.value) continue;
          const lines = res.value.split(/\r?\n/).filter((l) => l.trim().length > 0);
          if (lines.length === 0) continue;
          if (!headerLine) headerLine = lines[0];
          for (let i = 1; i < lines.length; i++) {
            dataLines.push(lines[i]);
          }
        }
        if (headerLine) {
          return [headerLine, ...dataLines].join('\n');
        }
        return buildLocalCsv(transactions);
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
            ...(remoteTx.branchNote ? { branchNote: String(remoteTx.branchNote) } : {}),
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
        onDeviceAssignedQr: (payload) => {
          if (payload?.merchant?.merchantId) {
            void applyCashierQrAssignment(payload);
          }
        },
        onDeviceSettingsUpdated: (payload) => {
          if (settingsRef.current.deviceRole === 'cashier') {
            const nextHidden = Boolean(
              payload?.hideTotals ?? payload?.device?.hideTotals
            );
            void applyCashierHideTotalsFlag(nextHidden);
            void refreshFromServer();
          }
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
        if (settingsRef.current.deviceRole === 'owner') {
          const activeId = merchantRef.current.merchantId;
          const channels = savedQrsRef.current
            .filter(
              (q) =>
                q.merchantId &&
                isRealMerchantId(q.merchantId) &&
                q.merchantId !== activeId &&
                ownerTokensRef.current[q.merchantId]?.token
            )
            .map((q) => ({
              merchantId: q.merchantId!,
              token: ownerTokensRef.current[q.merchantId!]!.token,
            }));
          if (channels.length > 0) {
            try {
              ws.send(JSON.stringify({ type: 'SUBSCRIBE_MULTI', channels }));
            } catch {
              // Ignore socket send error
            }
          }
        }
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
          } else if (msg.type === 'DEVICE_ASSIGNED_QR' && msg.merchant?.merchantId) {
            void applyCashierQrAssignment(msg);
          } else if (msg.type === 'DEVICE_SETTINGS_UPDATED') {
            if (settingsRef.current.deviceRole === 'cashier') {
              const nextHidden = Boolean(msg.hideTotals ?? msg.device?.hideTotals);
              void applyCashierHideTotalsFlag(nextHidden);
              void refreshFromServer();
            }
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

  // Foreground live sync fallback: polls faster when Cashier WS is degraded
  useEffect(() => {
    if (!hydrated || !merchant.merchantId || merchant.merchantId.startsWith('local_') || !merchant.vpa.includes('@')) {
      return;
    }
    void refreshFromServer();
    const intervalMs =
      settings.deviceRole === 'cashier' && socketState !== 'connected' ? 3000 : 5000;
    const pollTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void refreshFromServer();
      }
    }, intervalMs);
    return () => clearInterval(pollTimer);
  }, [hydrated, merchant.merchantId, merchant.vpa, authSession.token, settings.deviceRole, socketState, refreshFromServer]);

  // Register notification permission, background FCM task & native FCM + Expo push tokens
  useEffect(() => {
    if (!hydrated || Platform.OS === 'web') return;

    void registerFcmBackgroundTask();

    const Notifications = getNotificationsModule();
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const uploadPushToken = async (tokenValue: string, labelSuffix = '') => {
      const cleanToken = tokenValue.trim();
      const activeId = merchantRef.current.merchantId;
      if (
        !cleanToken ||
        !activeId ||
        activeId === 'demo-merchant' ||
        activeId.startsWith('local_')
      ) {
        return false;
      }
      const targets: Array<{
        merchantId: string;
        token: string | null;
        deviceId: string | null;
      }> = [
        {
          merchantId: activeId,
          token: authRef.current.token,
          deviceId: authRef.current.deviceId,
        },
      ];
      if (settingsRef.current.deviceRole === 'owner') {
        const seenIds = new Set([activeId]);
        for (const q of savedQrsRef.current) {
          const mId = String(q.merchantId || '').trim();
          if (!isRealMerchantId(mId) || seenIds.has(mId)) continue;
          const branchOwner = ownerTokensRef.current[mId];
          if (!branchOwner?.token) continue;
          seenIds.add(mId);
          targets.push({
            merchantId: mId,
            token: branchOwner.token,
            deviceId: branchOwner.deviceId || null,
          });
        }
      }
      const results = await Promise.allSettled(
        targets.map((target) =>
          registerExpoPushToken(
            settingsRef.current.backendUrl,
            target.merchantId,
            cleanToken,
            `${settingsRef.current.deviceName}${labelSuffix}`,
            target.token,
            target.deviceId
          )
        )
      );
      return results.some((r) => r.status === 'fulfilled');
    };

    const syncAllPushTokens = async () => {
      if (cancelled) return;
      const activeId = merchantRef.current.merchantId;
      if (!activeId || activeId === 'demo-merchant' || activeId.startsWith('local_')) {
        return;
      }

      if (Platform.OS === 'android' && Notifications) {
        // App only reads payment notifications; remove any legacy alert channel and never send payment notifications.
        await Notifications.deleteNotificationChannelAsync('soundbox-payments').catch(() => { });
      }

      const uploadedTokens = new Set<string>();
      let registeredAny = false;
      const isExpoGoAndroid =
        Platform.OS === 'android' &&
        (Constants.appOwnership === 'expo' ||
          String(Constants.executionEnvironment) === 'storeClient');

      if (!isExpoGoAndroid && Notifications) {
        try {
          const deviceTokenResp = await Notifications.getDevicePushTokenAsync().catch(() => null);
          if (deviceTokenResp?.data && typeof deviceTokenResp.data === 'string') {
            const dt = deviceTokenResp.data.trim();
            if (dt && !uploadedTokens.has(dt)) {
              uploadedTokens.add(dt);
              if (await uploadPushToken(dt, ' (FCM)')) registeredAny = true;
            }
          }
        } catch {
          // Remote push APIs are unavailable in Expo Go on Android SDK 53+
        }
      }

      if (isNativeAndroidListenerAvailable()) {
        const nativeFcm = await getNativeFcmToken().catch(() => null);
        if (nativeFcm && !uploadedTokens.has(nativeFcm)) {
          uploadedTokens.add(nativeFcm);
          if (await uploadPushToken(nativeFcm, ' (FCM)')) registeredAny = true;
        }
      }

      if (!isExpoGoAndroid && Notifications) {
        try {
          const expoTokenResp = await Notifications.getExpoPushTokenAsync().catch(() => null);
          if (expoTokenResp?.data && typeof expoTokenResp.data === 'string') {
            const et = expoTokenResp.data.trim();
            if (et && !uploadedTokens.has(et)) {
              uploadedTokens.add(et);
              if (await uploadPushToken(et, '')) registeredAny = true;
            }
          }
        } catch {
          // Unavailable in Expo Go without EAS project context
        }
      }

      if (!isExpoGoAndroid && !registeredAny && !cancelled && !retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          void syncAllPushTokens();
        }, 15000);
      }
    };

    const isExpoGoAndroidRuntime =
      Platform.OS === 'android' &&
      (Constants.appOwnership === 'expo' ||
        String(Constants.executionEnvironment) === 'storeClient');

    let receivedSub: { remove: () => void } = { remove: () => { } };
    if (Notifications) {
      try {
        receivedSub = Notifications.addNotificationReceivedListener((notification) => {
          const data = notification.request.content.data as Record<string, unknown> | undefined;
          const tx = extractPaymentFromRemoteData(data);
          const activeId = merchantRef.current.merchantId;
          const matchedBranch =
            tx?.merchantId && settingsRef.current.deviceRole === 'owner'
              ? savedQrsRef.current.find(
                  (q) => q.merchantId && q.merchantId === tx.merchantId
                )
              : undefined;
          if (
            tx &&
            activeId &&
            (!tx.merchantId || tx.merchantId === activeId || Boolean(matchedBranch))
          ) {
            if (!tx.branchNote && matchedBranch?.branchNote) {
              tx.branchNote = matchedBranch.branchNote;
            }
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
      } catch {
        // Ignore in Expo Go Android SDK 53+
      }
    }

    let tokenRotateSub: { remove: () => void } = { remove: () => { } };
    if (
      !isExpoGoAndroidRuntime &&
      Notifications &&
      typeof Notifications.addPushTokenListener === 'function'
    ) {
      try {
        tokenRotateSub = Notifications.addPushTokenListener((nextToken) => {
          if (nextToken?.data && typeof nextToken.data === 'string') {
            void uploadPushToken(nextToken.data, ' (FCM)');
          }
        });
      } catch {
        // Ignore when remote push token emitter is unsupported in Expo Go Android SDK 53+
      }
    }

    const unsubNativeFcm = subscribeToFcmTokenRefresh((token) => {
      void uploadPushToken(token, ' (FCM)');
    });

    const appFocusSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void syncAllPushTokens();
      }
    });

    void syncAllPushTokens();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      receivedSub.remove();
      tokenRotateSub.remove();
      unsubNativeFcm();
      appFocusSub.remove();
    };
  }, [
    hydrated,
    merchant.merchantId,
    authSession.token,
    authSession.deviceId,
    settings.deviceName,
    settings.backendUrl,
    ownerTokensTick,
    handleIncomingTransaction,
  ]);

  const refreshAndroidDiagnostics = useCallback(async () => {
    const [status, bound, batteryOff, maxRes, langAvail, diagLog] =
      await Promise.all([
        getAndroidListenerStatus(),
        isAndroidListenerBound(),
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
      const matchedQr = !isRealMerchantId(item.merchantId)
        ? matchPaymentToSavedQr<QrRouteTarget>(
            {
              rawText: item.rawText,
              payerVpa: item.payerVpa,
              appName: item.appName,
            },
            savedQrsRef.current,
            {
              id: 'active',
              merchantId: merchantRef.current.merchantId,
              vpa: merchantRef.current.vpa,
              businessName: merchantRef.current.businessName,
              branchNote: merchantRef.current.branchNote,
            }
          )
        : null;
      const targetMerchantId = isRealMerchantId(item.merchantId)
        ? String(item.merchantId).trim()
        : (matchedQr?.merchantId && isRealMerchantId(matchedQr.merchantId)
            ? matchedQr.merchantId
            : merchantRef.current.merchantId);
      const resolvedBranchNote = (
        item.branchNote ||
        (targetMerchantId === merchantRef.current.merchantId
          ? merchantRef.current.branchNote
          : matchedQr?.branchNote) ||
        ''
      ).trim();
      const tx: PaymentTransaction = {
        id: `native_${item.utr}_${item.createdAt}`,
        merchantId: targetMerchantId,
        amount: item.amount,
        currency: 'INR',
        payerName: item.payerName || 'Customer',
        payerVpa: item.payerVpa || '',
        appName: item.appName || 'UPI',
        source: item.source || 'android-listener',
        utr: item.utr,
        status: 'SUCCESS',
        rawText: item.rawText,
        ...(resolvedBranchNote ? { branchNote: resolvedBranchNote } : {}),
        createdAt: new Date(item.createdAt || Date.now()).toISOString(),
      };
      await handleIncomingTransaction(tx, false);
      if (item.source !== 'cloud-sync') {
        await queueAndroidIngest(tx);
      }
    }
  }, [handleIncomingTransaction, queueAndroidIngest]);

  const effectiveSoundboxActive =
    settings.isSoundboxActive &&
    (!SUBSCRIPTION_TRIAL_ENABLED || subscriptionSnapshot.status !== 'expired');

  // Sync audio, voice & notification filter prefs to native Android without restarting the Foreground Service or WebSocket
  useEffect(() => {
    if (!hydrated || !isNativeAndroidListenerAvailable()) return;

    const activeVoiceModel = getVoiceModelById(
      settings.voiceProfileId || DEFAULT_VOICE_MODEL_ID
    );

    void (async () => {
      let resolvedVoiceName = settings.voiceIdentifier || '';
      let resolvedPitch = settings.speechPitch;
      if (activeVoiceModel && !hasNativeVoiceProfileSupport()) {
        const legacyResolved = await soundboxAudio.resolveVoiceModelForLanguage(
          settings.language,
          activeVoiceModel.gender,
          settings.speechPitch,
          activeVoiceModel.fallbackPitch,
          activeVoiceModel.variantIndex
        );
        resolvedVoiceName = legacyResolved.voice || '';
        resolvedPitch = legacyResolved.pitch;
      }

      await Promise.all([
        syncSoundboxActiveToNative(effectiveSoundboxActive),
        syncAutoMaxVolumeToNative(settings.autoMaxVolume),
        syncUniversalListenToNative(false),
        syncWatchedPackagesToNative(settings.watchedPackages || []),
        syncVoiceLanguageToNative(settings.language),
        syncVoiceNameToNative(resolvedVoiceName),
        syncVoiceProfileToNative(
          activeVoiceModel?.id || '',
          activeVoiceModel?.gender || '',
          activeVoiceModel?.fallbackPitch,
          activeVoiceModel?.variantIndex
        ),
        syncAudioPrefsToNative({
          rate: settings.speechRate,
          pitch: resolvedPitch,
          playChime: settings.playChime,
          announceAppName: settings.announceAppName,
          announcePayerName: settings.announcePayerName,
        }),
        syncBranchNoteToNative(merchant.branchNote),
      ]);
    })();
  }, [
    hydrated,
    effectiveSoundboxActive,
    settings.autoMaxVolume,
    settings.watchedPackages,
    settings.language,
    settings.voiceProfileId,
    settings.voiceIdentifier,
    settings.speechRate,
    settings.speechPitch,
    settings.playChime,
    settings.announceAppName,
    settings.announcePayerName,
    merchant.branchNote,
  ]);

  // Android Native Notification Listener + Foreground Service lifecycle
  useEffect(() => {
    if (!hydrated) return;
    let serviceSetupCancelled = false;
    let verifyServiceTimer: ReturnType<typeof setTimeout> | null = null;
    void refreshAndroidDiagnostics();

    const ensureForegroundServiceState = async () => {
      if (serviceSetupCancelled || !isNativeAndroidListenerAvailable()) return;
      const shouldRun =
        effectiveSoundboxActive &&
        settingsRef.current.foregroundServiceEnabled &&
        merchantRef.current.merchantId &&
        merchantRef.current.merchantId !== 'demo-merchant' &&
        !merchantRef.current.merchantId.startsWith('local_');
      if (shouldRun) {
        const started = await startAndroidForegroundService(
          merchantRef.current.businessName || 'BOL PAISA'
        );
        if (!started) {
          setNativeServiceFailed(true);
          return;
        }
        if (verifyServiceTimer) clearTimeout(verifyServiceTimer);
        verifyServiceTimer = setTimeout(() => {
          if (serviceSetupCancelled) return;
          void isAndroidForegroundServiceRunning().then((running) => {
            if (!serviceSetupCancelled) {
              setNativeServiceFailed(!running);
            }
          });
        }, 700);
      } else {
        setNativeServiceFailed(false);
        await stopAndroidForegroundService();
      }
    };

    void (async () => {
      await syncBackendConfigToNative({
        backendUrl: settings.backendUrl,
        merchantId: merchant.merchantId,
        authToken: authSession.token,
        deviceRole: settings.deviceRole,
        deviceName: settings.deviceName,
        deviceId: authSession.deviceId,
      });
      await ensureForegroundServiceState();
    })();

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void ensureForegroundServiceState();
        void refreshAndroidDiagnostics();
        void refreshFromServer();
        setResolveRetryTick((prev) => prev + 1);
      }
    });

    const stopSub = subscribeToForegroundStopped(() => {
      setNativeServiceFailed(false);
      void updateSettings({ isSoundboxActive: false });
    });

    const volSub = subscribeToVolumeChanged((pct) => {
      setMediaVolumePercent(pct);
    });

    if (!settings.androidListenerEnabled || settings.deviceRole === 'cashier') {
      return () => {
        serviceSetupCancelled = true;
        if (verifyServiceTimer) clearTimeout(verifyServiceTimer);
        appSub.remove();
        stopSub();
        volSub();
      };
    }

    const unsub = subscribeToAndroidUpiNotifications(
      settings.watchedPackages || [],
      (parsed, alreadyAnnounced, _packageName, nativeUploading) => {
        const matchedQr = matchPaymentToSavedQr<QrRouteTarget>(
          {
            packageName: _packageName,
            rawText: parsed.rawText,
            payerVpa: parsed.payerVpa,
            appName: parsed.appName,
          },
          savedQrsRef.current,
          {
            id: 'active',
            merchantId: merchantRef.current.merchantId,
            vpa: merchantRef.current.vpa,
            businessName: merchantRef.current.businessName,
            branchNote: merchantRef.current.branchNote,
          }
        );
        const targetMerchantId =
          (matchedQr?.merchantId && isRealMerchantId(matchedQr.merchantId)
            ? matchedQr.merchantId
            : undefined) || merchantRef.current.merchantId;
        const resolvedBranchNote = (
          (matchedQr
            ? matchedQr.branchNote
            : merchantRef.current.branchNote) || ''
        ).trim();
        const tx: PaymentTransaction = {
          id: `ntf_${parsed.utr || Date.now()}`,
          merchantId: targetMerchantId,
          amount: parsed.amount,
          currency: 'INR',
          payerName: parsed.payerName,
          payerVpa: parsed.payerVpa,
          appName: parsed.appName,
          source: 'android-listener',
          utr: parsed.utr,
          status: 'SUCCESS',
          rawText: parsed.rawText,
          ...(resolvedBranchNote ? { branchNote: resolvedBranchNote } : {}),
          createdAt: new Date().toISOString(),
        };
        void handleIncomingTransaction(tx, true, alreadyAnnounced);
        if (!nativeUploading || authRef.current.token || ownerTokensRef.current[targetMerchantId]?.token) {
          void queueAndroidIngest(tx);
        }
        void refreshDiagnosticLog();
      }
    );

    return () => {
      serviceSetupCancelled = true;
      if (verifyServiceTimer) clearTimeout(verifyServiceTimer);
      appSub.remove();
      stopSub();
      volSub();
      unsub();
    };
  }, [
    hydrated,
    settings.androidListenerEnabled,
    settings.foregroundServiceEnabled,
    effectiveSoundboxActive,
    settings.watchedPackages,
    settings.backendUrl,
    settings.deviceRole,
    merchant.merchantId,
    merchant.businessName,
    settings.deviceName,
    authSession.token,
    authSession.deviceId,
    refreshAndroidDiagnostics,
    refreshDiagnosticLog,
    refreshFromServer,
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
            ...(merchant.branchNote ? { branchNote: merchant.branchNote } : {}),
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
          ...(merchantRef.current.branchNote
            ? { branchNote: merchantRef.current.branchNote }
            : {}),
        };
        merchantRef.current = merged;
        setMerchant(merged);
        setSyncError(null);
        await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(merged));
        if (res.subscription && (!res.subscription.merchantId || res.subscription.merchantId === merged.merchantId)) {
          await persistOrgSubscription(
            reconcileSubscriptionState({ ...res.subscription, merchantId: merged.merchantId }, new Date()),
            merged.merchantId
          );
        }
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
    merchant.branchNote,
    settings.backendUrl,
    authSession.token,
    resolveRetryTick,
    persistAuth,
    persistOrgSubscription,
    updateSettings,
    flushPendingIngest,
    resolveQrChannelSerialized,
  ]);

  // Keep foreground JS WebSocket subscribed to newly added QRs dynamically
  useEffect(() => {
    if (
      socketState !== 'connected' ||
      settings.deviceRole !== 'owner' ||
      !wsRef.current ||
      wsRef.current.readyState !== WebSocket.OPEN
    ) {
      return;
    }
    const activeId = merchantRef.current.merchantId;
    const channels = savedQrs
      .filter(
        (q) =>
          q.merchantId &&
          isRealMerchantId(q.merchantId) &&
          q.merchantId !== activeId &&
          ownerTokensRef.current[q.merchantId]?.token
      )
      .map((q) => ({
        merchantId: q.merchantId!,
        token: ownerTokensRef.current[q.merchantId!]!.token,
      }));
    if (channels.length === 0) return;
    try {
      wsRef.current.send(JSON.stringify({ type: 'SUBSCRIBE_MULTI', channels }));
    } catch {
      // Ignore
    }
  }, [socketState, savedQrs, ownerTokensTick, settings.deviceRole]);

  const saveMerchantProfile = useCallback(
    async (
      updates: Partial<MerchantProfile> & { regeneratePairingCode?: boolean; ownerPin?: string },
      options?: { preserveTransactions?: boolean }
    ) => {
      if (
        settingsRef.current.deviceRole === 'cashier' &&
        (updates.vpa !== undefined ||
          updates.branchNote !== undefined ||
          updates.linkedAccountLast4 !== undefined ||
          updates.qrAllowedPackages !== undefined ||
          updates.regeneratePairingCode ||
          updates.pairingCode !== undefined ||
          updates.ownerPin !== undefined)
      ) {
        throw new Error('Only the Shop Admin can modify shop QR settings.');
      }
      merchantMutationSeqRef.current += 1;
      const prevMerchantSnapshot = merchantRef.current;
      const prevMerchantId = prevMerchantSnapshot.merchantId;
      const prevSubSnapshot = settingsRef.current.subscription;
      const prevAuthSnapshot = authRef.current;
      const cleanNewVpa = (updates.vpa ?? prevMerchantSnapshot.vpa).trim();
      pinBlockedVpaRef.current = '';
      const vpaChanged = Boolean(
        updates.vpa &&
        updates.vpa.trim().toLowerCase() !== prevMerchantSnapshot.vpa.trim().toLowerCase()
      );
      const isBranchNoteUpdate = updates.branchNote !== undefined && !vpaChanged;
      const localMerchantId =
        vpaChanged || !prevMerchantSnapshot.merchantId || prevMerchantSnapshot.merchantId === 'demo-merchant'
          ? `local_${cleanNewVpa.toLowerCase()}`
          : prevMerchantSnapshot.merchantId;

      const cleanBranchNoteUpdate =
        updates.branchNote !== undefined
          ? updates.branchNote.replace(/\s+/g, ' ').trim().slice(0, 60)
          : undefined;
      const cleanLast4Update =
        updates.linkedAccountLast4 !== undefined
          ? String(updates.linkedAccountLast4 || '').replace(/\D/g, '').slice(-4)
          : undefined;
      const cleanAllowedPkgsUpdate =
        updates.qrAllowedPackages !== undefined
          ? Array.from(
              new Set(
                updates.qrAllowedPackages
                  .map((p) => String(p || '').trim())
                  .filter(Boolean)
              )
            )
          : undefined;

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
        linkedAccountLast4:
          cleanLast4Update !== undefined
            ? cleanLast4Update || undefined
            : vpaChanged
              ? undefined
              : prevMerchantSnapshot.linkedAccountLast4,
        qrAllowedPackages:
          cleanAllowedPkgsUpdate !== undefined
            ? cleanAllowedPkgsUpdate.length > 0
              ? cleanAllowedPkgsUpdate
              : undefined
            : vpaChanged
              ? undefined
              : prevMerchantSnapshot.qrAllowedPackages,
        branchNote:
          cleanBranchNoteUpdate !== undefined
            ? cleanBranchNoteUpdate
            : vpaChanged
              ? undefined
              : prevMerchantSnapshot.branchNote,
      };
      merchantRef.current = localNext;
      setMerchant(localNext);
      AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(localNext)).catch(() => { });
      void syncBranchNoteToNative(localNext.branchNote);

      const revertLocalMerchant = async () => {
        merchantMutationSeqRef.current += 1;
        merchantRef.current = prevMerchantSnapshot;
        setMerchant(prevMerchantSnapshot);
        void syncBranchNoteToNative(prevMerchantSnapshot.branchNote);
        await persistAuth(prevAuthSnapshot);
        if (prevSubSnapshot) {
          await persistOrgSubscription(prevSubSnapshot, prevMerchantSnapshot.merchantId);
        }
        await AsyncStorage.setItem(
          STORAGE_MERCHANT_KEY,
          JSON.stringify(prevMerchantSnapshot)
        ).catch(() => { });
      };

      const verifyPersistedBranchNote = (serverMerchant: MerchantProfile) => {
        if (!isBranchNoteUpdate) return;
        const expected = cleanBranchNoteUpdate || '';
        const actual = (serverMerchant.branchNote || '').trim();
        if (expected ? actual !== expected : Boolean(actual)) {
          throw new Error(
            'Backend server has not saved the branch note to database. Deploy the latest backend update and retry.'
          );
        }
      };

      const keepTransactionsOnSwitch = Boolean(
        options?.preserveTransactions && settingsRef.current.deviceRole === 'owner'
      );

      if (vpaChanged) {
        hasLoadedInitialServerRef.current = false;
        if (!keepTransactionsOnSwitch) {
          seenKeysRef.current.clear();
          setTransactions([]);
          setConnectedDevices([]);
          setRegisteredDevices([]);
          await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => { });
        }
        await persistAuth({ token: null, deviceId: prevAuthSnapshot.deviceId });
        if (SUBSCRIPTION_TRIAL_ENABLED) {
          const tempSub = resolveScopedOrgSubscription(localMerchantId);
          setSubscriptionClockMs(Date.now());
          await persistOrgSubscription(tempSub, localMerchantId);
        }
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
          const ownerCallerToken =
            settingsRef.current.deviceRole === 'owner'
              ? prevAuthSnapshot.token || ownerTokensRef.current[prevMerchantId]?.token || null
              : null;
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
              ...(cleanLast4Update !== undefined
                ? { linkedAccountLast4: cleanLast4Update }
                : localNext.linkedAccountLast4
                  ? { linkedAccountLast4: localNext.linkedAccountLast4 }
                  : {}),
              ...(cleanAllowedPkgsUpdate !== undefined
                ? { qrAllowedPackages: cleanAllowedPkgsUpdate }
                : localNext.qrAllowedPackages
                  ? { qrAllowedPackages: localNext.qrAllowedPackages }
                  : {}),
              ...(cleanBranchNoteUpdate !== undefined
                ? { branchNote: cleanBranchNoteUpdate }
                : {}),
              deviceName: settingsRef.current.deviceName,
              deviceId: prevAuthSnapshot.deviceId || undefined,
              updateMetadata: Boolean(
                updates.businessName ||
                updates.language ||
                updates.ownerPin ||
                updates.pairingCode ||
                updates.branchNote !== undefined ||
                updates.linkedAccountLast4 !== undefined ||
                updates.qrAllowedPackages !== undefined ||
                updates.rawQrUri !== undefined
              ),
            },
            vpaChanged ? ownerCallerToken : prevAuthSnapshot.token
          );
          verifyPersistedBranchNote(resolved.merchant);
          await persistAuth({ token: resolved.token, deviceId: resolved.device.deviceId });
          await updateSettings({ deviceRole: 'owner' });

          const resolvedBranch =
            resolved.merchant.branchNote !== undefined
              ? resolved.merchant.branchNote
              : cleanBranchNoteUpdate;
          const mergedMerchant: MerchantProfile = {
            ...resolved.merchant,
            ...(localNext.rawQrUri ? { rawQrUri: localNext.rawQrUri } : {}),
            ...(cleanLast4Update !== undefined
              ? { linkedAccountLast4: cleanLast4Update || undefined }
              : {}),
            ...(cleanAllowedPkgsUpdate !== undefined
              ? {
                  qrAllowedPackages:
                    cleanAllowedPkgsUpdate.length > 0 ? cleanAllowedPkgsUpdate : undefined,
                }
              : {}),
            ...(resolvedBranch !== undefined ? { branchNote: resolvedBranch } : {}),
          };
          merchantMutationSeqRef.current += 1;
          merchantRef.current = mergedMerchant;
          setMerchant(mergedMerchant);
          void syncBranchNoteToNative(mergedMerchant.branchNote);
          setSyncError(null);
          await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant));
          if (SUBSCRIPTION_TRIAL_ENABLED) {
            const resolvedSub = resolved.subscription
              ? reconcileSubscriptionState(
                  { ...resolved.subscription, merchantId: mergedMerchant.merchantId },
                  new Date()
                )
              : resolveScopedOrgSubscription(mergedMerchant.merchantId);
            setSubscriptionClockMs(Date.now());
            await persistOrgSubscription(resolvedSub, mergedMerchant.merchantId);
          }

          if (mergedMerchant.merchantId !== prevMerchantId) {
            hasLoadedInitialServerRef.current = false;
            if (!keepTransactionsOnSwitch) {
              seenKeysRef.current.clear();
              setTransactions([]);
              await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => { });
            }
            await refreshFromServer();
          }
          await flushPendingIngest();
          return;
        } catch (err: any) {
          if (err instanceof QrPinRequiredError) {
            await revertLocalMerchant();
            throw err;
          }
          if (
            isBranchNoteUpdate ||
            err?.status === 401 ||
            (updates.pairingCode && (err?.status === 400 || err?.status === 409))
          ) {
            await revertLocalMerchant();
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
            ...(cleanLast4Update !== undefined
              ? { linkedAccountLast4: cleanLast4Update }
              : {}),
            ...(cleanAllowedPkgsUpdate !== undefined
              ? { qrAllowedPackages: cleanAllowedPkgsUpdate }
              : {}),
            ...(updates.branchNote !== undefined
              ? { branchNote: cleanBranchNoteUpdate || '' }
              : {}),
            ownerPin: updates.ownerPin,
          },
          authRef.current.token
        );
        verifyPersistedBranchNote(serverMerchant);
        const mergedMerchant: MerchantProfile = {
          ...serverMerchant,
          ...(localNext.rawQrUri ? { rawQrUri: localNext.rawQrUri } : {}),
          ...(cleanLast4Update !== undefined
            ? { linkedAccountLast4: cleanLast4Update || undefined }
            : {}),
          ...(cleanAllowedPkgsUpdate !== undefined
            ? {
                qrAllowedPackages:
                  cleanAllowedPkgsUpdate.length > 0 ? cleanAllowedPkgsUpdate : undefined,
              }
            : {}),
          ...(cleanBranchNoteUpdate !== undefined
            ? { branchNote: cleanBranchNoteUpdate }
            : {}),
        };
        merchantMutationSeqRef.current += 1;
        merchantRef.current = mergedMerchant;
        setMerchant(mergedMerchant);
        void syncBranchNoteToNative(mergedMerchant.branchNote);
        setSyncError(null);
        AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => { });
      } catch (err: any) {
        if (
          isBranchNoteUpdate ||
          updates.linkedAccountLast4 !== undefined ||
          updates.qrAllowedPackages !== undefined ||
          updates.pairingCode ||
          updates.regeneratePairingCode ||
          updates.ownerPin
        ) {
          await revertLocalMerchant();
          throw err;
        }
        setSyncError(`${err?.message || 'Offline'} — QR settings saved locally.`);
      }
    },
    [
      persistAuth,
      persistOrgSubscription,
      resolveScopedOrgSubscription,
      updateSettings,
      refreshFromServer,
      flushPendingIngest,
      resolveQrChannelSerialized,
    ]
  );

  const signInWithQr = useCallback(
    async (input: {
      businessName: string;
      vpa: string;
      merchantCode?: string;
      rawQrUri?: string;
      branchNote?: string;
      ownerPin?: string;
      language?: VoiceLanguageCode;
    }) => {
      const cleanVpa = input.vpa.trim();
      const derivedName = input.businessName.trim() || cleanVpa.split('@')[0] || 'Merchant';
      await saveMerchantProfile(
        {
          businessName: derivedName,
          vpa: cleanVpa,
          merchantCode: input.merchantCode?.trim() || '',
          rawQrUri: input.rawQrUri,
          ...(input.branchNote !== undefined ? { branchNote: input.branchNote } : {}),
          ownerPin: input.ownerPin,
          language: input.language || settingsRef.current.language,
        },
        {
          preserveTransactions:
            settingsRef.current.hasCompletedOnboarding &&
            settingsRef.current.deviceRole === 'owner',
        }
      );
      const activeId = (merchantRef.current.merchantId || '').trim();
      const scopedSub = SUBSCRIPTION_TRIAL_ENABLED
        ? resolveScopedOrgSubscription(activeId, settingsRef.current.subscription)
        : undefined;
      await updateSettings({
        hasSeenPreOnboarding: true,
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        deviceRole: 'owner',
        subscription: scopedSub,
      });
    },
    [resolveScopedOrgSubscription, saveMerchantProfile, updateSettings]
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
    orgSubscriptionsRef.current = {};
    ownerTokensRef.current = {};
    nextCursorsByMerchantRef.current = {};
    ownedSyncTokenRef.current = '';
    setOwnerTokensTick((t) => t + 1);
    merchantRef.current = EMPTY_MERCHANT;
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
    void syncQrRosterToNative([]);
    await persistAuth({ token: null, deviceId: null });
    await Promise.all([
      AsyncStorage.removeItem(STORAGE_MERCHANT_KEY),
      AsyncStorage.removeItem(STORAGE_AUTH_KEY),
      AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY),
      AsyncStorage.removeItem(STORAGE_PENDING_INGEST_KEY),
      AsyncStorage.removeItem('@soundbox/saved_qrs_v1'),
      AsyncStorage.removeItem(STORAGE_ORG_SUBSCRIPTIONS_KEY),
      AsyncStorage.removeItem(STORAGE_OWNER_TOKENS_KEY),
    ]).catch(() => { });
    settingsRef.current = {
      ...settingsRef.current,
      hasCompletedOnboarding: false,
      isSoundboxActive: false,
      deviceRole: 'owner',
      cashierHideTotals: false,
      subscription: undefined,
    };
    await updateSettings({
      hasCompletedOnboarding: false,
      isSoundboxActive: false,
      deviceRole: 'owner',
      cashierHideTotals: false,
      subscription: undefined,
    });
  }, [persistAuth, updateSettings]);

  const applyAuthenticatedSession = useCallback(
    async (
      session: {
        merchant: MerchantProfile;
        device: RegisteredDevice;
        token: string;
        subscription?: SubscriptionState | null;
      },
      role: 'owner' | 'cashier',
      preferredLanguage?: VoiceLanguageCode
    ) => {
      autoResolvedVpaRef.current = '';
      autoResolveAttemptRef.current = 0;
      pinBlockedVpaRef.current = '';
      hasLoadedInitialServerRef.current = false;
      setSyncError(null);
      setNativeServiceFailed(false);

      const targetMerchantId = session.merchant.merchantId;
      merchantRef.current = session.merchant;
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));

      const nextAuth: AuthSessionState = {
        token: session.token,
        deviceId: session.device.deviceId,
      };
      authRef.current = nextAuth;
      await persistAuth(nextAuth);
      if (role === 'owner' && session.token && isRealMerchantId(targetMerchantId)) {
        saveOwnerToken(targetMerchantId, session.token, session.device.deviceId);
      }

      seenKeysRef.current.clear();
      recentTxSignaturesRef.current = [];
      transactionsRef.current = [];
      setTransactions([]);
      await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => { });

      if (role === 'cashier') {
        const cashierQrEntry: SavedShopQr[] = session.merchant.vpa?.includes('@')
          ? [
              {
                id: `qr_${Date.now()}`,
                merchantId: targetMerchantId,
                vpa: session.merchant.vpa,
                businessName: session.merchant.businessName || 'Shop QR',
                merchantCode: session.merchant.merchantCode || '',
                rawQrUri: session.merchant.rawQrUri,
                linkedAccountLast4: session.merchant.linkedAccountLast4 || '',
                ...(session.merchant.qrAllowedPackages
                  ? { qrAllowedPackages: session.merchant.qrAllowedPackages }
                  : {}),
                branchNote: session.merchant.branchNote || '',
                createdAt: new Date().toISOString(),
              },
            ]
          : [];
        setSavedQrs(cashierQrEntry);
        await AsyncStorage.setItem(
          '@soundbox/saved_qrs_v1',
          JSON.stringify(cashierQrEntry)
        ).catch(() => { });
      } else if (role === 'owner' && Array.isArray((session as { ownedQrs?: OwnedQrSessionEntry[] }).ownedQrs)) {
        const ownedList = (session as { ownedQrs?: OwnedQrSessionEntry[] }).ownedQrs || [];
        if (ownedList.length > 0) {
          mergeOwnedQrsIntoState(ownedList);
        }
      }

      const nextLang = preferredLanguage || session.merchant.language || settingsRef.current.language;
      let ensuredSub: SubscriptionState | undefined;
      if (SUBSCRIPTION_TRIAL_ENABLED) {
        const serverSessionSub =
          session.subscription &&
          (!session.subscription.merchantId || session.subscription.merchantId === targetMerchantId)
            ? reconcileSubscriptionState(
                { ...session.subscription, merchantId: targetMerchantId },
                new Date()
              )
            : null;
        ensuredSub =
          serverSessionSub || resolveScopedOrgSubscription(targetMerchantId);

        setSubscriptionClockMs(Date.now());
        if (isRealMerchantId(targetMerchantId)) {
          orgSubscriptionsRef.current = {
            ...orgSubscriptionsRef.current,
            [targetMerchantId]: ensuredSub,
          };
          AsyncStorage.setItem(
            STORAGE_ORG_SUBSCRIPTIONS_KEY,
            JSON.stringify(orgSubscriptionsRef.current)
          ).catch(() => { });
        }
      }

      const nextCashierHideTotals =
        role === 'cashier' ? Boolean(session.device?.hideTotals) : false;
      settingsRef.current = {
        ...settingsRef.current,
        deviceRole: role,
        cashierHideTotals: nextCashierHideTotals,
        language: nextLang,
        hasSeenPreOnboarding: true,
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        subscription: ensuredSub,
      };
      await updateSettings({
        deviceRole: role,
        cashierHideTotals: nextCashierHideTotals,
        language: nextLang,
        hasSeenPreOnboarding: true,
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        subscription: ensuredSub,
      });

      setIsSyncingInitial(true);
      await refreshFromServer();
      return session.merchant;
    },
    [persistAuth, resolveScopedOrgSubscription, updateSettings, refreshFromServer]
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
      const preOnboardingApp =
        SUBSCRIPTION_TRIAL_ENABLED &&
        !isRealMerchantId(settingsRef.current.subscription?.merchantId)
          ? settingsRef.current.subscription?.autopayAppId
          : undefined;
      const session = await registerAdminOnServer(settingsRef.current.backendUrl, {
        name: input.name,
        phone: input.phone,
        password: input.password,
        language: input.language,
        vpa: input.vpa,
        rawQrUri: input.rawQrUri,
        merchantCode: input.merchantCode,
        ...(preOnboardingApp ? { autopayAppId: preOnboardingApp } : {}),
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
      const targetDev = registeredDevices.find((d) => d.deviceId === deviceId);
      const targetMerchantId = targetDev?.merchantId || merchantRef.current.merchantId;
      const targetToken =
        ownerTokensRef.current[targetMerchantId]?.token || authRef.current.token;
      await revokeDeviceOnServer(
        settingsRef.current.backendUrl,
        targetMerchantId,
        deviceId,
        targetToken
      );
      await refreshFromServer();
    },
    [refreshFromServer, registeredDevices]
  );

  const assignCashierToQr = useCallback(
    async (deviceId: string, currentMerchantId: string, targetQrId: string) => {
      const targetQr = savedQrsRef.current.find((q) => q.id === targetQrId);
      if (!targetQr) {
        throw new Error('Selected QR not found');
      }

      let currentToken =
        ownerTokensRef.current[currentMerchantId]?.token ||
        (currentMerchantId === merchantRef.current.merchantId ? authRef.current.token : null);
      if (!currentToken) {
        const currentQr = savedQrsRef.current.find(
          (q) => q.merchantId === currentMerchantId
        );
        if (currentQr) {
          const resolvedCur = await ensureQrOwnerSession(currentQr);
          currentToken = resolvedCur.token;
        }
      }

      const targetSession = await ensureQrOwnerSession(targetQr);
      await assignCashierQrOnServer(settingsRef.current.backendUrl, {
        deviceId,
        currentMerchantId,
        targetMerchantId: targetSession.merchantId,
        currentAuthToken: currentToken,
        targetAuthToken: targetSession.token,
      });
      await refreshFromServer();
    },
    [ensureQrOwnerSession, refreshFromServer]
  );

  const setCashierHideTotals = useCallback(
    async (deviceId: string, hideTotals: boolean) => {
      const targetDev = registeredDevices.find((d) => d.deviceId === deviceId);
      const targetMerchantId = targetDev?.merchantId || merchantRef.current.merchantId;
      let targetToken =
        ownerTokensRef.current[targetMerchantId]?.token ||
        (targetMerchantId === merchantRef.current.merchantId ? authRef.current.token : null);
      if (!targetToken && targetMerchantId !== merchantRef.current.merchantId) {
        const targetQr = savedQrsRef.current.find(
          (q) => q.merchantId === targetMerchantId
        );
        if (targetQr) {
          const ensured = await ensureQrOwnerSession(targetQr);
          targetToken = ensured.token;
        }
      }

      setRegisteredDevices((prev) =>
        prev.map((d) => (d.deviceId === deviceId ? { ...d, hideTotals } : d))
      );
      try {
        const res = await updateCashierDeviceSettingsOnServer(
          settingsRef.current.backendUrl,
          {
            deviceId,
            merchantId: targetMerchantId,
            hideTotals,
          },
          targetToken
        );
        if (res?.device) {
          setRegisteredDevices((prev) =>
            prev.map((d) => (d.deviceId === deviceId ? { ...d, ...res.device } : d))
          );
        }
      } catch (err) {
        setRegisteredDevices((prev) =>
          prev.map((d) =>
            d.deviceId === deviceId ? { ...d, hideTotals: !hideTotals } : d
          )
        );
        throw err;
      }
    },
    [ensureQrOwnerSession, registeredDevices]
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
      { amount: 500, appName: 'PhonePe', payerName: 'Ramesh' },
      settingsRef.current,
      true
    );
    if (spoken) setLastSpokenText(spoken);
  }, []);

  const testCashierRing = useCallback(async () => {
    if (!merchantRef.current.merchantId || !authRef.current.token) {
      throw new Error('Sign in as Admin first');
    }
    const targets: Array<{ merchantId: string; token: string }> = [
      { merchantId: merchantRef.current.merchantId, token: authRef.current.token },
    ];
    const seenIds = new Set([merchantRef.current.merchantId]);
    for (const q of savedQrsRef.current) {
      const mId = String(q.merchantId || '').trim();
      if (!isRealMerchantId(mId) || seenIds.has(mId)) continue;
      const tok = ownerTokensRef.current[mId]?.token;
      if (!tok) continue;
      seenIds.add(mId);
      targets.push({ merchantId: mId, token: tok });
    }
    const results = await Promise.allSettled(
      targets.map((t) =>
        sendTestCashierRingOnServer(
          settingsRef.current.backendUrl,
          t.merchantId,
          t.token
        )
      )
    );
    let deliveredDevices = 0;
    let pushTokenCount = 0;
    let succeeded = 0;
    for (const r of results) {
      if (r.status === 'fulfilled') {
        succeeded += 1;
        deliveredDevices += Number(r.value?.deliveredDevices || 0);
        pushTokenCount += Number(r.value?.pushTokenCount || 0);
      }
    }
    if (succeeded === 0) {
      throw new Error('Could not send test ring');
    }
    return { deliveredDevices, pushTokenCount };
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
      const activeMerchantId = isRealMerchantId(merchant.merchantId)
        ? merchant.merchantId
        : undefined;
      if (idx >= 0) {
        const existing = prev[idx];
        const nextNote = merchant.branchNote || '';
        const nextMerchantId = activeMerchantId || existing.merchantId;
        const nextLast4 = merchant.linkedAccountLast4 || '';
        const nextPkgs = merchant.qrAllowedPackages;
        if (
          existing.merchantId === nextMerchantId &&
          existing.businessName === (merchant.businessName || 'Shop QR') &&
          existing.rawQrUri === merchant.rawQrUri &&
          existing.merchantCode === merchant.merchantCode &&
          (existing.linkedAccountLast4 || '') === nextLast4 &&
          JSON.stringify(existing.qrAllowedPackages || []) === JSON.stringify(nextPkgs || []) &&
          (existing.branchNote || '') === nextNote
        ) {
          return prev;
        }
        next = [...prev];
        next[idx] = {
          ...existing,
          ...(nextMerchantId ? { merchantId: nextMerchantId } : {}),
          businessName: merchant.businessName || existing.businessName,
          rawQrUri: merchant.rawQrUri ?? existing.rawQrUri,
          merchantCode: merchant.merchantCode ?? existing.merchantCode,
          linkedAccountLast4: nextLast4,
          qrAllowedPackages: nextPkgs,
          branchNote: nextNote,
        };
      } else {
        next = [
          {
            id: `qr_${Date.now()}`,
            ...(activeMerchantId ? { merchantId: activeMerchantId } : {}),
            vpa: merchant.vpa.trim(),
            businessName: merchant.businessName || 'Shop QR',
            merchantCode: merchant.merchantCode || '',
            rawQrUri: merchant.rawQrUri,
            linkedAccountLast4: merchant.linkedAccountLast4 || '',
            ...(merchant.qrAllowedPackages
              ? { qrAllowedPackages: merchant.qrAllowedPackages }
              : {}),
            branchNote: merchant.branchNote || '',
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ];
      }
      AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(next)).catch(() => { });
      return next;
    });
  }, [
    hydrated,
    merchant.merchantId,
    merchant.vpa,
    merchant.businessName,
    merchant.rawQrUri,
    merchant.merchantCode,
    merchant.linkedAccountLast4,
    merchant.qrAllowedPackages,
    merchant.branchNote,
  ]);

  // Restore & cloud-link Admin's owned QRs across devices/sessions
  useEffect(() => {
    if (!hydrated || settings.deviceRole !== 'owner' || !authSession.token) return;
    if (!isRealMerchantId(merchant.merchantId)) return;
    if (ownedSyncTokenRef.current === authSession.token) return;
    ownedSyncTokenRef.current = authSession.token;

    let cancelled = false;
    (async () => {
      try {
        const installationId = await ensureInstallationId();
        const localVpas = savedQrsRef.current
          .map((q) => (q.vpa || '').trim().toLowerCase())
          .filter((v) => v.includes('@'));
        const res =
          localVpas.length > 0
            ? await linkOwnedQrsOnServer(
                settingsRef.current.backendUrl,
                {
                  vpas: localVpas,
                  installationId,
                  deviceName: settingsRef.current.deviceName,
                },
                authSession.token
              )
            : await fetchOwnedQrsFromServer(
                settingsRef.current.backendUrl,
                {
                  installationId,
                  deviceName: settingsRef.current.deviceName,
                },
                authSession.token
              );
        if (cancelled) return;
        if (Array.isArray(res.ownedQrs) && res.ownedQrs.length > 0) {
          mergeOwnedQrsIntoState(res.ownedQrs);
          void refreshFromServerRef.current();
        }
      } catch {
        // Ignore transient offline sync errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrated, settings.deviceRole, authSession.token, merchant.merchantId, ensureInstallationId, mergeOwnedQrsIntoState]);

  // Backfill backend merchantIds + ownerTokens for saved QRs so Admin multi-QR routing & assignment are always ready
  useEffect(() => {
    if (!hydrated || settings.deviceRole !== 'owner') return;
    const missing = savedQrs.filter(
      (q) =>
        q.vpa.includes('@') &&
        (!q.merchantId ||
          !isRealMerchantId(q.merchantId) ||
          !ownerTokensRef.current[q.merchantId]?.token)
    );
    if (missing.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const qr of missing) {
        if (cancelled) break;
        try {
          await ensureQrOwnerSession(qr);
        } catch {
          // Ignore transient offline or PIN-protected QR during silent backfill
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrated, settings.deviceRole, savedQrs, settings.backendUrl, ensureQrOwnerSession]);

  // Sync Admin Saved QR roster to Android native listener so background alerts route to the right QR
  useEffect(() => {
    if (!hydrated || !isNativeAndroidListenerAvailable()) return;
    if (settings.deviceRole !== 'owner') {
      void syncQrRosterToNative([]);
      return;
    }
    const entries = savedQrs
      .map((q) => {
        const isCurrent =
          q.vpa.trim().toLowerCase() === (merchant.vpa || '').trim().toLowerCase();
        const mId =
          (isRealMerchantId(q.merchantId) ? q.merchantId : '') ||
          (isCurrent && isRealMerchantId(merchant.merchantId) ? merchant.merchantId : '');
        const token =
          (mId && ownerTokensRef.current[mId]?.token) ||
          (isCurrent ? authSession.token || '' : '');
        return {
          merchantId: mId,
          vpa: q.vpa,
          businessName: q.businessName || '',
          branchNote: q.branchNote || '',
          authToken: token,
          linkedAccountLast4: q.linkedAccountLast4 || '',
          preferredPackages: q.qrAllowedPackages || [],
        };
      })
      .filter((e) => e.vpa.includes('@'));
    void syncQrRosterToNative(entries);
  }, [hydrated, settings.deviceRole, savedQrs, merchant.merchantId, merchant.vpa, authSession.token, ownerTokensTick]);

  const addSavedQr = useCallback(
    async (input: {
      vpa: string;
      businessName: string;
      merchantCode?: string;
      rawQrUri?: string;
      linkedAccountLast4?: string;
      qrAllowedPackages?: string[];
      branchNote?: string;
      ownerPin?: string;
    }): Promise<SavedShopQr> => {
      if (settingsRef.current.deviceRole === 'cashier') {
        throw new Error('Only the Shop Admin can add QRs.');
      }
      const cleanVpa = input.vpa.trim();
      const cleanVpaLower = cleanVpa.toLowerCase();
      if (!cleanVpa || !cleanVpa.includes('@')) {
        throw new Error('Valid UPI ID is required');
      }

      const activeVpaLower = (merchantRef.current.vpa || '').trim().toLowerCase();
      const derivedName =
        input.businessName.trim() ||
        cleanVpa.split('@')[0] ||
        merchantRef.current.businessName ||
        'Shop QR';
      const cleanNote =
        input.branchNote !== undefined
          ? input.branchNote.replace(/\s+/g, ' ').trim().slice(0, 60)
          : undefined;
      const cleanLast4 =
        input.linkedAccountLast4 !== undefined
          ? String(input.linkedAccountLast4 || '').replace(/\D/g, '').slice(-4)
          : undefined;
      const cleanPkgs =
        input.qrAllowedPackages !== undefined
          ? Array.from(new Set(input.qrAllowedPackages.map((p) => p.trim()).filter(Boolean)))
          : undefined;

      // First QR / same VPA updates the primary shop directly
      if (!activeVpaLower || cleanVpaLower === activeVpaLower) {
        await saveMerchantProfile(
          {
            vpa: cleanVpa,
            businessName: derivedName,
            merchantCode: input.merchantCode || '',
            rawQrUri: input.rawQrUri,
            ...(cleanLast4 !== undefined ? { linkedAccountLast4: cleanLast4 } : {}),
            ...(cleanPkgs !== undefined ? { qrAllowedPackages: cleanPkgs } : {}),
            ...(cleanNote !== undefined ? { branchNote: cleanNote } : {}),
            ownerPin: input.ownerPin,
          },
          { preserveTransactions: true }
        );
        const existingPrimary = savedQrsRef.current.find(
          (q) => q.vpa.trim().toLowerCase() === cleanVpaLower
        );
        return (
          existingPrimary || {
            id: isRealMerchantId(merchantRef.current.merchantId)
              ? `qr_${merchantRef.current.merchantId}`
              : `qr_${Date.now()}`,
            ...(isRealMerchantId(merchantRef.current.merchantId)
              ? { merchantId: merchantRef.current.merchantId }
              : {}),
            vpa: merchantRef.current.vpa || cleanVpa,
            businessName: merchantRef.current.businessName || derivedName,
            merchantCode: merchantRef.current.merchantCode || input.merchantCode || '',
            rawQrUri: merchantRef.current.rawQrUri ?? input.rawQrUri,
            branchNote: merchantRef.current.branchNote || cleanNote || '',
            createdAt: new Date().toISOString(),
          }
        );
      }

      // Adding another branch QR: resolve & own-link in background WITHOUT switching Admin's active shop or auth!
      let resolvedMerchant: MerchantProfile | null = null;
      try {
        const resolved = await resolveQrChannelSerialized(
          settingsRef.current.backendUrl,
          {
            vpa: cleanVpa,
            businessName: derivedName,
            merchantCode: input.merchantCode || '',
            language: merchantRef.current.language || settingsRef.current.language,
            rawQrUri: input.rawQrUri,
            ...(cleanLast4 ? { linkedAccountLast4: cleanLast4 } : {}),
            ...(cleanPkgs && cleanPkgs.length > 0 ? { qrAllowedPackages: cleanPkgs } : {}),
            ...(cleanNote !== undefined ? { branchNote: cleanNote } : {}),
            ...(input.ownerPin ? { ownerPin: input.ownerPin } : {}),
            deviceName: settingsRef.current.deviceName,
            updateMetadata: Boolean(
              cleanNote !== undefined ||
                input.businessName ||
                input.rawQrUri ||
                input.ownerPin
            ),
          },
          authRef.current.token || null
        );
        resolvedMerchant = resolved.merchant;
        saveOwnerToken(
          resolved.merchant.merchantId,
          resolved.token,
          resolved.device.deviceId
        );
      } catch (err: any) {
        if (err instanceof QrPinRequiredError || Number(err?.status) === 401) {
          throw err;
        }
        // Offline or transient backend error: keep locally so backfill resolves cleanly when online
      }

      const existingBefore = savedQrsRef.current.find(
        (q) => q.vpa.trim().toLowerCase() === cleanVpaLower
      );
      const resolvedId =
        (resolvedMerchant && isRealMerchantId(resolvedMerchant.merchantId)
          ? resolvedMerchant.merchantId
          : '') || existingBefore?.merchantId;
      const finalEntry: SavedShopQr = {
        id: existingBefore?.id || (resolvedId ? `qr_${resolvedId}` : `qr_${Date.now()}`),
        ...(resolvedId ? { merchantId: resolvedId } : {}),
        vpa: resolvedMerchant?.vpa || cleanVpa,
        businessName:
          resolvedMerchant?.businessName ||
          derivedName ||
          existingBefore?.businessName ||
          'Shop QR',
        merchantCode:
          resolvedMerchant?.merchantCode ||
          input.merchantCode ||
          existingBefore?.merchantCode ||
          '',
        rawQrUri: input.rawQrUri ?? resolvedMerchant?.rawQrUri ?? existingBefore?.rawQrUri,
        linkedAccountLast4:
          cleanLast4 ??
          resolvedMerchant?.linkedAccountLast4 ??
          existingBefore?.linkedAccountLast4 ??
          '',
        qrAllowedPackages:
          cleanPkgs ??
          resolvedMerchant?.qrAllowedPackages ??
          existingBefore?.qrAllowedPackages,
        branchNote:
          cleanNote ?? resolvedMerchant?.branchNote ?? existingBefore?.branchNote ?? '',
        createdAt: existingBefore?.createdAt || new Date().toISOString(),
      };

      setSavedQrs((prev) => {
        const idx = prev.findIndex((q) => q.vpa.trim().toLowerCase() === cleanVpaLower);
        const next =
          idx >= 0 ? prev.map((item, i) => (i === idx ? finalEntry : item)) : [...prev, finalEntry];
        AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(next)).catch(() => { });
        return next;
      });

      void refreshFromServer();
      return finalEntry;
    },
    [refreshFromServer, resolveQrChannelSerialized, saveMerchantProfile, saveOwnerToken]
  );

  const updateSavedQrNote = useCallback(
    async (qrId: string, branchNote: string) => {
      if (settingsRef.current.deviceRole === 'cashier') {
        throw new Error('Only the Shop Admin can modify branch notes.');
      }
      const cleanNote = branchNote.replace(/\s+/g, ' ').trim().slice(0, 60);
      const target = savedQrsRef.current.find((q) => q.id === qrId);
      const activeVpaLower = (merchantRef.current.vpa || '').trim().toLowerCase();
      if (!target || target.vpa.trim().toLowerCase() === activeVpaLower) {
        await saveMerchantProfile({ branchNote: cleanNote });
        return;
      }

      const ensured = await ensureQrOwnerSession(target);
      const serverMerchant = await updateMerchantOnServer(
        settingsRef.current.backendUrl,
        {
          merchantId: ensured.merchantId,
          businessName: target.businessName,
          vpa: target.vpa,
          merchantCode: target.merchantCode,
          branchNote: cleanNote,
        },
        ensured.token
      );
      const actualNote = (serverMerchant.branchNote || '').trim();
      if (cleanNote ? actualNote !== cleanNote : Boolean(actualNote)) {
        throw new Error('Could not confirm branch note in database.');
      }

      setSavedQrs((prev) => {
        const next = prev.map((q) =>
          q.id === target.id ||
          q.vpa.trim().toLowerCase() === target.vpa.trim().toLowerCase()
            ? {
                ...q,
                merchantId: ensured.merchantId,
                branchNote: cleanNote,
              }
            : q
        );
        AsyncStorage.setItem('@soundbox/saved_qrs_v1', JSON.stringify(next)).catch(() => { });
        return next;
      });
    },
    [ensureQrOwnerSession, saveMerchantProfile]
  );

  const switchActiveQr = useCallback(
    async (qrId: string) => {
      if (settingsRef.current.deviceRole === 'cashier') {
        throw new Error('Only the Shop Admin can switch QRs.');
      }
      const target = savedQrs.find((q) => q.id === qrId);
      if (!target) return;
      await saveMerchantProfile(
        {
          vpa: target.vpa,
          businessName: target.businessName,
          merchantCode: target.merchantCode || '',
          rawQrUri: target.rawQrUri,
          ...(target.linkedAccountLast4 !== undefined
            ? { linkedAccountLast4: target.linkedAccountLast4 }
            : {}),
          ...(target.qrAllowedPackages !== undefined
            ? { qrAllowedPackages: target.qrAllowedPackages }
            : {}),
          ...(target.branchNote ? { branchNote: target.branchNote } : {}),
        },
        { preserveTransactions: true }
      );
    },
    [savedQrs, saveMerchantProfile]
  );

  const removeSavedQr = useCallback(
    async (qrId: string) => {
      if (settingsRef.current.deviceRole === 'cashier') return;
      const target = savedQrsRef.current.find((q) => q.id === qrId);
      if (
        target &&
        target.vpa.trim().toLowerCase() === (merchantRef.current.vpa || '').trim().toLowerCase()
      ) {
        return;
      }
      if (target?.merchantId && ownerTokensRef.current[target.merchantId]) {
        const nextTokens = { ...ownerTokensRef.current };
        delete nextTokens[target.merchantId];
        ownerTokensRef.current = nextTokens;
        setOwnerTokensTick((t) => t + 1);
        AsyncStorage.setItem(
          STORAGE_OWNER_TOKENS_KEY,
          JSON.stringify(nextTokens)
        ).catch(() => { });
      }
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
  const isCashierTotalsHidden =
    settings.deviceRole === 'cashier' && Boolean(settings.cashierHideTotals);

  const value: SoundboxContextValue = {
    hydrated,
    isSignedIn,
    isCashierTotalsHidden,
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
    updateSavedQrNote,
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
    assignCashierToQr,
    setCashierHideTotals,
    refreshFromServer,
    loadMoreTransactions,
    syncReportHistory,
    fetchTransactionsForRange,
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
