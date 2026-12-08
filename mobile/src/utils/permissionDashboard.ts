import type {
  AndroidListenerPermissionStatus,
  BackgroundCapabilities,
  SocketConnectionState,
} from '../types/soundbox';

export type PermissionItemStatus =
  | 'Enabled'
  | 'Not Enabled'
  | 'Optional'
  | 'Restricted'
  | 'Checking';

export type PermissionItemId =
  | 'notificationAccess'
  | 'batteryOptimization'
  | 'appNotifications'
  | 'displayOverApps'
  | 'backgroundStatus';

export interface PermissionDashboardItem {
  id: PermissionItemId;
  title: string;
  status: PermissionItemStatus;
  explanation: string;
  troubleshooting: string;
  actionLabel: string;
  secondaryActionLabel?: string;
  required: boolean;
}

export interface PermissionDashboardInput {
  platform: string;
  checking: boolean;
  isCashier: boolean;
  isSoundboxActive: boolean;
  foregroundServiceEnabled: boolean;
  androidListenerStatus: AndroidListenerPermissionStatus;
  isListenerBound: boolean;
  batteryOptimizedOff: boolean;
  appNotificationsGranted: boolean;
  overlayGranted: boolean;
  foregroundServiceRunning: boolean;
  smsPermissionGranted: boolean;
  sensitiveRedactedSeen: boolean;
  socketState: SocketConnectionState;
  manufacturer?: string;
  sdkInt?: number;
}

export interface EvaluatedPermissionDashboard {
  items: PermissionDashboardItem[];
  actionNeededCount: number;
  summarySubtitle: string;
  telemetry: {
    permissionStatus: 'authorized' | 'denied' | 'restricted' | 'unsupported';
    backgroundStatus: 'enabled' | 'restricted' | 'disabled';
    backgroundCapabilities: Required<BackgroundCapabilities>;
  };
}

export function getOemBatteryGuidance(manufacturer = ''): string {
  const m = manufacturer.trim().toLowerCase();
  if (m.includes('xiaomi') || m.includes('redmi') || m.includes('poco')) {
    return 'MIUI / HyperOS: Set Battery saver to "No restrictions" and enable Autostart in App Info so voice alerts keep running when locked.';
  }
  if (m.includes('oneplus') || m.includes('oppo') || m.includes('realme')) {
    return 'OxygenOS / ColorOS: Enable "Allow background activity" and "Auto launch" under App Info -> Battery usage.';
  }
  if (m.includes('vivo') || m.includes('iqoo')) {
    return 'Funtouch / OriginOS: Set Background power consumption management to "High background power usage".';
  }
  if (m.includes('samsung')) {
    return 'One UI: Set Battery to "Unrestricted" and remove Soundbox Pay from Sleeping / Deep sleeping apps.';
  }
  return 'Set Battery usage to "Unrestricted" so Android does not pause Soundbox alerts when the screen is off.';
}

export function evaluatePermissionDashboard(
  input: PermissionDashboardInput
): EvaluatedPermissionDashboard {
  const isAndroid = input.platform === 'android';
  const sdkInt = input.sdkInt || 0;
  const oemBatteryHint = getOemBatteryGuidance(input.manufacturer);

  if (input.checking) {
    return {
      items: [
        {
          id: 'notificationAccess',
          title: 'Notification Access',
          status: 'Checking',
          explanation:
            'Allows Soundbox Pay to read incoming UPI payment notifications locally.',
          troubleshooting: 'Verifying live Android NotificationListenerService status...',
          actionLabel: 'Recheck',
          required: !input.isCashier,
        },
        {
          id: 'batteryOptimization',
          title: 'Battery Optimization',
          status: 'Checking',
          explanation:
            'Controls whether Android can sleep the background soundbox service.',
          troubleshooting: 'Checking PowerManager battery restriction state...',
          actionLabel: 'Recheck',
          required: true,
        },
        {
          id: 'appNotifications',
          title: 'App Notification Permission',
          status: 'Checking',
          explanation:
            'Controls Soundbox’s own notifications on Android 13+, not incoming UPI alerts from other apps.',
          troubleshooting: 'Checking Android notification posting state...',
          actionLabel: 'Recheck',
          required: false,
        },
        {
          id: 'displayOverApps',
          title: 'Display Over Other Apps',
          status: 'Checking',
          explanation:
            'Optional permission only needed if a manufacturer blocks background audio playback.',
          troubleshooting: 'Checking overlay permission state...',
          actionLabel: 'Open Settings',
          required: false,
        },
        {
          id: 'backgroundStatus',
          title: 'Background Operation Status',
          status: 'Checking',
          explanation:
            'Reflects foreground service, listener binding, and live sync readiness.',
          troubleshooting: 'Evaluating background service readiness...',
          actionLabel: 'Check Again',
          required: true,
        },
      ],
      actionNeededCount: 0,
      summarySubtitle: 'Checking device permissions...',
      telemetry: {
        permissionStatus: 'unsupported',
        backgroundStatus: 'restricted',
        backgroundCapabilities: {
          batteryUnrestricted: input.batteryOptimizedOff,
          appNotificationsGranted: input.appNotificationsGranted,
          overlayGranted: input.overlayGranted,
          listenerBound: input.isListenerBound,
          foregroundServiceRunning: input.foregroundServiceRunning,
          smsBackupGranted: input.smsPermissionGranted,
        },
      },
    };
  }

  // 1. Notification Access
  let notifItem: PermissionDashboardItem;
  if (!isAndroid || input.isCashier) {
    notifItem = {
      id: 'notificationAccess',
      title: 'Notification Access',
      status: 'Optional',
      explanation: input.isCashier
        ? 'Not required in Cashier mode — live payments sync from your shop owner phone.'
        : 'Android NotificationListenerService is only available on Android builds.',
      troubleshooting: input.isCashier
        ? 'Cashier phones stay read-only and never capture UPI notifications locally.'
        : 'Install on Android to enable local notification reading.',
      actionLabel: isAndroid ? 'Open Settings' : '',
      required: false,
    };
  } else if (input.androidListenerStatus === 'unsupported_expo_go') {
    notifItem = {
      id: 'notificationAccess',
      title: 'Notification Access',
      status: 'Restricted',
      explanation:
        'Reads incoming UPI payment notifications using Android NotificationListenerService.',
      troubleshooting:
        'Expo Go does not support native NotificationListenerService. Install the APK / development build.',
      actionLabel: 'App Info',
      required: true,
    };
  } else if (input.androidListenerStatus === 'denied') {
    notifItem = {
      id: 'notificationAccess',
      title: 'Notification Access',
      status: 'Not Enabled',
      explanation:
        'Required to read incoming payment confirmations from GPay, PhonePe, Paytm, and BHIM locally.',
      troubleshooting:
        'For APK installs on Android 13+: If Soundbox UPI Listener is greyed out, tap "App Info" -> ⋮ (top right) -> "Allow restricted settings" first.',
      actionLabel: 'Enable Access',
      secondaryActionLabel: 'App Info',
      required: true,
    };
  } else if (!input.isListenerBound) {
    notifItem = {
      id: 'notificationAccess',
      title: 'Notification Access',
      status: 'Restricted',
      explanation:
        'Access is enabled in Android Settings, but the OS paused service binding.',
      troubleshooting:
        'Tap Reconnect to ask Android to rebind NotificationListenerService, or toggle Soundbox UPI Listener off and back on.',
      actionLabel: 'Reconnect',
      secondaryActionLabel: 'Open Settings',
      required: true,
    };
  } else {
    notifItem = {
      id: 'notificationAccess',
      title: 'Notification Access',
      status: 'Enabled',
      explanation:
        'Soundbox UPI Listener is active via Android NotificationListenerService.',
      troubleshooting: input.sensitiveRedactedSeen
        ? 'Android hid a bank notification as sensitive content. Enable Direct Bank SMS Backup below for redundant reliability.'
        : 'Only payment confirmations are parsed locally; chats and OTPs are ignored.',
      actionLabel: 'Open Settings',
      required: true,
    };
  }

  // 2. Battery Optimization
  let batteryItem: PermissionDashboardItem;
  if (!isAndroid) {
    batteryItem = {
      id: 'batteryOptimization',
      title: 'Battery Optimization',
      status: 'Optional',
      explanation: 'Managed automatically by this platform.',
      troubleshooting: 'Android PowerManager exemptions apply on Android devices.',
      actionLabel: '',
      required: false,
    };
  } else if (input.batteryOptimizedOff) {
    batteryItem = {
      id: 'batteryOptimization',
      title: 'Battery Optimization',
      status: 'Enabled',
      explanation:
        'Soundbox Pay is unrestricted so Android will not kill voice alerts while idle.',
      troubleshooting: oemBatteryHint,
      actionLabel: 'Battery Settings',
      required: true,
    };
  } else {
    batteryItem = {
      id: 'batteryOptimization',
      title: 'Battery Optimization',
      status: 'Restricted',
      explanation:
        'Battery restrictions may pause listener binding or delay real-time UPI announcements.',
      troubleshooting: oemBatteryHint,
      actionLabel: 'Disable Optimization',
      secondaryActionLabel: 'App Info',
      required: true,
    };
  }

  // 3. App Notification Permission (Android 13+ POST_NOTIFICATIONS)
  let appNotifItem: PermissionDashboardItem;
  if (!isAndroid) {
    appNotifItem = {
      id: 'appNotifications',
      title: 'App Notification Permission',
      status: 'Optional',
      explanation:
        'Controls Soundbox’s own notifications on Android 13+, not incoming UPI alerts from payment apps.',
      troubleshooting: 'Not required on this platform.',
      actionLabel: '',
      required: false,
    };
  } else if (sdkInt > 0 && sdkInt < 33) {
    appNotifItem = {
      id: 'appNotifications',
      title: 'App Notification Permission',
      status: input.appNotificationsGranted ? 'Enabled' : 'Not Enabled',
      explanation:
        'Controls Soundbox’s own foreground service indicator — not reading payment alerts from GPay, PhonePe, or Paytm.',
      troubleshooting: input.appNotificationsGranted
        ? 'Allowed by Android so active foreground listener status stays visible.'
        : 'App notifications are turned off in Android system settings for Soundbox Pay.',
      actionLabel: input.appNotificationsGranted ? 'Open Settings' : 'Enable',
      required: false,
    };
  } else if (input.appNotificationsGranted) {
    appNotifItem = {
      id: 'appNotifications',
      title: 'App Notification Permission',
      status: 'Enabled',
      explanation:
        'Controls Soundbox’s own persistent service status on Android 13+, not incoming notifications from other UPI apps.',
      troubleshooting:
        'Granted solely for the ongoing active Soundbox service bar (payment alerts remain audio-only).',
      actionLabel: 'Open Settings',
      required: false,
    };
  } else {
    appNotifItem = {
      id: 'appNotifications',
      title: 'App Notification Permission',
      status: 'Optional',
      explanation:
        'Controls Soundbox’s own notifications on Android 13+, not incoming alerts from GPay, PhonePe, or Paytm.',
      troubleshooting:
        'Optional: request only if you want Android 13+ to display Soundbox’s ongoing foreground service status badge.',
      actionLabel: 'Request Permission',
      secondaryActionLabel: 'App Settings',
      required: false,
    };
  }

  // 4. Display Over Other Apps (Optional)
  const overlayItem: PermissionDashboardItem = {
    id: 'displayOverApps',
    title: 'Display Over Other Apps',
    status: !isAndroid ? 'Optional' : input.overlayGranted ? 'Enabled' : 'Optional',
    explanation:
      'Optional permission. Voice alerts work without overlays unless a manufacturer restricts background wakeups.',
    troubleshooting: input.overlayGranted
      ? 'Overlay access is enabled on this device.'
      : 'Only enable if your phone brand prevents background soundbox speech when another app is open.',
    actionLabel: isAndroid ? 'Open Settings' : '',
    required: false,
  };

  // 5. Background Operation Status
  let bgStatus: PermissionItemStatus = 'Enabled';
  let bgExplain =
    'Foreground listener service and cloud sync capabilities are healthy for background alerts.';
  let bgTrouble = input.smsPermissionGranted
    ? 'Direct Bank SMS Backup is enabled as fallback if notifications are redacted.'
    : 'Direct Bank SMS Backup is optional for Android 15 hidden financial notifications.';
  let bgAction = 'Recheck';

  if (isAndroid && !input.isCashier && input.androidListenerStatus === 'denied') {
    bgStatus = 'Not Enabled';
    bgExplain =
      'Background UPI detection cannot run until Notification Access is granted.';
    bgTrouble =
      'Enable Notification Access above first so incoming UPI alerts can trigger voice output.';
    bgAction = 'Enable Access';
  } else if (
    isAndroid &&
    (!input.batteryOptimizedOff ||
      (!input.isCashier && !input.isListenerBound) ||
      (input.foregroundServiceEnabled && input.isSoundboxActive && !input.foregroundServiceRunning))
  ) {
    bgStatus = 'Restricted';
    bgExplain = !input.batteryOptimizedOff
      ? 'Battery optimization is restricting reliable background execution.'
      : !input.isCashier && !input.isListenerBound
        ? 'Android paused NotificationListenerService binding.'
        : 'Foreground service was stopped by the system while Soundbox is active.';
    bgTrouble = oemBatteryHint;
    bgAction = !input.isCashier && !input.isListenerBound ? 'Reconnect' : 'Fix Restrictions';
  } else if (!input.foregroundServiceEnabled) {
    bgStatus = 'Restricted';
    bgExplain =
      'Background Foreground Service toggle is turned off, so alerts may stop when minimized.';
    bgTrouble = 'Keep Background Foreground Service enabled below for reliable counter alerts.';
    bgAction = 'Recheck';
  } else if (input.isSoundboxActive && !input.foregroundServiceRunning && isAndroid) {
    bgStatus = 'Restricted';
    bgExplain =
      'Soundbox foreground service is not currently running on Android.';
    bgTrouble = 'Tap Reconnect or toggle Background Foreground Service below to restart.';
    bgAction = 'Recheck';
  }

  const bgItem: PermissionDashboardItem = {
    id: 'backgroundStatus',
    title: 'Background Operation Status',
    status: bgStatus,
    explanation: bgExplain,
    troubleshooting: bgTrouble,
    actionLabel: bgAction,
    required: true,
  };

  const items = [notifItem, batteryItem, appNotifItem, overlayItem, bgItem];

  const actionNeededCount = items.filter(
    (item) =>
      item.status === 'Not Enabled' ||
      item.status === 'Restricted'
  ).length;

  const summarySubtitle =
    actionNeededCount === 0
      ? 'All required permissions enabled'
      : `${actionNeededCount} permission${actionNeededCount === 1 ? '' : 's'} need attention`;

  const telemetryPermStatus: 'authorized' | 'denied' | 'restricted' | 'unsupported' =
    !isAndroid || input.androidListenerStatus === 'unsupported_ios'
      ? 'unsupported'
      : input.androidListenerStatus === 'unsupported_expo_go'
        ? 'restricted'
        : input.androidListenerStatus === 'authorized'
          ? input.isListenerBound
            ? 'authorized'
            : 'restricted'
          : 'denied';

  const telemetryBgStatus: 'enabled' | 'restricted' | 'disabled' =
    bgStatus === 'Enabled'
      ? 'enabled'
      : bgStatus === 'Not Enabled'
        ? 'disabled'
        : 'restricted';

  return {
    items,
    actionNeededCount,
    summarySubtitle,
    telemetry: {
      permissionStatus: telemetryPermStatus,
      backgroundStatus: telemetryBgStatus,
      backgroundCapabilities: {
        batteryUnrestricted: input.batteryOptimizedOff,
        appNotificationsGranted: input.appNotificationsGranted,
        overlayGranted: input.overlayGranted,
        listenerBound: input.isListenerBound,
        foregroundServiceRunning: input.foregroundServiceRunning,
        smsBackupGranted: input.smsPermissionGranted,
      },
    },
  };
}
