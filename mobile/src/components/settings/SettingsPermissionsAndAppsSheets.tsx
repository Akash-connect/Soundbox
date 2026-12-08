import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily, ThemePalette } from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { getInstalledPaymentApps } from '@/src/services/androidNotificationListener';
import {
  PermissionDashboardItem,
  PermissionItemId,
  PermissionItemStatus,
  evaluatePermissionDashboard,
} from '@/src/utils/permissionDashboard';
import {
  QR_PROVIDER_APP_GROUPS,
  WATCHED_UPI_APPS,
  inferQrProviderFromVpa,
} from '@/src/utils/upiParser';
import {
  SettingsSheetModal,
  SettingsToggleRow,
  sharedStyles,
} from './SettingsShared';

const PERMISSION_ICONS: Record<PermissionItemId, keyof typeof MaterialCommunityIcons.glyphMap> = {
  notificationAccess: 'bell-ring-outline',
  batteryOptimization: 'battery-heart-variant',
  appNotifications: 'bell-badge-outline',
  displayOverApps: 'picture-in-picture-top-right',
  backgroundStatus: 'shield-sync-outline',
};

function getBadgeVisuals(status: PermissionItemStatus, theme: ThemePalette) {
  switch (status) {
    case 'Enabled':
      return {
        bg: theme.successLight,
        fg: theme.success,
        border: theme.success,
      };
    case 'Restricted':
    case 'Not Enabled':
      return {
        bg: theme.warningLight,
        fg: theme.warning,
        border: theme.warning,
      };
    case 'Checking':
      return {
        bg: theme.primaryLight,
        fg: theme.primaryAccent,
        border: theme.hairline,
      };
    case 'Optional':
    default:
      return {
        bg: theme.surfaceAlt,
        fg: theme.textSecondary,
        border: theme.hairline,
      };
  }
}

export function PermissionsSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const {
    theme,
    settings,
    socketState,
    androidListenerStatus,
    isListenerBound,
    smsPermissionGranted,
    sensitiveRedactedSeen,
    batteryOptimizedOff,
    permissionChecking,
    appNotificationsGranted,
    overlayPermissionGranted,
    foregroundServiceRunning,
    deviceManufacturer,
    androidSdkInt,
    updateSettings,
    refreshAndroidDiagnostics,
    openAppInfoSettings,
    openAndroidNotificationSettings,
    rebindAndroidListener,
    requestSmsBackupAccess,
    requestBatteryWhitelist,
    requestAppNotificationsAccess,
    openAppNotificationPolicySettings,
    openOverlaySettings,
    showToast,
  } = useSoundbox();

  const [manualChecking, setManualChecking] = useState(false);
  const [showDisclosureModal, setShowDisclosureModal] = useState(false);

  useEffect(() => {
    if (!visible) return;
    void refreshAndroidDiagnostics();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshAndroidDiagnostics();
      }
    });
    return () => sub.remove();
  }, [visible, refreshAndroidDiagnostics]);

  const isCashier = settings.deviceRole === 'cashier';
  const isAndroid = Platform.OS === 'android';

  const dashboard = useMemo(
    () =>
      evaluatePermissionDashboard({
        platform: Platform.OS,
        checking: manualChecking || permissionChecking,
        isCashier,
        isSoundboxActive: settings.isSoundboxActive,
        foregroundServiceEnabled: settings.foregroundServiceEnabled,
        androidListenerStatus,
        isListenerBound,
        batteryOptimizedOff,
        appNotificationsGranted,
        overlayGranted: overlayPermissionGranted,
        foregroundServiceRunning,
        smsPermissionGranted,
        sensitiveRedactedSeen,
        socketState,
        manufacturer: deviceManufacturer,
        sdkInt: androidSdkInt,
      }),
    [
      manualChecking,
      permissionChecking,
      isCashier,
      settings.isSoundboxActive,
      settings.foregroundServiceEnabled,
      androidListenerStatus,
      isListenerBound,
      batteryOptimizedOff,
      appNotificationsGranted,
      overlayPermissionGranted,
      foregroundServiceRunning,
      smsPermissionGranted,
      sensitiveRedactedSeen,
      socketState,
      deviceManufacturer,
      androidSdkInt,
    ]
  );

  const handleRecheck = async () => {
    setManualChecking(true);
    try {
      await refreshAndroidDiagnostics();
      showToast('Permissions refreshed', 'info');
    } finally {
      setManualChecking(false);
    }
  };

  const handlePrimaryAction = async (item: PermissionDashboardItem) => {
    switch (item.id) {
      case 'notificationAccess':
        if (item.status === 'Not Enabled') {
          setShowDisclosureModal(true);
          return;
        }
        if (item.status === 'Restricted' && androidListenerStatus === 'authorized') {
          await rebindAndroidListener();
          showToast('Requested Notification Listener reconnect', 'info');
          return;
        }
        if (androidListenerStatus === 'unsupported_expo_go') {
          await openAppInfoSettings();
          return;
        }
        await openAndroidNotificationSettings();
        return;
      case 'batteryOptimization':
        await requestBatteryWhitelist();
        return;
      case 'appNotifications':
        if (item.status === 'Enabled') {
          await openAppNotificationPolicySettings();
        } else {
          await requestAppNotificationsAccess();
        }
        return;
      case 'displayOverApps':
        await openOverlaySettings();
        return;
      case 'backgroundStatus':
        if (item.status === 'Not Enabled') {
          setShowDisclosureModal(true);
          return;
        }
        if (!isListenerBound && androidListenerStatus === 'authorized' && !isCashier) {
          await rebindAndroidListener();
          return;
        }
        if (!batteryOptimizedOff) {
          await requestBatteryWhitelist();
          return;
        }
        await handleRecheck();
        return;
    }
  };

  const handleSecondaryAction = async (item: PermissionDashboardItem) => {
    switch (item.id) {
      case 'notificationAccess':
        if (item.secondaryActionLabel === 'Open Settings') {
          await openAndroidNotificationSettings();
        } else {
          await openAppInfoSettings();
        }
        return;
      case 'batteryOptimization':
        await openAppInfoSettings();
        return;
      case 'appNotifications':
        await openAppNotificationPolicySettings();
        return;
      default:
        await openAppInfoSettings();
    }
  };

  const overallHealthy = dashboard.actionNeededCount === 0;

  return (
    <>
      <SettingsSheetModal
        visible={visible}
        theme={theme}
        title="Permissions & Access"
        onClose={onClose}
      >
        {/* Top Live Health Summary Banner */}
        <View
          style={[
            styles.healthBanner,
            {
              backgroundColor: overallHealthy ? theme.successLight : theme.warningLight,
              borderColor: overallHealthy ? theme.success : theme.warning,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.healthBannerTitle,
                { color: overallHealthy ? theme.success : theme.warning },
              ]}
            >
              {overallHealthy
                ? 'Soundbox Permissions Healthy'
                : `${dashboard.actionNeededCount} Permission${
                    dashboard.actionNeededCount === 1 ? '' : 's'
                  } Need Attention`}
            </Text>
            <Text style={[styles.healthBannerSub, { color: theme.textSecondary }]}>
              Verified live from Android settings for this device only.
            </Text>
          </View>
          <Pressable
            onPress={() => void handleRecheck()}
            accessibilityRole="button"
            accessibilityLabel="Recheck permissions"
            style={[styles.recheckIconBtn, { backgroundColor: theme.surface }]}
          >
            {manualChecking || permissionChecking ? (
              <ActivityIndicator size="small" color={theme.primaryAccent} />
            ) : (
              <MaterialCommunityIcons
                name="refresh"
                size={18}
                color={theme.primaryAccent}
              />
            )}
          </Pressable>
        </View>

        {/* 5 Permission & Access Status Cards */}
        <View style={styles.cardsStack}>
          {dashboard.items.map((item) => {
            const visuals = getBadgeVisuals(item.status, theme);
            const showActionRow = Boolean(item.actionLabel) && (isAndroid || item.id === 'backgroundStatus');
            return (
              <View
                key={item.id}
                style={[
                  styles.permCard,
                  {
                    backgroundColor: theme.background,
                    borderColor:
                      item.status === 'Not Enabled' || item.status === 'Restricted'
                        ? visuals.border
                        : theme.hairline,
                  },
                ]}
              >
                <View style={styles.permCardHeader}>
                  <View
                    style={[
                      styles.permCardIcon,
                      { backgroundColor: theme.surface },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={PERMISSION_ICONS[item.id]}
                      size={18}
                      color={visuals.fg}
                    />
                  </View>
                  <Text
                    style={[styles.permCardTitle, { color: theme.text }]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                  <View
                    style={[
                      styles.statusChip,
                      { backgroundColor: visuals.bg },
                    ]}
                  >
                    <Text style={[styles.statusChipText, { color: visuals.fg }]}>
                      {item.status}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.permCardExplain, { color: theme.textSecondary }]}>
                  {item.explanation}
                </Text>

                {item.troubleshooting ? (
                  <Text style={[styles.permCardHint, { color: theme.textMuted }]}>
                    {item.troubleshooting}
                  </Text>
                ) : null}

                {showActionRow ? (
                  <View style={styles.permCardActions}>
                    <Pressable
                      onPress={() => void handlePrimaryAction(item)}
                      style={[
                        styles.cardPrimaryBtn,
                        {
                          backgroundColor:
                            item.status === 'Not Enabled' || item.status === 'Restricted'
                              ? theme.primary
                              : theme.surface,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.cardPrimaryBtnText,
                          {
                            color:
                              item.status === 'Not Enabled' || item.status === 'Restricted'
                                ? '#FFFFFF'
                                : theme.primaryAccent,
                          },
                        ]}
                      >
                        {item.actionLabel}
                      </Text>
                    </Pressable>
                    {item.secondaryActionLabel ? (
                      <Pressable
                        onPress={() => void handleSecondaryAction(item)}
                        style={[
                          styles.cardSecondaryBtn,
                          { backgroundColor: theme.surface },
                        ]}
                      >
                        <Text
                          style={[
                            styles.cardSecondaryBtnText,
                            { color: theme.textSecondary },
                          ]}
                        >
                          {item.secondaryActionLabel}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        {/* Direct Bank SMS Backup & Counter Runtime Controls */}
        {isAndroid && !isCashier ? (
          <View
            style={[
              styles.smsBackupRow,
              {
                backgroundColor: theme.background,
                borderColor: smsPermissionGranted ? theme.hairline : theme.primaryAccent,
              },
            ]}
          >
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={[styles.permCardTitle, { color: theme.text }]}>
                Direct Bank SMS Backup
              </Text>
              <Text style={[styles.permCardHint, { color: theme.textMuted, marginTop: 2 }]}>
                {smsPermissionGranted
                  ? 'Enabled — reads bank credit SMS if Android 15 redacts app notifications.'
                  : 'Recommended on Android 14/15 phones when notification content is hidden.'}
              </Text>
            </View>
            {smsPermissionGranted ? (
              <View style={[styles.statusChip, { backgroundColor: theme.successLight }]}>
                <Text style={[styles.statusChipText, { color: theme.success }]}>
                  Enabled
                </Text>
              </View>
            ) : (
              <Pressable
                onPress={() => void requestSmsBackupAccess()}
                style={[styles.cardPrimaryBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={[styles.cardPrimaryBtnText, { color: '#FFFFFF' }]}>
                  Enable
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}

        <SettingsToggleRow
          theme={theme}
          label="Background Foreground Service"
          sub="Keeps listener & multi-device sync running reliably while minimized"
          value={settings.foregroundServiceEnabled}
          onValueChange={(v) => void updateSettings({ foregroundServiceEnabled: v })}
        />
        <SettingsToggleRow
          theme={theme}
          label="Keep Screen Awake at Counter"
          sub="Prevents phone sleep while Soundbox is active"
          value={settings.keepScreenAwake}
          onValueChange={(v) => void updateSettings({ keepScreenAwake: v })}
        />

        <Text style={[sharedStyles.infoNote, { color: theme.textMuted }]}>
          Notification Access is strictly read-only and is rechecked on this device whenever you return from Android Settings.
        </Text>
      </SettingsSheetModal>

      <Modal
        visible={showDisclosureModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDisclosureModal(false)}
      >
        <View style={styles.centerBackdrop}>
          <View style={[styles.centerCard, { backgroundColor: theme.surface }]}>
            <MaterialCommunityIcons
              name="shield-check-outline"
              size={34}
              color={theme.primaryAccent}
            />
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Notification Access Disclosure
            </Text>
            <Text style={[styles.modalBody, { color: theme.textSecondary }]}>
              Allow notification access so Soundbox can read incoming payment confirmations from supported UPI applications and announce them. Non-payment chats, OTPs, and debits are ignored locally.
            </Text>
            <View style={sharedStyles.inlineRow}>
              <Pressable
                onPress={() => setShowDisclosureModal(false)}
                style={[
                  sharedStyles.secondaryBtn,
                  { flex: 1, backgroundColor: theme.primaryLight },
                ]}
              >
                <Text
                  style={[sharedStyles.secondaryBtnText, { color: theme.primaryAccent }]}
                >
                  Not Now
                </Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  setShowDisclosureModal(false);
                  await openAndroidNotificationSettings();
                }}
                style={[
                  sharedStyles.smallPrimaryBtn,
                  { flex: 1, alignItems: 'center', backgroundColor: theme.primary },
                ]}
              >
                <Text style={sharedStyles.smallPrimaryBtnText}>Open Settings</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

export function ManagePaymentAppsSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { theme, merchant, settings, updateSettings, saveMerchantProfile, showToast } =
    useSoundbox();

  const [installedMap, setInstalledMap] = useState<Record<string, boolean>>({});
  const [loadingInstalled, setLoadingInstalled] = useState(false);
  const [accountLast4Input, setAccountLast4Input] = useState(
    merchant.linkedAccountLast4 || ''
  );
  const [customPkgInput, setCustomPkgInput] = useState('');

  useEffect(() => {
    if (!visible) return;
    setAccountLast4Input(merchant.linkedAccountLast4 || '');
    if (Platform.OS !== 'android') return;
    let cancelled = false;
    setLoadingInstalled(true);
    const pkgs = WATCHED_UPI_APPS.map((a) => a.packageName);
    void getInstalledPaymentApps(pkgs)
      .then((res) => {
        if (!cancelled) setInstalledMap(res || {});
      })
      .finally(() => {
        if (!cancelled) setLoadingInstalled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, merchant.linkedAccountLast4]);

  const inferredProvider = inferQrProviderFromVpa(merchant.vpa);
  const activeQrProviderLabel =
    (merchant.qrAllowedPackages && merchant.qrAllowedPackages.length > 0
      ? QR_PROVIDER_APP_GROUPS.find(
          (g) => g.packages.join(',') === merchant.qrAllowedPackages?.join(',')
        )?.label || 'Custom App'
      : inferredProvider.label) || 'Added QR';

  const builtInSet = useMemo(
    () => new Set(WATCHED_UPI_APPS.map((a) => a.packageName)),
    []
  );
  const customPackages = useMemo(
    () => settings.watchedPackages.filter((pkg) => !builtInSet.has(pkg)),
    [settings.watchedPackages, builtInSet]
  );

  const syncSelectedApps = async (nextPackages: string[]) => {
    await updateSettings({ watchedPackages: nextPackages });
    if (merchant.merchantId && !merchant.merchantId.startsWith('local_')) {
      void saveMerchantProfile({ selectedApps: nextPackages }).catch(() => {});
    }
  };

  const toggleWatchedPackage = async (pkg: string) => {
    const exists = settings.watchedPackages.includes(pkg);
    const next = exists
      ? settings.watchedPackages.filter((p) => p !== pkg)
      : [...settings.watchedPackages, pkg];
    await syncSelectedApps(next);
  };

  const handleAddCustomApp = async () => {
    const cleanPkg = customPkgInput.trim().toLowerCase();
    if (!cleanPkg || !cleanPkg.includes('.')) {
      showToast('Enter a valid Android package ID (e.g., com.bank.upi)', 'error');
      return;
    }
    if (settings.watchedPackages.includes(cleanPkg)) {
      showToast('Package already added', 'info');
      return;
    }
    const next = [...settings.watchedPackages, cleanPkg];
    setCustomPkgInput('');
    await updateSettings({
      universalListenAllApps: false,
      watchedPackages: next,
    });
    if (merchant.merchantId && !merchant.merchantId.startsWith('local_')) {
      void saveMerchantProfile({ selectedApps: next }).catch(() => {});
    }
    showToast(`Added ${cleanPkg}`, 'success');
  };

  return (
    <SettingsSheetModal
      visible={visible}
      theme={theme}
      title="Manage Payment Apps"
      onClose={onClose}
    >
      <Text style={[sharedStyles.infoNote, { color: theme.textMuted, marginTop: 0, marginBottom: 8 }]}>
        Payment detection depends on incoming notifications from supported apps. Selecting an app monitors its payment notifications cleanly.
      </Text>

      <SettingsToggleRow
        theme={theme}
        label="Only Added QR Alerts"
        sub={
          merchant.vpa
            ? `Restricts voice alerts to your configured QR app (${activeQrProviderLabel})`
            : 'Match notifications to your added Shop QR app & bank account'
        }
        value={settings.onlyAddedQrAlerts}
        onValueChange={(v) => void updateSettings({ onlyAddedQrAlerts: v })}
      />

      {settings.onlyAddedQrAlerts ? (
        <View style={[styles.qrFilterCard, { backgroundColor: theme.background }]}>
          <Text
            style={[sharedStyles.sectionLabel, { color: theme.textMuted, marginTop: 0 }]}
          >
            QR Receiving App ({activeQrProviderLabel})
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginBottom: 10 }}
          >
            <View style={styles.chipRow}>
              {QR_PROVIDER_APP_GROUPS.map((grp) => {
                const active =
                  (merchant.qrAllowedPackages &&
                    merchant.qrAllowedPackages.length > 0 &&
                    merchant.qrAllowedPackages.join(',') === grp.packages.join(',')) ||
                  ((!merchant.qrAllowedPackages ||
                    merchant.qrAllowedPackages.length === 0) &&
                    inferredProvider.packages.join(',') === grp.packages.join(','));
                return (
                  <Pressable
                    key={grp.id}
                    onPress={() => {
                      void saveMerchantProfile({ qrAllowedPackages: grp.packages });
                      showToast(`Receiving app set to ${grp.label}`, 'success');
                    }}
                    style={[
                      styles.providerChip,
                      { backgroundColor: active ? theme.primary : theme.surface },
                    ]}
                  >
                    <Text
                      style={[
                        styles.providerChipText,
                        { color: active ? '#FFFFFF' : theme.textSecondary },
                      ]}
                    >
                      {grp.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted, marginTop: 2 }]}>
            Linked Bank A/c Last 4 Digits (Bank SMS Filter)
          </Text>
          <View style={sharedStyles.inlineRow}>
            <TextInput
              value={accountLast4Input}
              onChangeText={(txt) =>
                setAccountLast4Input(txt.replace(/\D/g, '').slice(0, 4))
              }
              keyboardType="number-pad"
              maxLength={4}
              placeholder="Last 4 digits (optional)"
              placeholderTextColor={theme.textMuted}
              style={[
                sharedStyles.input,
                { flex: 1, backgroundColor: theme.surface, color: theme.text },
              ]}
            />
            <Pressable
              onPress={() => {
                const clean4 = accountLast4Input.replace(/\D/g, '').slice(-4);
                setAccountLast4Input(clean4);
                void saveMerchantProfile({ linkedAccountLast4: clean4 });
                showToast(
                  clean4.length === 4
                    ? `Bank SMS locked to A/c **${clean4}`
                    : 'Cleared Bank A/c SMS filter',
                  'success'
                );
              }}
              style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={sharedStyles.smallPrimaryBtnText}>Save</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <SettingsToggleRow
        theme={theme}
        label="Monitor All Supported UPI Apps"
        sub="Listen across all UPI & Bank SMS apps automatically"
        value={settings.universalListenAllApps}
        onValueChange={(v) => void updateSettings({ universalListenAllApps: v })}
      />

      <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted }]}>
        Add Custom Payment App Package
      </Text>
      <View style={sharedStyles.inlineRow}>
        <TextInput
          value={customPkgInput}
          onChangeText={setCustomPkgInput}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="e.g., com.bank.upiapp"
          placeholderTextColor={theme.textMuted}
          style={[
            sharedStyles.input,
            { flex: 1, backgroundColor: theme.background, color: theme.text },
          ]}
        />
        <Pressable
          onPress={() => void handleAddCustomApp()}
          style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
        >
          <Text style={sharedStyles.smallPrimaryBtnText}>Add</Text>
        </Pressable>
      </View>

      {customPackages.length > 0 ? (
        <View style={styles.customWrap}>
          {customPackages.map((pkg) => (
            <View
              key={pkg}
              style={[styles.customChip, { backgroundColor: theme.primaryLight }]}
            >
              <Text style={[styles.customChipText, { color: theme.primaryAccent }]}>
                {pkg}
              </Text>
              <Pressable onPress={() => void toggleWatchedPackage(pkg)} hitSlop={8}>
                <MaterialCommunityIcons
                  name="close-circle"
                  size={16}
                  color={theme.primaryAccent}
                />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.appsHeaderRow}>
        <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted, marginBottom: 0 }]}>
          Supported Payment Apps
        </Text>
        {loadingInstalled ? (
          <ActivityIndicator size="small" color={theme.primaryAccent} />
        ) : null}
      </View>

      {WATCHED_UPI_APPS.map((app) => {
        const enabled = settings.universalListenAllApps
          ? true
          : settings.watchedPackages.includes(app.packageName);
        const installed = installedMap[app.packageName];
        const statusHint =
          Platform.OS === 'android'
            ? installed === true
              ? 'Installed on this device'
              : installed === false
                ? 'Not installed'
                : 'Supported package'
            : 'Supported on Android';

        return (
          <SettingsToggleRow
            key={app.packageName}
            theme={theme}
            label={app.label}
            sub={statusHint}
            value={enabled}
            onValueChange={() => {
              if (settings.universalListenAllApps) {
                void updateSettings({ universalListenAllApps: false }).then(() =>
                  toggleWatchedPackage(app.packageName)
                );
              } else {
                void toggleWatchedPackage(app.packageName);
              }
            }}
          />
        );
      })}
    </SettingsSheetModal>
  );
}

export function SupportInfoModal({
  topic,
  onClose,
}: {
  topic: 'privacy' | 'terms' | 'help' | null;
  onClose: () => void;
}) {
  const {
    theme,
    settings,
    goToOnboardingStep,
    updateSettings,
    openTtsVoiceInstall,
    openAppInfoSettings,
  } = useSoundbox();

  if (!topic) return null;

  const isCashier = settings.deviceRole === 'cashier';

  const title =
    topic === 'privacy'
      ? 'Privacy Policy'
      : topic === 'terms'
        ? 'Terms & Conditions'
        : 'Help & Support';

  return (
    <SettingsSheetModal visible={Boolean(topic)} theme={theme} title={title} onClose={onClose}>
      {topic === 'privacy' ? (
        <View style={{ gap: 10 }}>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            Soundbox Pay reads incoming payment notifications locally on your device using Android&apos;s official NotificationListenerService solely to detect payment credit confirmations and announce them aloud.
          </Text>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            • Chats, personal messages, OTPs, and outgoing debits are filtered out locally and ignored.
          </Text>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            • Authentication OTPs and owner PINs are hashed and never stored in plain text on-device.
          </Text>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            • Only verified merchant transaction summaries are synced across your linked Owner and Cashier devices.
          </Text>
        </View>
      ) : topic === 'terms' ? (
        <View style={{ gap: 10 }}>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            • Soundbox Pay provides convenience voice alerts based on payment notifications generated by your installed UPI apps or Bank SMS alerts.
          </Text>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            • Voice announcements do not guarantee bank settlement. Always verify official settlements in your bank or merchant app for high-value or disputed payments.
          </Text>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            • Only device owners may modify business details, Shop UPI QR, pairing codes, or Cashier device access.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            1. Notification Access (Android 13+ APK): Open App Info → ⋮ (top right) → Allow restricted settings → enable Soundbox UPI Listener in Notification Access.
          </Text>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            2. Missed Alerts While Screen Off: Disable Battery Optimization under Permissions so Android keeps the listener active.
          </Text>
          <Text style={[styles.infoParagraph, { color: theme.textSecondary }]}>
            3. Regional Voice Quality: Tap Download / Manage Voices inside Sound Settings to download offline Google TTS language voices.
          </Text>

          <View style={{ gap: 8, marginTop: 6 }}>
            <Pressable
              onPress={() => void openAppInfoSettings()}
              style={[sharedStyles.secondaryBtn, { backgroundColor: theme.background }]}
            >
              <Text style={[sharedStyles.secondaryBtnText, { color: theme.text }]}>
                Open Android App Info
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void openTtsVoiceInstall()}
              style={[sharedStyles.secondaryBtn, { backgroundColor: theme.primaryLight }]}
            >
              <Text
                style={[sharedStyles.secondaryBtnText, { color: theme.primaryAccent }]}
              >
                Open Voice Language Settings
              </Text>
            </Pressable>
            {!isCashier ? (
              <Pressable
                onPress={() => {
                  onClose();
                  void goToOnboardingStep('BUSINESS_PROFILE').then(() =>
                    updateSettings({ hasCompletedOnboarding: false })
                  );
                }}
                style={[sharedStyles.fullPrimaryBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={sharedStyles.fullPrimaryBtnText}>
                  Re-run Guided Setup Wizard
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      )}
    </SettingsSheetModal>
  );
}

const styles = StyleSheet.create({
  healthBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    gap: 10,
    marginBottom: 12,
  },
  healthBannerTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  healthBannerSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  recheckIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardsStack: {
    gap: 10,
    marginBottom: 12,
  },
  permCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
  },
  permCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  permCardIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permCardTitle: {
    flex: 1,
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  statusChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusChipText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  permCardExplain: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    lineHeight: 17,
    marginTop: 8,
  },
  permCardHint: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    lineHeight: 16,
    marginTop: 4,
  },
  permCardActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  cardPrimaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardPrimaryBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  cardSecondaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardSecondaryBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  smsBackupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    marginBottom: 8,
  },
  centerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  centerCard: {
    borderRadius: 22,
    padding: 20,
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
    marginTop: 10,
    marginBottom: 8,
  },
  modalBody: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    lineHeight: 19,
    marginBottom: 14,
    textAlign: 'center',
  },
  qrFilterCard: {
    borderRadius: 14,
    padding: 12,
    marginTop: 8,
    marginBottom: 6,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 6,
  },
  providerChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  providerChipText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  customWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  customChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  customChipText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  appsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 4,
  },
  infoParagraph: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    lineHeight: 20,
  },
});
