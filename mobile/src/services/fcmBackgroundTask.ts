import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { PaymentTransaction, SoundboxSettings } from '../types/soundbox';
import { soundboxAudio } from './soundboxAudio';
import { buildAnnouncementText } from '../utils/voiceTemplates';
import { isNearDuplicatePayment } from '../utils/upiParser';
import {
  SUBSCRIPTION_TRIAL_ENABLED,
  reconcileSubscriptionState,
} from '../utils/subscription';
import {
  isNativeAndroidListenerAvailable,
  speakViaNativeAndroid,
  syncBackendConfigToNative,
  syncBranchNoteToNative,
  tryClaimRemotePayment,
} from './androidNotificationListener';
import {
  fetchCashierAssignmentOnServer,
  getDefaultBackendUrl,
} from './soundboxApi';

export const BACKGROUND_NOTIFICATION_TASK = 'SOUNDBOX_FCM_BACKGROUND_TASK';

const STORAGE_SETTINGS_KEY = 'soundbox.settings.v1';
const STORAGE_TRANSACTIONS_KEY = 'soundbox.transactions.v1';
const STORAGE_MERCHANT_KEY = 'soundbox.merchant.v1';
const STORAGE_AUTH_KEY = 'soundbox.auth.v1';
const STORAGE_SAVED_QRS_KEY = '@soundbox/saved_qrs_v1';

function parseJsonObjectSafe(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function extractPaymentFromRemoteData(
  rawData: Record<string, unknown> | null | undefined
): PaymentTransaction | null {
  if (!rawData) return null;

  const bodyObj = parseJsonObjectSafe(rawData.body);
  const type = String(rawData.type || bodyObj?.type || '').trim();
  if (type !== 'PAYMENT_RECEIVED') return null;

  const nestedTx =
    parseJsonObjectSafe(rawData.transaction) ||
    parseJsonObjectSafe(bodyObj?.transaction);

  const sourceObj: Record<string, unknown> = {
    ...(bodyObj || {}),
    ...(nestedTx || {}),
  };
  for (const [key, value] of Object.entries(rawData)) {
    if (key === 'transaction' || key === 'body') continue;
    if (value !== undefined && value !== null && value !== '') {
      sourceObj[key] = value;
    }
  }

  const amount = Number(sourceObj.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const utr = String(sourceObj.utr || `FCM${Date.now().toString().slice(-9)}`);
  return {
    id: String(sourceObj.txId || sourceObj.id || `fcm_${utr}`),
    merchantId: String(sourceObj.merchantId || ''),
    amount,
    currency: String(sourceObj.currency || 'INR'),
    payerName: String(sourceObj.payerName || 'Customer'),
    payerVpa: String(sourceObj.payerVpa || ''),
    appName: String(sourceObj.appName || 'UPI'),
    source: String(sourceObj.source || 'fcm-push'),
    utr,
    status: 'SUCCESS',
    ...(sourceObj.branchNote ? { branchNote: String(sourceObj.branchNote) } : {}),
    createdAt: String(sourceObj.createdAt || new Date().toISOString()),
  };
}

let cachedNotifications: typeof import('expo-notifications') | null | undefined;
function getNotificationsModule(): typeof import('expo-notifications') | null {
  if (cachedNotifications !== undefined) return cachedNotifications;
  if (Platform.OS === 'android') {
    try {
      const ConstantsMod = require('expo-constants').default as
        | { appOwnership?: string; executionEnvironment?: string }
        | undefined;
      if (
        ConstantsMod?.appOwnership === 'expo' ||
        String(ConstantsMod?.executionEnvironment) === 'storeClient'
      ) {
        cachedNotifications = null;
        return null;
      }
    } catch {
      // Ignore if expo-constants is unavailable
    }
  }
  try {
    cachedNotifications = require('expo-notifications') as typeof import('expo-notifications');
  } catch {
    cachedNotifications = null;
  }
  return cachedNotifications;
}

const _Notifications = getNotificationsModule();

if (Platform.OS !== 'web' && _Notifications) {
  TaskManager.defineTask<import('expo-notifications').NotificationTaskPayload>(
    BACKGROUND_NOTIFICATION_TASK,
    async ({ data, error }) => {
      if (error || !data || 'actionIdentifier' in data) {
        return _Notifications.BackgroundNotificationTaskResult.NoData;
      }

      const payloadData = (data as { data?: Record<string, unknown> }).data;
      const tx = extractPaymentFromRemoteData(payloadData);
      if (!tx) {
        return _Notifications.BackgroundNotificationTaskResult.NoData;
      }

      try {
        const [sRaw, tRaw, mRaw, authRaw, savedRaw] = await Promise.all([
          AsyncStorage.getItem(STORAGE_SETTINGS_KEY),
          AsyncStorage.getItem(STORAGE_TRANSACTIONS_KEY),
          AsyncStorage.getItem(STORAGE_MERCHANT_KEY),
          AsyncStorage.getItem(STORAGE_AUTH_KEY),
          AsyncStorage.getItem(STORAGE_SAVED_QRS_KEY),
        ]);

        let storedMerchant = mRaw ? JSON.parse(mRaw) : null;
        if (!storedMerchant?.merchantId || !storedMerchant?.vpa) {
          return _Notifications.BackgroundNotificationTaskResult.NoData;
        }

        const settings: Partial<SoundboxSettings> = sRaw ? JSON.parse(sRaw) : {};
        const parsedAuth = authRaw ? JSON.parse(authRaw) : null;
        let existingTx: PaymentTransaction[] = tRaw ? JSON.parse(tRaw) : [];

        if (tx.merchantId && storedMerchant.merchantId !== tx.merchantId) {
          if (settings.deviceRole === 'cashier') {
            if (!parsedAuth?.token) {
              return _Notifications.BackgroundNotificationTaskResult.NoData;
            }
            const backendUrl = settings.backendUrl || getDefaultBackendUrl();
            const assigned = await fetchCashierAssignmentOnServer(
              backendUrl,
              parsedAuth.token,
              parsedAuth.deviceId
            ).catch(() => null);
            if (!assigned?.merchant?.merchantId || assigned.merchant.merchantId !== tx.merchantId) {
              return _Notifications.BackgroundNotificationTaskResult.NoData;
            }
            storedMerchant = assigned.merchant;
            const nextToken = assigned.token || parsedAuth.token;
            const nextDeviceId = assigned.device?.deviceId || parsedAuth.deviceId || null;
            const assignedSavedQr = [
              {
                id: (assigned.merchant.vpa || assigned.merchant.merchantId).trim().toLowerCase(),
                merchantId: assigned.merchant.merchantId,
                vpa: assigned.merchant.vpa,
                businessName: assigned.merchant.businessName,
                merchantCode: assigned.merchant.merchantCode || '',
                rawQrUri: assigned.merchant.rawQrUri || '',
                linkedAccountLast4: assigned.merchant.linkedAccountLast4 || '',
                qrAllowedPackages: assigned.merchant.qrAllowedPackages,
                branchNote: assigned.merchant.branchNote || '',
                createdAt: new Date().toISOString(),
              },
            ];
            existingTx = [];
            await Promise.all([
              AsyncStorage.setItem(STORAGE_MERCHANT_KEY, JSON.stringify(assigned.merchant)),
              AsyncStorage.setItem(
                STORAGE_AUTH_KEY,
                JSON.stringify({ token: nextToken, deviceId: nextDeviceId })
              ),
              AsyncStorage.setItem(STORAGE_SAVED_QRS_KEY, JSON.stringify(assignedSavedQr)),
              AsyncStorage.setItem(STORAGE_TRANSACTIONS_KEY, JSON.stringify([])),
              syncBackendConfigToNative({
                backendUrl,
                merchantId: assigned.merchant.merchantId,
                authToken: nextToken,
                deviceRole: 'cashier',
                deviceName: settings.deviceName || 'Counter Android',
                deviceId: nextDeviceId,
              }),
              syncBranchNoteToNative(assigned.merchant.branchNote || ''),
            ]);
            if (!tx.branchNote && assigned.merchant.branchNote) {
              tx.branchNote = assigned.merchant.branchNote;
            }
          } else {
            let savedList: Array<{ merchantId?: string; branchNote?: string }> = [];
            try {
              const parsedSaved = savedRaw ? JSON.parse(savedRaw) : [];
              if (Array.isArray(parsedSaved)) savedList = parsedSaved;
            } catch {
              savedList = [];
            }
            const matchedSaved = savedList.find(
              (item) => item?.merchantId && item.merchantId === tx.merchantId
            );
            if (!matchedSaved) {
              return _Notifications.BackgroundNotificationTaskResult.NoData;
            }
            if (!tx.branchNote && matchedSaved.branchNote) {
              tx.branchNote = matchedSaved.branchNote;
            }
          }
        }

        const isDuplicate = existingTx.some(
          (item) =>
            item.id === tx.id ||
            (tx.utr && item.utr === tx.utr) ||
            isNearDuplicatePayment(item, tx)
        );
        if (isDuplicate) {
          return _Notifications.BackgroundNotificationTaskResult.NoData;
        }

        if (isNativeAndroidListenerAvailable()) {
          const claimed = await tryClaimRemotePayment(
            tx.utr,
            tx.amount,
            tx.id,
            tx.appName,
            tx.payerName
          );
          if (!claimed) {
            return _Notifications.BackgroundNotificationTaskResult.NoData;
          }
        }

        const isLockedCashier =
          settings.deviceRole === 'cashier' && Boolean(settings.cashierHideTotals);
        const cutoffIso = isLockedCashier
          ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
          : '';
        const updatedTx = [tx, ...existingTx]
          .filter((item) => !cutoffIso || (item?.createdAt || '') >= cutoffIso)
          .slice(0, 300);
        await AsyncStorage.setItem(STORAGE_TRANSACTIONS_KEY, JSON.stringify(updatedTx));

        const isSubscriptionExpired =
          SUBSCRIPTION_TRIAL_ENABLED &&
          reconcileSubscriptionState(settings.subscription, new Date()).status ===
            'expired';

        if (!isSubscriptionExpired && (isLockedCashier || settings.isSoundboxActive !== false)) {
          const lang = settings.language ?? 'hi-IN';
          const playChime = settings.playChime ?? true;
          const rate = settings.speechRate ?? 0.95;
          const pitch = settings.speechPitch ?? 1.0;
          const announceAppName = settings.announceAppName ?? true;
          const announcePayerName = settings.announcePayerName ?? false;
          const voiceProfileId = settings.voiceProfileId;

          if (isNativeAndroidListenerAvailable()) {
            const localized = buildAnnouncementText({
              amount: tx.amount,
              appName: tx.appName,
              payerName: tx.payerName,
              language: lang,
              announceAppName,
              announcePayerName,
            });
            const fallbackEn = buildAnnouncementText({
              amount: tx.amount,
              appName: tx.appName,
              payerName: tx.payerName,
              language: 'en-IN',
              announceAppName,
              announcePayerName,
            });
            const spokenNative = await speakViaNativeAndroid({
              text: localized,
              fallbackEnglishText: fallbackEn,
              languageTag: lang,
              rate,
              pitch,
              playChime,
            });
            if (!spokenNative) {
              soundboxAudio.announceTransaction(tx, {
                isSoundboxActive: true,
                playChime,
                language: lang,
                speechRate: rate,
                speechPitch: pitch,
                voiceProfileId,
                announceAppName,
                announcePayerName,
              });
            }
          } else {
            soundboxAudio.announceTransaction(tx, {
              isSoundboxActive: true,
              playChime,
              language: lang,
              speechRate: rate,
              speechPitch: pitch,
              voiceProfileId,
              announceAppName,
              announcePayerName,
            });
          }
        }

        return _Notifications.BackgroundNotificationTaskResult.NewData;
      } catch {
        return _Notifications.BackgroundNotificationTaskResult.Failed;
      }
    }
  );
}

let taskRegistered = false;

export async function registerFcmBackgroundTask(): Promise<void> {
  if (Platform.OS === 'web' || taskRegistered) return;
  const NotificationsMod = getNotificationsModule();
  if (!NotificationsMod) return;
  try {
    await NotificationsMod.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK);
    taskRegistered = true;
  } catch {
    // Task registration is skipped on unsupported Expo Go environments
  }
}
