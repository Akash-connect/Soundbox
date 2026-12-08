import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { getInstalledPaymentApps } from '@/src/services/androidNotificationListener';
import {
  OnboardingPaymentAppItem,
  SUPPORTED_PAYMENT_APPS,
} from '@/src/utils/onboardingState';
import { ONBOARDING_PALETTE, onboardingStyles } from './onboardingTheme';

export function NotificationPermissionStep() {
  const {
    androidListenerStatus,
    isListenerBound,
    smsPermissionGranted,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    requestSmsBackupAccess,
    rebindAndroidListener,
    refreshAndroidDiagnostics,
    advanceOnboardingStep,
    updateOnboardingDraft,
  } = useSoundbox();

  const [checking, setChecking] = useState(false);
  const [showTroubleshooting, setShowTroubleshooting] = useState(false);

  useEffect(() => {
    void refreshAndroidDiagnostics();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshAndroidDiagnostics();
      }
    });
    return () => sub.remove();
  }, [refreshAndroidDiagnostics]);

  useEffect(() => {
    if (androidListenerStatus === 'authorized') {
      void updateOnboardingDraft({ notificationPermissionChecked: true });
    }
  }, [androidListenerStatus, updateOnboardingDraft]);

  const isGranted = androidListenerStatus === 'authorized';
  const isAndroid = Platform.OS === 'android';

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await refreshAndroidDiagnostics();
      if (isGranted && !isListenerBound) {
        await rebindAndroidListener();
      }
    } finally {
      setChecking(false);
    }
  };

  const handleContinue = async () => {
    await updateOnboardingDraft({ notificationPermissionChecked: true });
    await advanceOnboardingStep('NOTIFICATION_PERMISSION', 'PAYMENT_APP_CONFIGURATION', {
      notificationPermissionChecked: true,
    });
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>Enable notification access</Text>
        <Text style={onboardingStyles.subtitle}>
          Allow notification access so Soundbox can detect incoming payment notifications from supported UPI applications and announce them.
        </Text>

        {/* Honest Real-Time Permission Status Card */}
        <View
          style={[
            onboardingStyles.card,
            isGranted
              ? {
                  borderColor: ONBOARDING_PALETTE.emeraldBorder,
                  backgroundColor: ONBOARDING_PALETTE.emeraldSoft,
                }
              : undefined,
          ]}
        >
          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusIconWrap,
                {
                  backgroundColor: isGranted
                    ? ONBOARDING_PALETTE.emerald
                    : isAndroid
                      ? ONBOARDING_PALETTE.amberSoft
                      : ONBOARDING_PALETTE.surfaceMuted,
                },
              ]}
            >
              <MaterialCommunityIcons
                name={
                  isGranted
                    ? 'check'
                    : isAndroid
                      ? 'bell-alert-outline'
                      : 'cellphone-information'
                }
                size={20}
                color={
                  isGranted
                    ? '#FFFFFF'
                    : isAndroid
                      ? ONBOARDING_PALETTE.amber
                      : ONBOARDING_PALETTE.textSecondary
                }
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.statusTitle}>
                {isAndroid
                  ? isGranted
                    ? isListenerBound
                      ? 'Notification Access Granted'
                      : 'Granted — Reconnecting Service'
                    : 'Notification Access Not Enabled'
                  : 'Notification Listener Requires Android'}
              </Text>
              <Text style={styles.statusSub}>
                {isAndroid
                  ? isGranted
                    ? 'Verified via Android NotificationListenerService.'
                    : 'Tap the button below and turn on Soundbox Pay under Notification Access.'
                  : `Running on ${Platform.OS}. Cloud-synced alerts remain active.`}
              </Text>
            </View>
          </View>

          {isAndroid ? (
            <View style={styles.actionGroup}>
              <Pressable
                onPress={() => void openAndroidNotificationSettings()}
                style={({ pressed }) => [
                  onboardingStyles.primaryButton,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <MaterialCommunityIcons name="open-in-new" size={18} color="#FFFFFF" />
                <Text style={onboardingStyles.primaryButtonText}>
                  {isGranted ? 'Review Notification Access' : 'Open Notification Access Settings'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleRecheck()}
                disabled={checking}
                style={({ pressed }) => [
                  onboardingStyles.secondaryButton,
                  pressed && { opacity: 0.85 },
                ]}
              >
                {checking ? (
                  <ActivityIndicator color={ONBOARDING_PALETTE.navy} size="small" />
                ) : (
                  <MaterialCommunityIcons
                    name="refresh"
                    size={17}
                    color={ONBOARDING_PALETTE.navy}
                  />
                )}
                <Text style={onboardingStyles.secondaryButtonText}>Recheck Status</Text>
              </Pressable>

              {isGranted && !isListenerBound ? (
                <Pressable
                  onPress={() => void rebindAndroidListener()}
                  style={onboardingStyles.secondaryButton}
                >
                  <Text style={onboardingStyles.secondaryButtonText}>Reconnect Listener Service</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>

        {isAndroid ? (
          <View style={onboardingStyles.card}>
            <Pressable
              onPress={() => setShowTroubleshooting((v) => !v)}
              style={styles.troubleHeader}
            >
              <Text style={styles.troubleTitle}>Troubleshooting &amp; APK Restricted Settings</Text>
              <MaterialCommunityIcons
                name={showTroubleshooting ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={ONBOARDING_PALETTE.textSecondary}
              />
            </Pressable>

            {showTroubleshooting ? (
              <View style={{ marginTop: 10, gap: 10 }}>
                <Text style={styles.troubleText}>
                  1. If Android 13+ blocks toggling Notification Access (&ldquo;Restricted Setting&rdquo;): tap App Info below → tap the ⋮ menu in the top-right → choose &ldquo;Allow restricted settings&rdquo;, then return to Notification Access.
                </Text>
                <Text style={styles.troubleText}>
                  2. Make sure payment alerts are not muted inside your GPay, PhonePe, or Paytm notification settings.
                </Text>
                <Text style={styles.troubleText}>
                  3. Optional: enable Bank SMS Backup ({smsPermissionGranted ? 'Enabled' : 'Off'}) if your phone OS hides financial push content.
                </Text>
                <View style={styles.troubleBtnRow}>
                  <Pressable
                    onPress={() => void openAppInfoSettings()}
                    style={[onboardingStyles.secondaryButton, { flex: 1, paddingVertical: 10 }]}
                  >
                    <Text style={[onboardingStyles.secondaryButtonText, { fontSize: 13 }]}>
                      Open App Info
                    </Text>
                  </Pressable>
                  {!smsPermissionGranted ? (
                    <Pressable
                      onPress={() => void requestSmsBackupAccess()}
                      style={[onboardingStyles.secondaryButton, { flex: 1, paddingVertical: 10 }]}
                    >
                      <Text style={[onboardingStyles.secondaryButtonText, { fontSize: 13 }]}>
                        Allow SMS Backup
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={onboardingStyles.infoBanner}>
          <MaterialCommunityIcons
            name="information-outline"
            size={18}
            color={ONBOARDING_PALETTE.amber}
          />
          <Text style={onboardingStyles.infoText}>
            Soundbox detects spoken alerts from app notifications locally on your device. Notification alerts do not replace official bank statement settlement verification.
          </Text>
        </View>
      </View>

      <Pressable
        onPress={() => void handleContinue()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
          pressed && { opacity: 0.9 },
        ]}
      >
        <Text style={onboardingStyles.primaryButtonText}>
          {isGranted ? 'Continue' : 'Continue Anyway'}
        </Text>
      </Pressable>
    </View>
  );
}

export function PaymentAppsStep() {
  const {
    settings,
    merchant,
    updateSettings,
    saveMerchantProfile,
    advanceOnboardingStep,
  } = useSoundbox();

  const [installedMap, setInstalledMap] = useState<Record<string, boolean>>({});
  const [loadingApps, setLoadingApps] = useState(Platform.OS === 'android');
  const [saving, setSaving] = useState(false);

  const [enabledGroups, setEnabledGroups] = useState<Record<string, boolean>>(() => {
    const watchedSet = new Set(settings.watchedPackages || []);
    const initial: Record<string, boolean> = {};
    for (const grp of SUPPORTED_PAYMENT_APPS) {
      initial[grp.id] = grp.packages.some((pkg) => watchedSet.has(pkg));
    }
    return initial;
  });

  useEffect(() => {
    if (Platform.OS !== 'android') {
      setLoadingApps(false);
      return;
    }
    let cancelled = false;
    const allPackages = SUPPORTED_PAYMENT_APPS.flatMap((g) => g.packages);
    void getInstalledPaymentApps(allPackages)
      .then((res) => {
        if (!cancelled) setInstalledMap(res || {});
      })
      .finally(() => {
        if (!cancelled) setLoadingApps(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const installedCountByGroup = useMemo(() => {
    const out: Record<string, boolean | null> = {};
    for (const grp of SUPPORTED_PAYMENT_APPS) {
      if (Platform.OS !== 'android' || Object.keys(installedMap).length === 0) {
        out[grp.id] = null;
      } else {
        out[grp.id] = grp.packages.some((pkg) => Boolean(installedMap[pkg]));
      }
    }
    return out;
  }, [installedMap]);

  const toggleGroup = (id: string) => {
    setEnabledGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleContinue = async () => {
    setSaving(true);
    try {
      const selectedPackages = SUPPORTED_PAYMENT_APPS.filter((g) => enabledGroups[g.id]).flatMap(
        (g) => g.packages
      );
      const uniquePackages = Array.from(new Set(selectedPackages));
      const allPackagesCount = SUPPORTED_PAYMENT_APPS.flatMap((g) => g.packages).length;
      const allSelected = uniquePackages.length >= allPackagesCount;
      const hasAddedQr = Boolean(merchant.vpa && merchant.vpa.includes('@'));

      await updateSettings({
        watchedPackages: uniquePackages,
        universalListenAllApps: allSelected,
        onlyAddedQrAlerts: hasAddedQr ? settings.onlyAddedQrAlerts : false,
      });

      if (merchant.merchantId && !merchant.merchantId.startsWith('local_')) {
        await saveMerchantProfile({
          selectedApps: uniquePackages,
          onboardingStep: 'AUDIO_CONFIGURATION',
        });
      }
      await advanceOnboardingStep('PAYMENT_APP_CONFIGURATION', 'AUDIO_CONFIGURATION');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>Supported payment apps</Text>
        <Text style={onboardingStyles.subtitle}>
          Select which payment apps Soundbox should monitor for incoming payment alerts.
        </Text>

        <View style={onboardingStyles.infoBanner}>
          <MaterialCommunityIcons
            name="alert-outline"
            size={18}
            color={ONBOARDING_PALETTE.amber}
          />
          <Text style={onboardingStyles.infoText}>
            Payment detection depends on notifications generated by each app on this device. Enabling an app does not guarantee payment detection if the app hides or disables notifications.
          </Text>
        </View>

        <View style={onboardingStyles.card}>
          {loadingApps ? (
            <View style={styles.detectingRow}>
              <ActivityIndicator size="small" color={ONBOARDING_PALETTE.navy} />
              <Text style={styles.detectingText}>Checking installed UPI apps...</Text>
            </View>
          ) : null}

          {SUPPORTED_PAYMENT_APPS.map((item, idx) => (
            <PaymentAppRow
              key={item.id}
              item={item}
              enabled={Boolean(enabledGroups[item.id])}
              installed={installedCountByGroup[item.id]}
              onToggle={() => toggleGroup(item.id)}
              isLast={idx === SUPPORTED_PAYMENT_APPS.length - 1}
            />
          ))}
        </View>
      </View>

      <Pressable
        disabled={saving}
        onPress={() => void handleContinue()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
          pressed && { opacity: 0.9 },
        ]}
      >
        {saving ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={onboardingStyles.primaryButtonText}>Save &amp; Continue</Text>
        )}
      </Pressable>
    </View>
  );
}

function PaymentAppRow({
  item,
  enabled,
  installed,
  onToggle,
  isLast,
}: {
  item: OnboardingPaymentAppItem;
  enabled: boolean;
  installed: boolean | null;
  onToggle: () => void;
  isLast: boolean;
}) {
  return (
    <View style={[styles.appRow, !isLast && styles.appDivider]}>
      <View style={[styles.appIcon, { backgroundColor: `${item.accentColor}16` }]}>
        <MaterialCommunityIcons
          name={item.iconName as any}
          size={20}
          color={item.accentColor}
        />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.appTitleLine}>
          <Text style={styles.appName}>{item.name}</Text>
          {installed === true ? (
            <View style={styles.installedBadge}>
              <Text style={styles.installedBadgeText}>Installed</Text>
            </View>
          ) : installed === false ? (
            <View style={styles.notInstalledBadge}>
              <Text style={styles.notInstalledBadgeText}>Not detected</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.appSubtitle}>{item.subtitle}</Text>
      </View>
      <Switch
        value={enabled}
        onValueChange={onToggle}
        trackColor={{ false: '#CBD5E1', true: ONBOARDING_PALETTE.emerald }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  statusIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  statusSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
  actionGroup: {
    gap: 10,
  },
  troubleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  troubleTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  troubleText: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textSecondary,
    lineHeight: 18,
  },
  troubleBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  detectingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  detectingText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: ONBOARDING_PALETTE.textMuted,
  },
  appRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  appDivider: {
    borderBottomWidth: 1,
    borderBottomColor: ONBOARDING_PALETTE.border,
  },
  appIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  appName: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.text,
  },
  appSubtitle: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textMuted,
    marginTop: 2,
  },
  installedBadge: {
    backgroundColor: ONBOARDING_PALETTE.emeraldSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  installedBadgeText: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.emerald,
  },
  notInstalledBadge: {
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  notInstalledBadgeText: {
    fontSize: 10,
    fontFamily: FontFamily.medium,
    color: ONBOARDING_PALETTE.textMuted,
  },
});
