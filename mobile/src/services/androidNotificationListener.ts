import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import {
  AndroidListenerPermissionStatus,
  NotificationDiagnosticEntry,
} from '../types/soundbox';
import { parseUpiNotification, ParsedUpiNotification, SMS_NOTIFICATION_PACKAGES } from '../utils/upiParser';

interface NativeUpiListenerModule {
  isPermissionGranted: () => Promise<boolean>;
  isListenerBound?: () => Promise<boolean>;
  requestListenerRebind?: () => Promise<boolean>;
  openNotificationSettings: () => Promise<void>;
  openAppInfoSettings?: () => Promise<boolean>;
  setWatchedPackages: (packages: string[]) => Promise<void>;
  setUniversalListen?: (enabled: boolean) => Promise<void>;
  setSoundboxActive?: (active: boolean) => Promise<void>;
  setAutoMaxVolume?: (enabled: boolean) => Promise<void>;
  ensureMaxVolume?: (force: boolean) => Promise<{
    percent: number;
    current: number;
    max: number;
    isFixed: boolean;
    dndBlocked: boolean;
  }>;
  isNotificationPolicyAccessGranted?: () => Promise<boolean>;
  openNotificationPolicySettings?: () => Promise<boolean>;
  setVoiceLanguage?: (languageTag: string) => Promise<void>;
  setVoiceName?: (voiceName: string) => Promise<void>;
  setVoiceProfile?: (
    profileId: string,
    gender: string,
    fallbackPitch: number,
    variantIndex: number
  ) => Promise<void>;
  getAvailableTtsVoices?: () => Promise<NativeTtsVoiceInfo[]>;
  setAudioPrefs?: (
    rate: number,
    pitch: number,
    playChime: boolean,
    announceAppName: boolean,
    announcePayerName: boolean
  ) => Promise<void>;
  speakAnnouncement?: (
    text: string,
    fallbackEnglishText: string,
    languageTag: string,
    rate: number,
    pitch: number,
    playChime: boolean
  ) => Promise<boolean>;
  playChimeOnly?: () => Promise<boolean>;
  stopSpeaking?: () => Promise<boolean>;
  setBackendConfig?: (
    backendUrl: string,
    merchantId: string,
    authToken: string,
    deviceRole: string,
    deviceName?: string,
    deviceId?: string
  ) => Promise<void>;
  setBranchNote?: (branchNote: string) => Promise<void>;
  setQrRoster?: (qrsJson: string) => Promise<void>;
  getNativeWsState?: () => Promise<string>;
  tryClaimRemotePayment?: (
    utr: string,
    amount: number,
    txId?: string,
    appName?: string,
    payerName?: string
  ) => Promise<boolean>;
  isTtsLanguageAvailable?: (languageTag: string) => Promise<boolean>;
  openTtsInstallSettings?: () => Promise<boolean>;
  startForegroundService?: (businessName: string) => Promise<boolean>;
  stopForegroundService?: () => Promise<boolean>;
  isForegroundServiceRunning?: () => Promise<boolean>;
  getFcmToken?: () => Promise<string | null>;
  isBatteryOptimizationIgnored?: () => Promise<boolean>;
  requestIgnoreBatteryOptimization?: () => Promise<boolean>;
  getMediaVolumePercent?: () => Promise<number>;
  getInstalledPaymentApps?: () => Promise<InstalledPaymentApp[]>;
  drainPendingNativeTransactions?: () => Promise<string>;
  getRecentNotificationsDiagnostic?: () => Promise<string>;
}

const nativeModule = NativeModules.UpiNotificationListener as
  | NativeUpiListenerModule
  | undefined;

export function isNativeAndroidListenerAvailable(): boolean {
  return Platform.OS === 'android' && Boolean(nativeModule);
}

export function isNativeSpeechAvailable(): boolean {
  return Platform.OS === 'android' && Boolean(nativeModule?.speakAnnouncement);
}

export async function getAndroidListenerStatus(): Promise<AndroidListenerPermissionStatus> {
  if (Platform.OS !== 'android') {
    return 'unsupported_ios';
  }
  if (!nativeModule) {
    return 'unsupported_expo_go';
  }
  try {
    const granted = await nativeModule.isPermissionGranted();
    return granted ? 'authorized' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function isAndroidListenerBound(): Promise<boolean> {
  if (!nativeModule?.isListenerBound) return false;
  try {
    return await nativeModule.isListenerBound();
  } catch {
    return false;
  }
}

export async function requestAndroidListenerRebind(): Promise<boolean> {
  if (!nativeModule?.requestListenerRebind) return false;
  try {
    return await nativeModule.requestListenerRebind();
  } catch {
    return false;
  }
}

export async function requestAndroidNotificationAccess(): Promise<boolean> {
  if (!nativeModule) return false;
  try {
    await nativeModule.openNotificationSettings();
    return true;
  } catch {
    return false;
  }
}

export interface InstalledPaymentApp {
  packageName: string;
  label: string;
  iconDataUri?: string;
  isDefault?: boolean;
}

export async function getInstalledPaymentApps(): Promise<InstalledPaymentApp[]> {
  if (!nativeModule?.getInstalledPaymentApps) return [];
  try {
    const rows = await nativeModule.getInstalledPaymentApps();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function openAndroidAppInfoSettings(): Promise<boolean> {
  if (!nativeModule?.openAppInfoSettings) return false;
  try {
    return await nativeModule.openAppInfoSettings();
  } catch {
    return false;
  }
}

export async function syncWatchedPackagesToNative(packages: string[]): Promise<void> {
  if (!nativeModule?.setWatchedPackages) return;
  try {
    await nativeModule.setWatchedPackages(packages);
  } catch {
    // Ignore
  }
}

export async function syncUniversalListenToNative(enabled: boolean): Promise<void> {
  if (!nativeModule?.setUniversalListen) return;
  try {
    await nativeModule.setUniversalListen(enabled);
  } catch {
    // Ignore
  }
}

export async function syncSoundboxActiveToNative(active: boolean): Promise<void> {
  if (!nativeModule?.setSoundboxActive) return;
  try {
    await nativeModule.setSoundboxActive(active);
  } catch {
    // Ignore
  }
}

export async function syncAutoMaxVolumeToNative(enabled: boolean): Promise<void> {
  if (!nativeModule?.setAutoMaxVolume) return;
  try {
    await nativeModule.setAutoMaxVolume(enabled);
  } catch {
    // Ignore
  }
}

export async function ensureMaxMediaVolume(force = false): Promise<{
  percent: number;
  isFixed: boolean;
  dndBlocked: boolean;
}> {
  if (!nativeModule?.ensureMaxVolume) {
    const pct = await getMediaVolumePercent();
    return { percent: pct, isFixed: false, dndBlocked: false };
  }
  try {
    const res = await nativeModule.ensureMaxVolume(force);
    return {
      percent: res.percent,
      isFixed: res.isFixed,
      dndBlocked: res.dndBlocked,
    };
  } catch {
    return { percent: 100, isFixed: false, dndBlocked: false };
  }
}

export async function openDndPolicySettings(): Promise<boolean> {
  if (!nativeModule?.openNotificationPolicySettings) return false;
  try {
    return await nativeModule.openNotificationPolicySettings();
  } catch {
    return false;
  }
}

export async function syncVoiceLanguageToNative(languageTag: string): Promise<void> {
  if (!nativeModule?.setVoiceLanguage) return;
  try {
    await nativeModule.setVoiceLanguage(languageTag);
  } catch {
    // Ignore
  }
}

export interface NativeTtsVoiceInfo {
  identifier: string;
  name?: string;
  language: string;
  quality?: string;
  isNetworkRequired?: boolean;
  features?: string[];
}

export async function syncVoiceNameToNative(voiceName?: string): Promise<void> {
  if (!nativeModule?.setVoiceName) return;
  try {
    await nativeModule.setVoiceName(voiceName || '');
  } catch {
    // Ignore
  }
}

export function hasNativeVoiceProfileSupport(): boolean {
  return Boolean(nativeModule?.setVoiceProfile);
}

export async function syncVoiceProfileToNative(
  profileId?: string,
  gender?: string,
  fallbackPitch?: number,
  variantIndex?: number
): Promise<void> {
  if (!nativeModule?.setVoiceProfile) return;
  try {
    await nativeModule.setVoiceProfile(
      profileId || '',
      gender || '',
      typeof fallbackPitch === 'number' && Number.isFinite(fallbackPitch)
        ? fallbackPitch
        : -1,
      typeof variantIndex === 'number' && Number.isFinite(variantIndex)
        ? Math.max(0, Math.floor(variantIndex))
        : 0
    );
  } catch {
    // Ignore
  }
}

export async function getAvailableNativeTtsVoices(): Promise<NativeTtsVoiceInfo[] | null> {
  if (!nativeModule?.getAvailableTtsVoices) return null;
  try {
    const res = await nativeModule.getAvailableTtsVoices();
    return Array.isArray(res) ? res : null;
  } catch {
    return null;
  }
}

export async function syncAudioPrefsToNative(prefs: {
  rate: number;
  pitch: number;
  playChime: boolean;
  announceAppName: boolean;
  announcePayerName: boolean;
}): Promise<void> {
  if (!nativeModule?.setAudioPrefs) return;
  try {
    await nativeModule.setAudioPrefs(
      prefs.rate,
      prefs.pitch,
      prefs.playChime,
      prefs.announceAppName,
      prefs.announcePayerName
    );
  } catch {
    // Ignore
  }
}

export async function speakViaNativeAndroid(params: {
  text: string;
  fallbackEnglishText: string;
  languageTag: string;
  rate: number;
  pitch: number;
  playChime: boolean;
}): Promise<boolean> {
  if (!nativeModule?.speakAnnouncement) return false;
  try {
    return await nativeModule.speakAnnouncement(
      params.text,
      params.fallbackEnglishText,
      params.languageTag,
      params.rate,
      params.pitch,
      params.playChime
    );
  } catch {
    return false;
  }
}

export async function playChimeViaNativeAndroid(): Promise<boolean> {
  if (!nativeModule?.playChimeOnly) return false;
  try {
    return await nativeModule.playChimeOnly();
  } catch {
    return false;
  }
}

export async function stopNativeAndroidSpeech(): Promise<void> {
  if (!nativeModule?.stopSpeaking) return;
  try {
    await nativeModule.stopSpeaking();
  } catch {
    // Ignore
  }
}

export async function syncBackendConfigToNative(params: {
  backendUrl: string;
  merchantId: string;
  authToken?: string | null;
  deviceRole: string;
  deviceName?: string;
  deviceId?: string | null;
}): Promise<void> {
  if (!nativeModule?.setBackendConfig) return;
  try {
    await nativeModule.setBackendConfig(
      params.backendUrl,
      params.merchantId,
      params.authToken || '',
      params.deviceRole,
      params.deviceName || 'Android Device',
      params.deviceId || ''
    );
  } catch {
    // Ignore
  }
}

export async function syncBranchNoteToNative(branchNote?: string): Promise<void> {
  if (!nativeModule?.setBranchNote) return;
  try {
    await nativeModule.setBranchNote(
      String(branchNote || '').replace(/\s+/g, ' ').trim().slice(0, 60)
    );
  } catch {
    // Ignore
  }
}

export async function getNativeWsState(): Promise<string> {
  if (!nativeModule?.getNativeWsState) return 'disconnected';
  try {
    return await nativeModule.getNativeWsState();
  } catch {
    return 'disconnected';
  }
}

export async function tryClaimRemotePayment(
  utr: string,
  amount: number,
  txId = '',
  appName = 'UPI',
  payerName = 'Customer'
): Promise<boolean> {
  if (!nativeModule?.tryClaimRemotePayment) return true;
  try {
    return await nativeModule.tryClaimRemotePayment(utr, amount, txId, appName, payerName);
  } catch {
    return true;
  }
}

export async function checkTtsLanguageAvailable(languageTag: string): Promise<boolean> {
  if (!nativeModule?.isTtsLanguageAvailable) return true;
  try {
    return await nativeModule.isTtsLanguageAvailable(languageTag);
  } catch {
    return true;
  }
}

export async function openTtsVoiceInstallSettings(): Promise<boolean> {
  if (!nativeModule?.openTtsInstallSettings) return false;
  try {
    return await nativeModule.openTtsInstallSettings();
  } catch {
    return false;
  }
}

export async function startAndroidForegroundService(businessName: string): Promise<boolean> {
  if (!nativeModule?.startForegroundService) return false;
  try {
    const res = await nativeModule.startForegroundService(businessName);
    return res !== false;
  } catch {
    return false;
  }
}

export async function stopAndroidForegroundService(): Promise<void> {
  if (!nativeModule?.stopForegroundService) return;
  try {
    await nativeModule.stopForegroundService();
  } catch {
    // Ignore
  }
}

export async function isAndroidForegroundServiceRunning(): Promise<boolean> {
  if (!nativeModule?.isForegroundServiceRunning) return false;
  try {
    return await nativeModule.isForegroundServiceRunning();
  } catch {
    return false;
  }
}

export async function getNativeFcmToken(): Promise<string | null> {
  if (!nativeModule?.getFcmToken) return null;
  try {
    const token = await nativeModule.getFcmToken();
    return typeof token === 'string' && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export function subscribeToFcmTokenRefresh(
  onToken: (token: string) => void
): () => void {
  if (!nativeModule) return () => { };
  const emitter = new NativeEventEmitter(NativeModules.UpiNotificationListener);
  const sub = emitter.addListener(
    'onSoundboxFcmTokenRefreshed',
    (event: { token?: string }) => {
      const clean = typeof event?.token === 'string' ? event.token.trim() : '';
      if (clean) {
        onToken(clean);
      }
    }
  );
  return () => sub.remove();
}

export async function isBatteryOptimizationIgnored(): Promise<boolean> {
  if (!nativeModule?.isBatteryOptimizationIgnored) return true;
  try {
    return await nativeModule.isBatteryOptimizationIgnored();
  } catch {
    return true;
  }
}

export async function requestIgnoreBatteryOptimization(): Promise<boolean> {
  if (!nativeModule?.requestIgnoreBatteryOptimization) return false;
  try {
    return await nativeModule.requestIgnoreBatteryOptimization();
  } catch {
    return false;
  }
}

export async function getMediaVolumePercent(): Promise<number> {
  if (!nativeModule?.getMediaVolumePercent) return 100;
  try {
    return await nativeModule.getMediaVolumePercent();
  } catch {
    return 100;
  }
}

export async function getRecentNotificationsDiagnostic(): Promise<NotificationDiagnosticEntry[]> {
  if (!nativeModule?.getRecentNotificationsDiagnostic) return [];
  try {
    const raw = await nativeModule.getRecentNotificationsDiagnostic();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export interface DrainedNativeTx {
  merchantId?: string;
  amount: number;
  payerName: string;
  payerVpa: string;
  appName: string;
  utr: string;
  rawText: string;
  branchNote?: string;
  source?: string;
  createdAt: number;
}

export interface NativeQrRosterEntry {
  merchantId: string;
  vpa: string;
  businessName: string;
  branchNote: string;
  authToken: string;
  linkedAccountLast4?: string;
  preferredPackages?: string[];
}

export async function syncQrRosterToNative(
  entries: NativeQrRosterEntry[]
): Promise<void> {
  if (!nativeModule?.setQrRoster) return;
  try {
    await nativeModule.setQrRoster(JSON.stringify(entries));
  } catch {
    // Ignore
  }
}

export async function drainPendingNativeTransactions(): Promise<DrainedNativeTx[]> {
  if (!nativeModule?.drainPendingNativeTransactions) return [];
  try {
    const raw = await nativeModule.drainPendingNativeTransactions();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function subscribeToAndroidUpiNotifications(
  watchedPackages: string[],
  onCreditPayment: (
    parsed: ParsedUpiNotification,
    alreadyAnnounced: boolean,
    packageName?: string,
    nativeUploading?: boolean
  ) => void,
  strictAllowlist = true
): () => void {
  if (!nativeModule) {
    return () => { };
  }

  const watchedLower = new Set(watchedPackages.map((p) => p.trim().toLowerCase()).filter(Boolean));
  const smsAllowed =
    watchedLower.has('sms.bank') ||
    Array.from(watchedLower).some((p) => SMS_NOTIFICATION_PACKAGES.has(p));

  const emitter = new NativeEventEmitter(NativeModules.UpiNotificationListener);
  const subscription = emitter.addListener(
    'onUpiNotificationPosted',
    (event: {
      packageName?: string;
      appLabel?: string;
      title?: string;
      body?: string;
      alreadyAnnounced?: boolean;
      utr?: string;
      nativeUploading?: boolean;
    }) => {
      const eventPkg = (event.packageName || '').trim().toLowerCase();
      if (strictAllowlist) {
        if (!eventPkg) return;
        const allowed =
          eventPkg === 'sms.bank' ? smsAllowed : watchedLower.has(eventPkg);
        if (!allowed) return;
      } else if (
        watchedLower.size > 0 &&
        eventPkg &&
        !watchedLower.has(eventPkg) &&
        !(eventPkg === 'sms.bank' && smsAllowed)
      ) {
        return;
      }
      const parsed = parseUpiNotification({
        packageName: event.packageName,
        title: event.title,
        body: event.body,
        appLabel: event.appLabel,
      });
      if (parsed.isPaymentCredit) {
        if (event.utr && event.utr.trim()) {
          parsed.utr = event.utr.trim();
        }
        onCreditPayment(
          parsed,
          Boolean(event.alreadyAnnounced),
          event.packageName,
          Boolean(event.nativeUploading)
        );
      }
    }
  );

  return () => {
    subscription.remove();
  };
}

export function subscribeToForegroundStopped(onStopped: () => void): () => void {
  if (!nativeModule) return () => { };
  const emitter = new NativeEventEmitter(NativeModules.UpiNotificationListener);
  const sub = emitter.addListener('onSoundboxForegroundStopped', onStopped);
  return () => sub.remove();
}

export function subscribeToVolumeChanged(onChanged: (percent: number) => void): () => void {
  if (!nativeModule) return () => { };
  const emitter = new NativeEventEmitter(NativeModules.UpiNotificationListener);
  const sub = emitter.addListener(
    'onSoundboxVolumeChanged',
    (event: { percent?: number }) => {
      if (typeof event?.percent === 'number') {
        onChanged(event.percent);
      }
    }
  );
  return () => sub.remove();
}

export function subscribeToNativeRemoteEvents(handlers: {
  onRemotePayment?: (tx: any, alreadyAnnounced: boolean) => void;
  onDevicePresence?: (devices: any[]) => void;
  onDeviceRevoked?: () => void;
  onDeviceAssignedQr?: (payload: any) => void;
  onDeviceSettingsUpdated?: (payload: { device?: any; hideTotals?: boolean }) => void;
  onWsStateChanged?: (state: 'connected' | 'connecting' | 'disconnected' | 'error') => void;
}): () => void {
  if (!nativeModule) return () => { };
  const emitter = new NativeEventEmitter(NativeModules.UpiNotificationListener);

  const subPay = emitter.addListener(
    'onRemotePaymentReceived',
    (event: { transactionJson?: string; alreadyAnnounced?: boolean }) => {
      if (!event?.transactionJson) return;
      try {
        const tx = JSON.parse(event.transactionJson);
        handlers.onRemotePayment?.(tx, Boolean(event.alreadyAnnounced));
      } catch {
        // Ignore invalid payload
      }
    }
  );

  const subPres = emitter.addListener(
    'onSoundboxDevicePresence',
    (event: { devicesJson?: string }) => {
      if (!event?.devicesJson) return;
      try {
        const devices = JSON.parse(event.devicesJson);
        if (Array.isArray(devices)) handlers.onDevicePresence?.(devices);
      } catch {
        // Ignore
      }
    }
  );

  const subRev = emitter.addListener('onSoundboxDeviceRevoked', () => {
    handlers.onDeviceRevoked?.();
  });

  const subAssign = emitter.addListener(
    'onSoundboxDeviceAssignedQr',
    (event: { payloadJson?: string }) => {
      if (!event?.payloadJson) return;
      try {
        const parsed = JSON.parse(event.payloadJson);
        handlers.onDeviceAssignedQr?.(parsed);
      } catch {
        // Ignore invalid payload
      }
    }
  );

  const subSettings = emitter.addListener(
    'onSoundboxDeviceSettingsUpdated',
    (event: { payloadJson?: string }) => {
      if (!event?.payloadJson) return;
      try {
        const parsed = JSON.parse(event.payloadJson);
        handlers.onDeviceSettingsUpdated?.(parsed);
      } catch {
        // Ignore invalid payload
      }
    }
  );

  const subState = emitter.addListener(
    'onSoundboxWsStateChanged',
    (event: { state?: string }) => {
      const s = event?.state;
      if (s === 'connected' || s === 'connecting' || s === 'disconnected' || s === 'error') {
        handlers.onWsStateChanged?.(s);
      }
    }
  );

  return () => {
    subPay.remove();
    subPres.remove();
    subRev.remove();
    subAssign.remove();
    subSettings.remove();
    subState.remove();
  };
}
