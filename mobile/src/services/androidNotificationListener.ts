import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { AndroidListenerPermissionStatus } from '../types/soundbox';
import { parseUpiNotification, ParsedUpiNotification } from '../utils/upiParser';

interface NativeUpiListenerModule {
  isPermissionGranted: () => Promise<boolean>;
  openNotificationSettings: () => Promise<void>;
  setWatchedPackages: (packages: string[]) => Promise<void>;
  setVoiceLanguage?: (languageTag: string) => Promise<void>;
  setBackendConfig?: (
    backendUrl: string,
    merchantId: string,
    authToken: string,
    deviceRole: string
  ) => Promise<void>;
  isTtsLanguageAvailable?: (languageTag: string) => Promise<boolean>;
  openTtsInstallSettings?: () => Promise<boolean>;
  startForegroundService?: (businessName: string) => Promise<boolean>;
  stopForegroundService?: () => Promise<boolean>;
  isBatteryOptimizationIgnored?: () => Promise<boolean>;
  requestIgnoreBatteryOptimization?: () => Promise<boolean>;
  getMediaVolumePercent?: () => Promise<number>;
  drainPendingNativeTransactions?: () => Promise<string>;
}

const nativeModule = NativeModules.UpiNotificationListener as
  | NativeUpiListenerModule
  | undefined;

export function isNativeAndroidListenerAvailable(): boolean {
  return Platform.OS === 'android' && Boolean(nativeModule);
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

export async function requestAndroidNotificationAccess(): Promise<boolean> {
  if (!nativeModule) return false;
  try {
    await nativeModule.openNotificationSettings();
    return true;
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

export async function syncVoiceLanguageToNative(languageTag: string): Promise<void> {
  if (!nativeModule?.setVoiceLanguage) return;
  try {
    await nativeModule.setVoiceLanguage(languageTag);
  } catch {
    // Ignore
  }
}

export async function syncBackendConfigToNative(params: {
  backendUrl: string;
  merchantId: string;
  authToken?: string | null;
  deviceRole: string;
}): Promise<void> {
  if (!nativeModule?.setBackendConfig) return;
  try {
    await nativeModule.setBackendConfig(
      params.backendUrl,
      params.merchantId,
      params.authToken || '',
      params.deviceRole
    );
  } catch {
    // Ignore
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

export async function startAndroidForegroundService(businessName: string): Promise<void> {
  if (!nativeModule?.startForegroundService) return;
  try {
    await nativeModule.startForegroundService(businessName);
  } catch {
    // Ignore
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

export interface DrainedNativeTx {
  amount: number;
  payerName: string;
  payerVpa: string;
  appName: string;
  utr: string;
  rawText: string;
  createdAt: number;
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
  onCreditPayment: (parsed: ParsedUpiNotification) => void
): () => void {
  if (!nativeModule) {
    return () => {};
  }

  const emitter = new NativeEventEmitter(NativeModules.UpiNotificationListener);
  const subscription = emitter.addListener(
    'onUpiNotificationPosted',
    (event: { packageName?: string; title?: string; body?: string }) => {
      if (
        watchedPackages.length > 0 &&
        event.packageName &&
        !watchedPackages.includes(event.packageName)
      ) {
        return;
      }
      const parsed = parseUpiNotification({
        packageName: event.packageName,
        title: event.title,
        body: event.body,
      });
      if (parsed.isPaymentCredit) {
        onCreditPayment(parsed);
      }
    }
  );

  return () => {
    subscription.remove();
  };
}

export function subscribeToForegroundStopped(onStopped: () => void): () => void {
  if (!nativeModule) return () => {};
  const emitter = new NativeEventEmitter(NativeModules.UpiNotificationListener);
  const sub = emitter.addListener('onSoundboxForegroundStopped', onStopped);
  return () => sub.remove();
}
