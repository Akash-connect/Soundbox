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
import * as Notifications from 'expo-notifications';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppState, Platform, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  AndroidListenerPermissionStatus,
  ConnectedDevice,
  DailySummary,
  MerchantProfile,
  NotificationDiagnosticEntry,
  OnboardingState,
  OnboardingStep,
  PaymentTransaction,
  RegisteredDevice,
  SocketConnectionState,
  SoundboxSettings,
  VoiceLanguageCode,
} from '../types/soundbox';
import {
  canCompleteOnboarding,
  createInitialOnboardingState,
  getPreviousOnboardingStep,
  markStepCompleted,
  resolveResumedOnboardingStep,
} from '../utils/onboardingState';
import { ThemePalette, getThemePalette } from '../constants/theme';
import {
  WATCHED_UPI_APPS,
  dedupeTransactionsList,
  inferQrProviderFromVpa,
  isNearDuplicatePayment,
  matchesAddedQrFilter,
  parseUpiNotification,
} from '../utils/upiParser';
import { buildAnnouncementText } from '../utils/voiceTemplates';
import { soundboxAudio } from '../services/soundboxAudio';
import {
  extractPaymentFromRemoteData,
  registerFcmBackgroundTask,
} from '../services/fcmBackgroundTask';
import {
  evaluatePermissionDashboard,
} from '../utils/permissionDashboard';
import {
  checkTtsLanguageAvailable,
  drainPendingNativeTransactions,
  ensureMaxMediaVolume,
  getAndroidListenerStatus,
  getAndroidPermissionSnapshot,
  getAndroidSmsPermissionGranted,
  getHasSeenSensitiveRedaction,
  getMediaVolumePercent,
  getNativeWsState,
  getRecentNotificationsDiagnostic,
  isAndroidListenerBound,
  isAppNotificationsPermissionGranted,
  isBatteryOptimizationIgnored,
  isNativeAndroidListenerAvailable,
  openAndroidAppInfoSettings,
  openAppNotificationSettings,
  openDndPolicySettings,
  openOverlayPermissionSettings,
  openTtsVoiceInstallSettings,
  requestAndroidListenerRebind,
  requestAndroidNotificationAccess,
  requestAndroidSmsPermission,
  requestAppNotificationsPermission,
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
  syncUseSystemTtsDefaultsToNative,
  syncVoiceLanguageToNative,
  syncWatchedPackagesToNative,
  tryClaimRemotePayment,
} from '../services/androidNotificationListener';
import {
  QrPinRequiredError,
  createOwnerSession,
  exportTransactionsCsvFromServer,
  fetchMerchantAndTransactions,
  fetchTransactionsPage,
  getDefaultBackendUrl,
  ingestAndroidTransaction,
  isStaleLocalBackendUrl,
  normalizeBaseUrl,
  pairByCodeOnServer,
  registerExpoPushToken,
  requestOtpOnServer,
  resolveQrChannelOnServer,
  revokeDeviceOnServer,
  sendDeviceTelemetry,
  toWsUrl,
  triggerSimulatedPayment,
  updateMerchantOnServer,
  verifyOtpOnServer,
} from '../services/soundboxApi';

const STORAGE_MERCHANT_KEY = 'soundbox.merchant.v1';
const STORAGE_SETTINGS_KEY = 'soundbox.settings.v1';
const STORAGE_TRANSACTIONS_KEY = 'soundbox.transactions.v1';
const STORAGE_AUTH_KEY = 'soundbox.auth.v1';
const STORAGE_PENDING_INGEST_KEY = 'soundbox.pendingIngest.v1';
const STORAGE_ONBOARDING_KEY = 'soundbox.onboarding.v1';

Notifications.setNotificationHandler({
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
  speechRate: 0.95,
  speechPitch: 1.0,
  announcementVolume: 1.0,
  repeatAnnouncement: false,
  useSystemTts: true,
  announceThankYou: false,
  thankYouMessage: 'Thank you',
  voiceName: '',
  autoMaxVolume: false,
  keepScreenAwake: true,
  backendUrl: getDefaultBackendUrl(),
  deviceName: Platform.OS === 'ios' ? 'Counter iPhone' : 'Counter Android',
  deviceRole: 'owner',
  androidListenerEnabled: true,
  universalListenAllApps: true,
  onlyAddedQrAlerts: true,
  foregroundServiceEnabled: true,
  hasCompletedOnboarding: false,
  themePreference: 'system',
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
  permissionChecking: boolean;
  appNotificationsGranted: boolean;
  overlayPermissionGranted: boolean;
  foregroundServiceRunning: boolean;
  deviceManufacturer: string;
  androidSdkInt: number;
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
  onboardingState: OnboardingState;
  updateOnboardingDraft: (partial: Partial<OnboardingState>) => Promise<void>;
  goToOnboardingStep: (step: OnboardingStep) => Promise<void>;
  advanceOnboardingStep: (
    completedStep: OnboardingStep,
    nextStep: OnboardingStep,
    extra?: Partial<OnboardingState>
  ) => Promise<void>;
  goBackOnboardingStep: () => Promise<void>;
  requestMerchantOtpLogin: (
    phone: string,
    countryCode?: string
  ) => Promise<{
    phone: string;
    expiresInSeconds: number;
    isExistingAccount?: boolean;
    devOtpPreview?: string;
  }>;
  verifyMerchantOtpLogin: (params: {
    phone: string;
    countryCode?: string;
    otp: string;
    merchantId?: string;
  }) => Promise<{ merchant: MerchantProfile; isExistingUser: boolean; nextStep: OnboardingStep }>;
  completeOnboardingFlow: () => Promise<void>;
  speakReadyTestPhrase: () => Promise<boolean>;
  updateSettings: (partial: Partial<SoundboxSettings>) => Promise<void>;
  saveMerchantProfile: (
    updates: Partial<MerchantProfile> & { regeneratePairingCode?: boolean; ownerPin?: string }
  ) => Promise<void>;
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
  signOut: () => Promise<void>;
  authenticateOwner: (ownerPin?: string) => Promise<void>;
  requestOwnerOtp: (phone: string) => Promise<{ devOtpPreview?: string }>;
  verifyOwnerOtp: (phone: string, otp: string, newPin?: string) => Promise<void>;
  pairWithMerchantCode: (code: string) => Promise<MerchantProfile>;
  revokeRegisteredDevice: (deviceId: string) => Promise<void>;
  refreshFromServer: () => Promise<void>;
  loadMoreTransactions: () => Promise<void>;
  exportCsvReport: (opts?: { appName?: string; from?: string; to?: string; search?: string }) => Promise<string>;
  simulatePayment: (amount: number, appName?: string, payerName?: string) => Promise<void>;
  replayTransactionVoice: (tx: PaymentTransaction) => void;
  stopVoiceAlerts: () => void;
  playChimeTest: () => Promise<void>;
  testSampleAnnouncement: () => void;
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
  requestAppNotificationsAccess: () => Promise<boolean>;
  openAppNotificationPolicySettings: () => Promise<void>;
  openOverlaySettings: () => Promise<void>;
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
  const [permissionChecking, setPermissionChecking] = useState(false);
  const [appNotificationsGranted, setAppNotificationsGranted] = useState(true);
  const [overlayPermissionGranted, setOverlayPermissionGranted] = useState(false);
  const [foregroundServiceRunning, setForegroundServiceRunning] = useState(false);
  const [deviceManufacturer, setDeviceManufacturer] = useState('');
  const [androidSdkInt, setAndroidSdkInt] = useState(
    Platform.OS === 'android' && typeof Platform.Version === 'number' ? Platform.Version : 0
  );
  const [mediaVolumePercent, setMediaVolumePercent] = useState(100);
  const [volumeDndBlocked, setVolumeDndBlocked] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingQueueCount, setSpeakingQueueCount] = useState(0);
  const [latestArrival, setLatestArrival] = useState<PaymentTransaction | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [syncError, setSyncError] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const merchantRef = useRef(merchant);
  merchantRef.current = merchant;
  const authRef = useRef(authSession);
  authRef.current = authSession;
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const [onboardingState, setOnboardingState] = useState<OnboardingState>(() =>
    createInitialOnboardingState()
  );
  const onboardingRef = useRef(onboardingState);
  onboardingRef.current = onboardingState;
  const lastTelemetrySigRef = useRef('');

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
        const [mRaw, sRaw, tRaw, aRaw, pRaw, oRaw] = await Promise.all([
          AsyncStorage.getItem(STORAGE_MERCHANT_KEY),
          AsyncStorage.getItem(STORAGE_SETTINGS_KEY),
          AsyncStorage.getItem(STORAGE_TRANSACTIONS_KEY),
          AsyncStorage.getItem(STORAGE_AUTH_KEY),
          AsyncStorage.getItem(STORAGE_PENDING_INGEST_KEY),
          AsyncStorage.getItem(STORAGE_ONBOARDING_KEY),
        ]);
        let migratedFromLegacyDemo = false;
        let parsedMerchantObj: MerchantProfile = EMPTY_MERCHANT;
        let parsedAuthObj: AuthSessionState = { token: null, deviceId: null };
        let parsedSettingsObj: SoundboxSettings = DEFAULT_SETTINGS;

        if (aRaw) {
          try {
            parsedAuthObj = JSON.parse(aRaw) as AuthSessionState;
          } catch {
            // Ignore malformed auth
          }
        }

        if (mRaw) {
          const parsedMerchant = JSON.parse(mRaw) as MerchantProfile;
          const cleanVpa = (parsedMerchant.vpa || '').trim().toLowerCase();
          const hasCloudAccount = Boolean(
            parsedMerchant.merchantId &&
              parsedMerchant.merchantId !== 'demo-merchant' &&
              !parsedMerchant.merchantId.startsWith('local_')
          );
          const isLegacyDemoAccount =
            parsedMerchant.merchantId === 'demo-merchant' ||
            cleanVpa === 'lakshmistore@ybl';

          if (isLegacyDemoAccount || (!cleanVpa.includes('@') && !hasCloudAccount)) {
            migratedFromLegacyDemo = true;
            setMerchant(EMPTY_MERCHANT);
            await Promise.all([
              AsyncStorage.removeItem(STORAGE_MERCHANT_KEY),
              AsyncStorage.removeItem(STORAGE_AUTH_KEY),
              AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY),
              AsyncStorage.removeItem(STORAGE_PENDING_INGEST_KEY),
              AsyncStorage.removeItem(STORAGE_ONBOARDING_KEY),
            ]).catch(() => {});
          } else {
            const safeMerchantId = !parsedMerchant.merchantId
              ? `local_${cleanVpa}`
              : parsedMerchant.merchantId;
            parsedMerchantObj = { ...EMPTY_MERCHANT, ...parsedMerchant, merchantId: safeMerchantId };
            setMerchant(parsedMerchantObj);
          }
        }
        if (sRaw) {
          const parsedSettings = JSON.parse(sRaw);
          const migratedBackendUrl = isStaleLocalBackendUrl(parsedSettings.backendUrl)
            ? getDefaultBackendUrl()
            : parsedSettings.backendUrl;
          parsedSettingsObj = {
            ...DEFAULT_SETTINGS,
            ...parsedSettings,
            backendUrl: migratedBackendUrl,
            ...(migratedFromLegacyDemo
              ? { hasCompletedOnboarding: false, isSoundboxActive: false }
              : {}),
            onlyAddedQrAlerts:
              typeof parsedSettings.onlyAddedQrAlerts === 'boolean'
                ? parsedSettings.onlyAddedQrAlerts
                : false,
          };
          setSettings(parsedSettingsObj);
        }
        if (!migratedFromLegacyDemo && parsedAuthObj.token) {
          setAuthSession(parsedAuthObj);
        }
        if (pRaw && !migratedFromLegacyDemo) {
          const queued = JSON.parse(pRaw) as PaymentTransaction[];
          pendingIngestRef.current = queued;
          setPendingSyncCount(queued.length);
        }
        if (tRaw && !migratedFromLegacyDemo) {
          const parsedTx = JSON.parse(tRaw) as PaymentTransaction[];
          setTransactions(parsedTx);
          for (const tx of parsedTx) {
            seenKeysRef.current.add(tx.id);
            if (tx.utr) seenKeysRef.current.add(tx.utr);
          }
        }

        const localOnboardingRaw =
          oRaw && !migratedFromLegacyDemo
            ? ({ ...createInitialOnboardingState(), ...JSON.parse(oRaw) } as OnboardingState)
            : createInitialOnboardingState();
        const resolvedStep = resolveResumedOnboardingStep({
          localState: localOnboardingRaw,
          merchant: parsedMerchantObj,
          hasAuthToken: Boolean(parsedAuthObj.token && !migratedFromLegacyDemo),
          deviceRole: parsedSettingsObj.deviceRole,
          localCompletedFlag: Boolean(parsedSettingsObj.hasCompletedOnboarding && !migratedFromLegacyDemo),
        });
        const hydratedOnboarding: OnboardingState = {
          ...localOnboardingRaw,
          currentStep: resolvedStep,
          phoneVerified:
            localOnboardingRaw.phoneVerified ||
            Boolean(parsedMerchantObj.ownerPhone) ||
            Boolean(parsedAuthObj.token && parsedMerchantObj.merchantId && !migratedFromLegacyDemo),
        };
        setOnboardingState(hydratedOnboarding);
        onboardingRef.current = hydratedOnboarding;
        AsyncStorage.setItem(STORAGE_ONBOARDING_KEY, JSON.stringify(hydratedOnboarding)).catch(() => {});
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
      activateKeepAwakeAsync('soundbox-counter').catch(() => {});
    } else {
      deactivateKeepAwake('soundbox-counter').catch(() => {});
    }
  }, [hydrated, settings.keepScreenAwake, settings.isSoundboxActive]);

  const persistAuth = useCallback(async (next: AuthSessionState) => {
    setAuthSession(next);
    authRef.current = next;
    await AsyncStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(next));
  }, []);

  const flushPendingIngest = useCallback(async () => {
    if (settingsRef.current.deviceRole !== 'owner') return;
    if (isNativeAndroidListenerAvailable()) {
      const pendingNative = await drainPendingNativeTransactions();
      for (const item of pendingNative) {
        if (item.source === 'cloud-sync') continue;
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

    if (
      (!activeMerchantId ||
        activeMerchantId === 'demo-merchant' ||
        activeMerchantId.startsWith('local_') ||
        !activeToken) &&
      merchantRef.current.vpa.includes('@') &&
      pinBlockedVpaRef.current !== merchantRef.current.vpa.trim().toLowerCase()
    ) {
      try {
        const resolved = await resolveQrChannelOnServer(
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
            deviceId: authRef.current.deviceId || undefined,
          },
          activeToken
        );
        activeMerchantId = resolved.merchant.merchantId;
        activeToken = resolved.token;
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
        setMerchant(mergedMerchant);
        setSyncError(null);
        AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => {});
      } catch {
        return;
      }
    }

    if (!activeMerchantId || activeMerchantId === 'demo-merchant' || activeMerchantId.startsWith('local_')) {
      return;
    }

    const remaining: PaymentTransaction[] = [];
    for (const tx of pendingIngestRef.current) {
      const targetMerchantId =
        !tx.merchantId || tx.merchantId === 'demo-merchant' || tx.merchantId.startsWith('local_')
          ? activeMerchantId
          : tx.merchantId;
      try {
        await ingestAndroidTransaction(
          settingsRef.current.backendUrl,
          {
            merchantId: targetMerchantId,
            amount: tx.amount,
            payerName: tx.payerName,
            payerVpa: tx.payerVpa,
            appName: tx.appName,
            utr: tx.utr,
            rawText: tx.rawText,
            createdAt: tx.createdAt,
          },
          activeToken
        );
      } catch {
        remaining.push(tx);
      }
    }
    pendingIngestRef.current = remaining;
    setPendingSyncCount(remaining.length);
    AsyncStorage.setItem(STORAGE_PENDING_INGEST_KEY, JSON.stringify(remaining)).catch(() => {});
  }, [persistAuth]);

  const queueAndroidIngest = useCallback(
    async (tx: PaymentTransaction) => {
      if (settingsRef.current.deviceRole !== 'owner') return;
      pendingIngestRef.current = [...pendingIngestRef.current, tx];
      setPendingSyncCount(pendingIngestRef.current.length);
      await AsyncStorage.setItem(
        STORAGE_PENDING_INGEST_KEY,
        JSON.stringify(pendingIngestRef.current)
      ).catch(() => {});
      await flushPendingIngest();
    },
    [flushPendingIngest]
  );

  const handleIncomingTransaction = useCallback(
    async (tx: PaymentTransaction, announce = true, skipVoice = false) => {
      if (seenKeysRef.current.has(tx.id) || (tx.utr && seenKeysRef.current.has(tx.utr))) {
        return;
      }
      const cutoffMs = Date.now() - 90_000;
      recentTxSignaturesRef.current = recentTxSignaturesRef.current.filter((item) => {
        const ms = new Date(item.createdAt).getTime();
        return Number.isFinite(ms) && ms >= cutoffMs;
      });
      if (
        recentTxSignaturesRef.current.some((prev) => isNearDuplicatePayment(prev, tx)) ||
        transactionsRef.current.some((prev) => isNearDuplicatePayment(prev, tx))
      ) {
        seenKeysRef.current.add(tx.id);
        if (tx.utr) seenKeysRef.current.add(tx.utr);
        return;
      }

      seenKeysRef.current.add(tx.id);
      if (tx.utr) seenKeysRef.current.add(tx.utr);
      recentTxSignaturesRef.current.push(tx);
      transactionsRef.current = dedupeTransactionsList([tx, ...transactionsRef.current]).slice(0, 300);

      setTransactions((prev) => {
        const next = dedupeTransactionsList([tx, ...prev]).slice(0, 300);
        AsyncStorage.setItem(STORAGE_TRANSACTIONS_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });

      if (announce) {
        setLatestArrival(tx);
        if (arrivalTimerRef.current) clearTimeout(arrivalTimerRef.current);
        arrivalTimerRef.current = setTimeout(() => setLatestArrival(null), 7000);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {}
        );

        if (skipVoice) {
          if (settingsRef.current.isSoundboxActive) {
            setLastSpokenText(
              buildAnnouncementText({
                amount: tx.amount,
                appName: tx.appName,
                payerName: tx.payerName,
                language: settingsRef.current.language,
                announceAppName: settingsRef.current.announceAppName,
                announcePayerName: settingsRef.current.announcePayerName,
                announceThankYou: settingsRef.current.announceThankYou,
                thankYouMessage: settingsRef.current.thankYouMessage,
              })
            );
          }
        } else {
          const spoken = soundboxAudio.announceTransaction(tx, settingsRef.current);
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
      AsyncStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const authenticateOwner = useCallback(
    async (ownerPin?: string) => {
      const session = await createOwnerSession(settingsRef.current.backendUrl, {
        merchantId: merchantRef.current.merchantId,
        ownerPin,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
      });
      await persistAuth({ token: session.token, deviceId: session.device.deviceId });
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));
      await updateSettings({ deviceRole: 'owner' });
    },
    [persistAuth, updateSettings]
  );

  const requestOwnerOtp = useCallback(async (phone: string) => {
    return requestOtpOnServer(settingsRef.current.backendUrl, {
      phone,
      merchantId: merchantRef.current.merchantId,
    });
  }, []);

  const verifyOwnerOtp = useCallback(
    async (phone: string, otp: string, newPin?: string) => {
      const session = await verifyOtpOnServer(settingsRef.current.backendUrl, {
        phone,
        otp,
        merchantId: merchantRef.current.merchantId,
        ownerPin: newPin,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
      });
      await persistAuth({ token: session.token, deviceId: session.device.deviceId });
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));
      await updateSettings({ deviceRole: 'owner' });
    },
    [persistAuth, updateSettings]
  );

  const refreshFromServer = useCallback(async () => {
    const currentSettings = settingsRef.current;
    const currentMerchant = merchantRef.current;
    if (
      !currentMerchant.merchantId ||
      currentMerchant.merchantId === 'demo-merchant' ||
      currentMerchant.merchantId.startsWith('local_')
    ) {
      setIsSyncingInitial(false);
      return;
    }
    try {
      let token = authRef.current.token;
      if (!token && currentSettings.deviceRole === 'owner') {
        try {
          const session = await createOwnerSession(currentSettings.backendUrl, {
            merchantId: currentMerchant.merchantId,
            deviceName: currentSettings.deviceName,
            deviceId: authRef.current.deviceId || undefined,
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
          AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => {});
          if (currentSettings.deviceRole === 'cashier') {
            const mp = mergedMerchant.audioPrefs;
            const cashierSync: Partial<SoundboxSettings> = {
              ...(mergedMerchant.language ? { language: mergedMerchant.language as VoiceLanguageCode } : {}),
              ...(typeof mp?.announceThankYou === 'boolean' ? { announceThankYou: mp.announceThankYou } : {}),
              ...(typeof mp?.thankYouMessage === 'string' && mp.thankYouMessage ? { thankYouMessage: mp.thankYouMessage } : {}),
            };
            if (Object.keys(cashierSync).length > 0) {
              setSettings((prev) => {
                const next = { ...prev, ...cashierSync };
                AsyncStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
                return next;
              });
            }
          }
        }
      }
      const wasHydratedFromServer = hasLoadedInitialServerRef.current;
      hasLoadedInitialServerRef.current = true;
      setConnectedDevices(data.connectedDevices);
      setRegisteredDevices(data.registeredDevices);
      if (Array.isArray(data.transactions) && data.transactions.length > 0) {
        const nowMs = Date.now();
        const unseenRecent: PaymentTransaction[] = [];
        for (const item of data.transactions) {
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
          const merged = dedupeTransactionsList([...data.transactions, ...prev])
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 300);
          for (const item of merged) {
            seenKeysRef.current.add(item.id);
            if (item.utr) seenKeysRef.current.add(item.utr);
          }
          AsyncStorage.setItem(STORAGE_TRANSACTIONS_KEY, JSON.stringify(merged)).catch(() => {});
          return merged;
        });
      }
    } catch (err: any) {
      setSyncError(err?.message || 'Offline mode (server unreachable)');
    } finally {
      setIsSyncingInitial(false);
    }
  }, [persistAuth, flushPendingIngest, handleIncomingTransaction]);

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
        setTransactions((prev) => {
          const merged = dedupeTransactionsList([...prev, ...page.transactions]).sort((a, b) =>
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
    if (!hydrated || !merchant.merchantId || merchant.merchantId === 'demo-merchant' || merchant.merchantId.startsWith('local_')) {
      return;
    }
    void refreshFromServer();
    const pollTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void refreshFromServer();
      }
    }, 5000);
    return () => clearInterval(pollTimer);
  }, [hydrated, merchant.merchantId, authSession.token, refreshFromServer]);

  // Register notification permission, background FCM task & native FCM + Expo push tokens
  useEffect(() => {
    if (!hydrated || Platform.OS === 'web') return;

    void registerFcmBackgroundTask();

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
          await Notifications.deleteNotificationChannelAsync('soundbox-payments').catch(() => {});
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
          ).catch(() => {});
        }

        const expoTokenResp = await Notifications.getExpoPushTokenAsync().catch(() => null);
        if (expoTokenResp?.data) {
          await registerExpoPushToken(
            settingsRef.current.backendUrl,
            activeId,
            expoTokenResp.data,
            settingsRef.current.deviceName,
            authRef.current.token
          ).catch(() => {});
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
    setPermissionChecking(true);
    try {
      const [
        snap,
        statusFallback,
        boundFallback,
        smsFallback,
        redacted,
        batteryFallback,
        appNotifFallback,
        maxRes,
        langAvail,
        diagLog,
      ] = await Promise.all([
        getAndroidPermissionSnapshot(),
        getAndroidListenerStatus(),
        isAndroidListenerBound(),
        getAndroidSmsPermissionGranted(),
        getHasSeenSensitiveRedaction(),
        isBatteryOptimizationIgnored(),
        isAppNotificationsPermissionGranted(),
        getMediaVolumePercent().then((pct) => ({
          percent: pct,
          isFixed: false,
          dndBlocked: false,
        })),
        checkTtsLanguageAvailable(settingsRef.current.language),
        getRecentNotificationsDiagnostic(),
      ]);

      const status: AndroidListenerPermissionStatus = snap
        ? snap.notificationAccess
          ? 'authorized'
          : 'denied'
        : statusFallback;
      const bound = snap ? snap.listenerBound : boundFallback;
      const smsOk = snap ? snap.smsGranted : smsFallback;
      const batteryOff = snap ? snap.batteryUnrestricted : batteryFallback;
      const appNotifOk = snap ? snap.appNotificationsGranted : appNotifFallback;
      const overlayOk = snap ? snap.overlayGranted : false;
      const fgRunning = snap ? snap.foregroundServiceRunning : false;
      const manufacturer = snap?.manufacturer || '';
      const sdkInt =
        snap?.sdkInt ||
        (Platform.OS === 'android' && typeof Platform.Version === 'number'
          ? Platform.Version
          : 0);

      setAndroidListenerStatus(status);
      setIsListenerBound(bound);
      setSmsPermissionGranted(smsOk);
      setSensitiveRedactedSeen(redacted);
      setBatteryOptimizedOff(batteryOff);
      setAppNotificationsGranted(appNotifOk);
      setOverlayPermissionGranted(overlayOk);
      setForegroundServiceRunning(fgRunning);
      setDeviceManufacturer(manufacturer);
      setAndroidSdkInt(sdkInt);
      setMediaVolumePercent(maxRes.percent);
      setVolumeDndBlocked(maxRes.dndBlocked);
      setTtsLanguageAvailable(langAvail);
      setRecentNotificationsLog(diagLog);

      if (status === 'authorized' && !bound) {
        await requestAndroidListenerRebind();
      }

      const evaluated = evaluatePermissionDashboard({
        platform: Platform.OS,
        checking: false,
        isCashier: settingsRef.current.deviceRole === 'cashier',
        isSoundboxActive: settingsRef.current.isSoundboxActive,
        foregroundServiceEnabled: settingsRef.current.foregroundServiceEnabled,
        androidListenerStatus: status,
        isListenerBound: bound,
        batteryOptimizedOff: batteryOff,
        appNotificationsGranted: appNotifOk,
        overlayGranted: overlayOk,
        foregroundServiceRunning: fgRunning,
        smsPermissionGranted: smsOk,
        sensitiveRedactedSeen: redacted,
        socketState: 'disconnected',
        manufacturer,
        sdkInt,
      });

      const activeMerchantId = merchantRef.current.merchantId;
      const activeDeviceId = authRef.current.deviceId;
      const activeToken = authRef.current.token;
      const caps = evaluated.telemetry.backgroundCapabilities;
      const sig = `${activeMerchantId}|${activeDeviceId}|${evaluated.telemetry.permissionStatus}|${evaluated.telemetry.backgroundStatus}|${caps.batteryUnrestricted}|${caps.appNotificationsGranted}|${caps.overlayGranted}|${caps.listenerBound}|${caps.foregroundServiceRunning}|${caps.smsBackupGranted}|${settingsRef.current.deviceName}`;
      if (
        activeMerchantId &&
        !activeMerchantId.startsWith('local_') &&
        activeMerchantId !== 'demo-merchant' &&
        activeDeviceId &&
        activeToken &&
        lastTelemetrySigRef.current !== sig
      ) {
        lastTelemetrySigRef.current = sig;
        void sendDeviceTelemetry(
          settingsRef.current.backendUrl,
          {
            merchantId: activeMerchantId,
            deviceId: activeDeviceId,
            platform: Platform.OS,
            permissionStatus: evaluated.telemetry.permissionStatus,
            backgroundStatus: evaluated.telemetry.backgroundStatus,
            backgroundCapabilities: caps,
            deviceName: settingsRef.current.deviceName,
          },
          activeToken
        ).catch(() => {
          if (lastTelemetrySigRef.current === sig) {
            lastTelemetrySigRef.current = '';
          }
        });
      }
    } finally {
      setPermissionChecking(false);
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

    void (async () => {
      await Promise.all([
        syncSoundboxActiveToNative(settings.isSoundboxActive),
        syncAutoMaxVolumeToNative(settings.autoMaxVolume),
        syncUniversalListenToNative(settings.universalListenAllApps),
        syncWatchedPackagesToNative(effectivePackages),
        syncAddedQrConfigToNative({
          onlyAddedQr: Boolean(
            settings.onlyAddedQrAlerts && merchant.vpa && merchant.vpa.includes('@')
          ),
          vpa: merchant.vpa,
          businessName: merchant.businessName,
          accountLast4: merchant.linkedAccountLast4,
          allowedPackages: resolvedQrPackages,
        }),
        syncVoiceLanguageToNative(settings.language),
        syncUseSystemTtsDefaultsToNative(settings.useSystemTts ?? true),
        syncAudioPrefsToNative({
          rate: settings.speechRate,
          pitch: settings.speechPitch,
          playChime: settings.playChime,
          announceAppName: settings.announceAppName,
          announcePayerName: settings.announcePayerName,
          announcementVolume: settings.announcementVolume,
          repeatAnnouncement: settings.repeatAnnouncement,
          voiceName: settings.voiceName,
          announceThankYou: settings.announceThankYou,
          thankYouMessage: settings.thankYouMessage,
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
        settings.isSoundboxActive &&
        settings.foregroundServiceEnabled &&
        merchant.merchantId &&
        merchant.merchantId !== 'demo-merchant' &&
        !merchant.merchantId.startsWith('local_')
      ) {
        const started = await startAndroidForegroundService(
          merchant.businessName || 'Soundbox Pay'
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
        if (settingsRef.current.onlyAddedQrAlerts && merchantRef.current.vpa.includes('@')) {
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
        if (!nativeUploading) {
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
    settings.autoMaxVolume,
    settings.watchedPackages,
    settings.language,
    settings.speechRate,
    settings.speechPitch,
    settings.announcementVolume,
    settings.repeatAnnouncement,
    settings.useSystemTts,
    settings.announceThankYou,
    settings.thankYouMessage,
    settings.voiceName,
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
        const res = await resolveQrChannelOnServer(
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
  ]);

  const saveMerchantProfile = useCallback(
    async (
      updates: Partial<MerchantProfile> & { regeneratePairingCode?: boolean; ownerPin?: string }
    ) => {
      const prevMerchantSnapshot = merchantRef.current;
      const prevMerchantId = prevMerchantSnapshot.merchantId;
      const prevAuthSnapshot = authRef.current;
      const cleanNewVpa = (updates.vpa ?? prevMerchantSnapshot.vpa ?? '').trim();
      pinBlockedVpaRef.current = '';
      const vpaChanged = Boolean(
        updates.vpa &&
          updates.vpa.trim().toLowerCase() !== (prevMerchantSnapshot.vpa || '').trim().toLowerCase()
      );
      const hasExistingCloudMerchant = Boolean(
        prevMerchantSnapshot.merchantId &&
          prevMerchantSnapshot.merchantId !== 'demo-merchant' &&
          !prevMerchantSnapshot.merchantId.startsWith('local_')
      );
      const localMerchantId =
        vpaChanged
          ? `local_${cleanNewVpa.toLowerCase()}`
          : hasExistingCloudMerchant
            ? prevMerchantSnapshot.merchantId
            : cleanNewVpa.includes('@')
              ? `local_${cleanNewVpa.toLowerCase()}`
              : prevMerchantSnapshot.merchantId || '';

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
      AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(localNext)).catch(() => {});

      if (vpaChanged) {
        hasLoadedInitialServerRef.current = false;
        seenKeysRef.current.clear();
        setTransactions([]);
        setConnectedDevices([]);
        setRegisteredDevices([]);
        await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => {});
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
          const resolved = await resolveQrChannelOnServer(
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

          const hasExtendedProfileUpdates =
            updates.businessCategory !== undefined ||
            updates.ownerName !== undefined ||
            updates.businessAddress !== undefined ||
            updates.onboardingStep !== undefined ||
            updates.onboardingCompleted !== undefined ||
            updates.audioPrefs !== undefined ||
            updates.selectedApps !== undefined ||
            Boolean(localNext.businessCategory || localNext.ownerName || localNext.businessAddress || localNext.onboardingCompleted);
          let finalServerMerchant = resolved.merchant;
          if (hasExtendedProfileUpdates) {
            finalServerMerchant = await updateMerchantOnServer(
              settingsRef.current.backendUrl,
              {
                merchantId: resolved.merchant.merchantId,
                businessName: localNext.businessName || undefined,
                businessCategory: updates.businessCategory ?? (localNext.businessCategory || undefined),
                ownerName: updates.ownerName ?? (localNext.ownerName || undefined),
                businessAddress: updates.businessAddress ?? (localNext.businessAddress || undefined),
                onboardingStep: updates.onboardingStep ?? localNext.onboardingStep,
                onboardingCompleted: updates.onboardingCompleted ?? localNext.onboardingCompleted,
                audioPrefs: updates.audioPrefs ?? localNext.audioPrefs,
                selectedApps: updates.selectedApps ?? localNext.selectedApps,
              },
              resolved.token
            ).catch(() => resolved.merchant);
          }

          const mergedMerchant: MerchantProfile = {
            ...finalServerMerchant,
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
            await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => {});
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
            ).catch(() => {});
            throw err;
          }
          if (updates.pairingCode && (err?.status === 400 || err?.status === 409)) {
            setMerchant(prevMerchantSnapshot);
            AsyncStorage.setItem(
              STORAGE_MERCHANT_KEY,
              JSON.stringify(prevMerchantSnapshot)
            ).catch(() => {});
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
            businessCategory: updates.businessCategory,
            ownerName: updates.ownerName,
            businessAddress: updates.businessAddress,
            vpa: localNext.vpa || undefined,
            merchantCode: localNext.merchantCode,
            language: localNext.language,
            onboardingStep: updates.onboardingStep,
            onboardingCompleted: updates.onboardingCompleted,
            audioPrefs: updates.audioPrefs,
            selectedApps: updates.selectedApps,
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
        AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(mergedMerchant)).catch(() => {});
      } catch (err: any) {
        if (
          updates.pairingCode ||
          updates.regeneratePairingCode ||
          updates.ownerPin ||
          updates.onboardingCompleted
        ) {
          setMerchant(prevMerchantSnapshot);
          AsyncStorage.setItem(
            STORAGE_MERCHANT_KEY,
            JSON.stringify(prevMerchantSnapshot)
          ).catch(() => {});
          throw err;
        }
        setSyncError(`${err?.message || 'Offline'} — settings saved locally.`);
      }
    },
    [persistAuth, updateSettings, flushPendingIngest]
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
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        onlyAddedQrAlerts: true,
        deviceRole: 'owner',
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
    lastTelemetrySigRef.current = '';
    setMerchant(EMPTY_MERCHANT);
    await persistAuth({ token: null, deviceId: null });
    const resetOnboarding = createInitialOnboardingState();
    onboardingRef.current = resetOnboarding;
    setOnboardingState(resetOnboarding);
    await Promise.all([
      AsyncStorage.removeItem(STORAGE_MERCHANT_KEY),
      AsyncStorage.removeItem(STORAGE_AUTH_KEY),
      AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY),
      AsyncStorage.removeItem(STORAGE_PENDING_INGEST_KEY),
      AsyncStorage.removeItem(STORAGE_ONBOARDING_KEY),
    ]).catch(() => {});
    await updateSettings({
      hasCompletedOnboarding: false,
      isSoundboxActive: false,
      deviceRole: 'owner',
    });
  }, [persistAuth, updateSettings]);

  const updateOnboardingDraft = useCallback(async (partial: Partial<OnboardingState>) => {
    const next: OnboardingState = {
      ...onboardingRef.current,
      ...partial,
      updatedAt: new Date().toISOString(),
    };
    onboardingRef.current = next;
    setOnboardingState(next);
    await AsyncStorage.setItem(STORAGE_ONBOARDING_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const goToOnboardingStep = useCallback(
    async (step: OnboardingStep) => {
      await updateOnboardingDraft({ currentStep: step });
      if (
        merchantRef.current.merchantId &&
        !merchantRef.current.merchantId.startsWith('local_') &&
        authRef.current.token &&
        settingsRef.current.deviceRole === 'owner' &&
        step !== 'COMPLETED'
      ) {
        void updateMerchantOnServer(
          settingsRef.current.backendUrl,
          { merchantId: merchantRef.current.merchantId, onboardingStep: step },
          authRef.current.token
        ).catch(() => {});
      }
    },
    [updateOnboardingDraft]
  );

  const advanceOnboardingStep = useCallback(
    async (
      completedStep: OnboardingStep,
      nextStep: OnboardingStep,
      extra?: Partial<OnboardingState>
    ) => {
      const merged = markStepCompleted(
        { ...onboardingRef.current, ...(extra || {}) },
        completedStep,
        nextStep
      );
      onboardingRef.current = merged;
      setOnboardingState(merged);
      await AsyncStorage.setItem(STORAGE_ONBOARDING_KEY, JSON.stringify(merged)).catch(() => {});
      if (
        merchantRef.current.merchantId &&
        !merchantRef.current.merchantId.startsWith('local_') &&
        authRef.current.token &&
        settingsRef.current.deviceRole === 'owner' &&
        nextStep !== 'COMPLETED'
      ) {
        void updateMerchantOnServer(
          settingsRef.current.backendUrl,
          { merchantId: merchantRef.current.merchantId, onboardingStep: nextStep },
          authRef.current.token
        ).catch(() => {});
      }
    },
    []
  );

  const goBackOnboardingStep = useCallback(async () => {
    const prevStep = getPreviousOnboardingStep(
      onboardingRef.current.currentStep,
      onboardingRef.current
    );
    await goToOnboardingStep(prevStep);
  }, [goToOnboardingStep]);

  const requestMerchantOtpLogin = useCallback(async (phone: string, countryCode = '+91') => {
    return requestOtpOnServer(settingsRef.current.backendUrl, {
      phone,
      countryCode,
    });
  }, []);

  const verifyMerchantOtpLogin = useCallback(
    async (params: {
      phone: string;
      countryCode?: string;
      otp: string;
      merchantId?: string;
    }) => {
      const session = await verifyOtpOnServer(settingsRef.current.backendUrl, {
        phone: params.phone,
        countryCode: params.countryCode || '+91',
        otp: params.otp,
        merchantId: params.merchantId,
        deviceName: settingsRef.current.deviceName,
        deviceId: authRef.current.deviceId || undefined,
        platform: Platform.OS,
      });

      const nextAuth: AuthSessionState = {
        token: session.token,
        deviceId: session.device.deviceId,
      };
      authRef.current = nextAuth;
      await persistAuth(nextAuth);

      seenKeysRef.current.clear();
      recentTxSignaturesRef.current = [];
      setTransactions([]);
      await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => {});

      merchantRef.current = session.merchant;
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));

      const audioPrefs = session.merchant.audioPrefs || {};
      const syncedSettings: Partial<SoundboxSettings> = {
        deviceRole: 'owner',
        language: (session.merchant.language as VoiceLanguageCode) || settingsRef.current.language,
        ...(typeof audioPrefs.speechRate === 'number' ? { speechRate: audioPrefs.speechRate } : {}),
        ...(typeof audioPrefs.speechPitch === 'number' ? { speechPitch: audioPrefs.speechPitch } : {}),
        ...(typeof audioPrefs.announcementVolume === 'number'
          ? { announcementVolume: audioPrefs.announcementVolume }
          : {}),
        ...(typeof audioPrefs.playChime === 'boolean' ? { playChime: audioPrefs.playChime } : {}),
        ...(typeof audioPrefs.repeatAnnouncement === 'boolean'
          ? { repeatAnnouncement: audioPrefs.repeatAnnouncement }
          : {}),
        ...(typeof audioPrefs.announceAppName === 'boolean'
          ? { announceAppName: audioPrefs.announceAppName }
          : {}),
        ...(typeof audioPrefs.announcePayerName === 'boolean'
          ? { announcePayerName: audioPrefs.announcePayerName }
          : {}),
        ...(typeof audioPrefs.announceThankYou === 'boolean'
          ? { announceThankYou: audioPrefs.announceThankYou }
          : {}),
        ...(typeof audioPrefs.thankYouMessage === 'string' && audioPrefs.thankYouMessage
          ? { thankYouMessage: audioPrefs.thankYouMessage }
          : {}),
        ...(typeof audioPrefs.voiceName === 'string' ? { voiceName: audioPrefs.voiceName } : {}),
        ...(Array.isArray(session.merchant.selectedApps) && session.merchant.selectedApps.length > 0
          ? { watchedPackages: session.merchant.selectedApps, universalListenAllApps: false }
          : {}),
      };

      const listenerStatus = await getAndroidListenerStatus();
      setAndroidListenerStatus(listenerStatus);
      let nextStep: OnboardingStep = 'BUSINESS_PROFILE';
      const completedAlready = Boolean(session.merchant.onboardingCompleted);

      if (completedAlready) {
        if (Platform.OS === 'android' && listenerStatus === 'denied') {
          nextStep = 'NOTIFICATION_PERMISSION';
        } else {
          nextStep = 'COMPLETED';
        }
      } else if (session.merchant.onboardingStep && session.merchant.onboardingStep !== 'WELCOME') {
        nextStep = resolveResumedOnboardingStep({
          localState: { ...onboardingRef.current, currentStep: session.merchant.onboardingStep, phoneVerified: true },
          merchant: session.merchant,
          hasAuthToken: true,
          deviceRole: 'owner',
          localCompletedFlag: false,
        });
      }

      await updateSettings({
        ...syncedSettings,
        hasCompletedOnboarding: nextStep === 'COMPLETED',
        isSoundboxActive: nextStep === 'COMPLETED',
      });

      const nextOnboarding: OnboardingState = {
        ...onboardingRef.current,
        currentStep: nextStep,
        completedSteps:
          nextStep === 'COMPLETED'
            ? ['WELCOME', 'MOBILE_REGISTRATION', 'OTP_VERIFICATION', 'BUSINESS_PROFILE', 'LANGUAGE_SELECTION', 'NOTIFICATION_PERMISSION', 'PAYMENT_APP_CONFIGURATION', 'AUDIO_CONFIGURATION', 'SOUND_TEST']
            : ['WELCOME', 'MOBILE_REGISTRATION', 'OTP_VERIFICATION'],
        countryCode: params.countryCode || '+91',
        phone: params.phone,
        phoneVerified: true,
        isExistingUser: Boolean(session.isExistingUser),
        soundTestPassed: completedAlready,
        audioTested: completedAlready,
        updatedAt: new Date().toISOString(),
      };
      onboardingRef.current = nextOnboarding;
      setOnboardingState(nextOnboarding);
      await AsyncStorage.setItem(STORAGE_ONBOARDING_KEY, JSON.stringify(nextOnboarding)).catch(() => {});

      void refreshFromServer();
      void refreshAndroidDiagnostics();
      return {
        merchant: session.merchant,
        isExistingUser: Boolean(session.isExistingUser),
        nextStep,
      };
    },
    [persistAuth, updateSettings, refreshFromServer, refreshAndroidDiagnostics]
  );

  const completeOnboardingFlow = useCallback(async () => {
    const check = canCompleteOnboarding({
      state: onboardingRef.current,
      merchant: merchantRef.current,
      deviceRole: settingsRef.current.deviceRole,
    });
    if (!check.ok) {
      throw new Error(check.reason || 'Complete all mandatory onboarding steps first');
    }

    if (
      merchantRef.current.merchantId &&
      !merchantRef.current.merchantId.startsWith('local_') &&
      settingsRef.current.deviceRole === 'owner'
    ) {
      await saveMerchantProfile({
        onboardingStep: 'COMPLETED',
        onboardingCompleted: true,
        language: settingsRef.current.language,
        audioPrefs: {
          speechRate: settingsRef.current.speechRate,
          speechPitch: settingsRef.current.speechPitch,
          announcementVolume: settingsRef.current.announcementVolume,
          playChime: settingsRef.current.playChime,
          repeatAnnouncement: settingsRef.current.repeatAnnouncement,
          announceAppName: settingsRef.current.announceAppName,
          announcePayerName: settingsRef.current.announcePayerName,
          announceThankYou: settingsRef.current.announceThankYou,
          thankYouMessage: settingsRef.current.thankYouMessage,
          voiceName: settingsRef.current.voiceName,
        },
        selectedApps: settingsRef.current.watchedPackages,
      });
    }

    const doneState = markStepCompleted(
      onboardingRef.current,
      'SOUND_TEST',
      'COMPLETED'
    );
    onboardingRef.current = doneState;
    setOnboardingState(doneState);
    await AsyncStorage.setItem(STORAGE_ONBOARDING_KEY, JSON.stringify(doneState)).catch(() => {});
    await updateSettings({
      hasCompletedOnboarding: true,
      isSoundboxActive: true,
    });
  }, [saveMerchantProfile, updateSettings]);

  const speakReadyTestPhrase = useCallback(async () => {
    const text = 'Your Soundbox is ready.';
    setLastSpokenText(text);
    const ok = await soundboxAudio.speakCustomPhrase({
      text,
      fallbackEnglishText: text,
      language: settingsRef.current.language,
      rate: settingsRef.current.speechRate,
      pitch: settingsRef.current.speechPitch,
      playChime: settingsRef.current.playChime,
      volume: settingsRef.current.announcementVolume,
      repeatAnnouncement: false,
      voiceName: settingsRef.current.voiceName,
    });
    if (ok) {
      await updateOnboardingDraft({ audioTested: true });
    }
    return ok;
  }, [updateOnboardingDraft]);

  const pairWithMerchantCode = useCallback(
    async (code: string) => {
      const session = await pairByCodeOnServer(
        settingsRef.current.backendUrl,
        code,
        settingsRef.current.deviceName,
        authRef.current.deviceId || undefined
      );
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
      setTransactions([]);
      await AsyncStorage.removeItem(STORAGE_TRANSACTIONS_KEY).catch(() => {});

      merchantRef.current = session.merchant;
      setMerchant(session.merchant);
      await AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(session.merchant));

      settingsRef.current = {
        ...settingsRef.current,
        deviceRole: 'cashier',
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        onlyAddedQrAlerts: true,
      };
      await updateSettings({
        deviceRole: 'cashier',
        hasCompletedOnboarding: true,
        isSoundboxActive: true,
        onlyAddedQrAlerts: true,
      });
      await updateOnboardingDraft({
        authMode: 'cashier',
        currentStep: 'COMPLETED',
        completedSteps: ['WELCOME', 'COMPLETED'],
      });

      setIsSyncingInitial(true);
      await refreshFromServer();
      void refreshAndroidDiagnostics();
      return session.merchant;
    },
    [persistAuth, updateSettings, updateOnboardingDraft, refreshFromServer, refreshAndroidDiagnostics]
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

  const requestAppNotificationsAccess = useCallback(async () => {
    const ok = await requestAppNotificationsPermission();
    setAppNotificationsGranted(ok);
    if (!ok) {
      showToast(
        'If blocked, enable Notifications in Android App Settings.',
        'info'
      );
    } else {
      showToast('App notification permission granted', 'success');
    }
    void refreshAndroidDiagnostics();
    return ok;
  }, [refreshAndroidDiagnostics, showToast]);

  const openAppNotificationPolicySettings = useCallback(async () => {
    await openAppNotificationSettings();
  }, []);

  const openOverlaySettings = useCallback(async () => {
    await openOverlayPermissionSettings();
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
  const isSignedIn = Boolean(
    hydrated &&
      merchant.merchantId &&
      !merchant.merchantId.startsWith('local_') &&
      (Boolean(merchant.vpa && merchant.vpa.includes('@')) ||
        Boolean(merchant.onboardingCompleted) ||
        settings.hasCompletedOnboarding ||
        onboardingState.currentStep === 'COMPLETED')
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
    permissionChecking,
    appNotificationsGranted,
    overlayPermissionGranted,
    foregroundServiceRunning,
    deviceManufacturer,
    androidSdkInt,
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
    onboardingState,
    updateOnboardingDraft,
    goToOnboardingStep,
    advanceOnboardingStep,
    goBackOnboardingStep,
    requestMerchantOtpLogin,
    verifyMerchantOtpLogin,
    completeOnboardingFlow,
    speakReadyTestPhrase,
    updateSettings,
    saveMerchantProfile,
    signInWithQr,
    signOut,
    authenticateOwner,
    requestOwnerOtp,
    verifyOwnerOtp,
    pairWithMerchantCode,
    revokeRegisteredDevice,
    refreshFromServer,
    loadMoreTransactions,
    exportCsvReport,
    simulatePayment,
    replayTransactionVoice,
    stopVoiceAlerts,
    playChimeTest,
    testSampleAnnouncement,
    ingestLocalNotificationTest,
    refreshAndroidDiagnostics,
    refreshDiagnosticLog,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    requestSmsBackupAccess,
    rebindAndroidListener,
    requestBatteryWhitelist,
    requestAppNotificationsAccess,
    openAppNotificationPolicySettings,
    openOverlaySettings,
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
