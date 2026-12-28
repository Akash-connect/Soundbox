import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  ThemePalette,
  cardShadowStyle,
} from '@/src/constants/theme';
import {
  VOICE_LANGUAGES,
  VOICE_MODELS,
  VoiceModelPreset,
  getVoiceModelById,
} from '@/src/utils/voiceTemplates';
import {
  InstalledPaymentApp,
  getInstalledPaymentApps,
  syncVoiceNameToNative,
  syncVoiceProfileToNative,
} from '@/src/services/androidNotificationListener';
import { soundboxAudio } from '@/src/services/soundboxAudio';
import {
  RegisteredDevice,
  ThemePreference,
  VoiceLanguageCode,
} from '@/src/types/soundbox';
import { SubscriptionSheetModal } from '@/src/components/settings/SubscriptionSheetModal';
import { SUBSCRIPTION_TRIAL_ENABLED } from '@/src/utils/subscription';

type ActiveSheet =
  | 'voice'
  | 'apps'
  | 'devices'
  | 'reliability'
  | 'subscription'
  | null;

export default function SettingsScreen() {
  const {
    isSignedIn,
    isCashierTotalsHidden,
    theme,
    isDark,
    merchant,
    savedQrs,
    settings,
    authSession,
    connectedDevices,
    registeredDevices,
    socketState,
    androidListenerStatus,
    isListenerBound,
    ttsLanguageAvailable,
    batteryOptimizedOff,
    mediaVolumePercent,
    subscriptionSnapshot,
    syncError,
    updateSettings,
    saveMerchantProfile,
    signOut,
    pairCashier,
    revokeRegisteredDevice,
    assignCashierToQr,
    setCashierHideTotals,
    refreshFromServer,
    testSampleAnnouncement,
    testCashierRing,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    rebindAndroidListener,
    requestBatteryWhitelist,
    openTtsVoiceInstall,
    showToast,
  } = useSoundbox();

  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [showDisclosureModal, setShowDisclosureModal] = useState(false);

  const [pairingMobileInput, setPairingMobileInput] = useState('');
  const [pairingInput, setPairingInput] = useState('');
  const pairingCodeInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null);
  const [togglingTotalsDeviceId, setTogglingTotalsDeviceId] = useState<string | null>(null);
  const [assigningCashier, setAssigningCashier] = useState<RegisteredDevice | null>(null);
  const [assigningQrId, setAssigningQrId] = useState<string | null>(null);
  const [refreshingDevices, setRefreshingDevices] = useState(false);
  const [testingCashierRing, setTestingCashierRing] = useState(false);
  const [voiceDropdownOpen, setVoiceDropdownOpen] = useState(false);
  const [installedApps, setInstalledApps] = useState<InstalledPaymentApp[]>([]);
  const [loadingInstalledApps, setLoadingInstalledApps] = useState(false);
  const [draftWatchedPackages, setDraftWatchedPackages] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (activeSheet === 'apps' || installedApps.length === 0) {
      setLoadingInstalledApps(true);
      getInstalledPaymentApps()
        .then((apps) => {
          if (cancelled) return;
          setInstalledApps(apps);
          if (activeSheet === 'apps') {
            const enabledSet = new Set(settings.watchedPackages || []);
            const activePkgs = apps
              .filter(
                (a) =>
                  settings.universalListenAllApps || enabledSet.has(a.packageName)
              )
              .map((a) => a.packageName);
            setDraftWatchedPackages(activePkgs);
          }
        })
        .catch(() => {
          if (!cancelled) setInstalledApps([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingInstalledApps(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [activeSheet, settings.watchedPackages, settings.universalListenAllApps]);

  const activeInstalledCount = installedApps.filter(
    (app) =>
      settings.universalListenAllApps ||
      (settings.watchedPackages || []).includes(app.packageName)
  ).length;

  const toggleInstalledApp = (packageName: string) => {
    void Haptics.selectionAsync().catch(() => {});
    setDraftWatchedPackages((prev) =>
      prev.includes(packageName)
        ? prev.filter((p) => p !== packageName)
        : [...prev, packageName]
    );
  };

  const handleSavePaymentApps = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (installedApps.length === 0) {
      setActiveSheet(null);
      return;
    }
    await updateSettings({
      watchedPackages: draftWatchedPackages,
      universalListenAllApps: false,
    });
    setActiveSheet(null);
    showToast(
      draftWatchedPackages.length === 0
        ? 'All payment app notifications muted'
        : `Voice alerts enabled for ${draftWatchedPackages.length} app${draftWatchedPackages.length === 1 ? '' : 's'}`,
      'success'
    );
  };

  useEffect(() => {
    if (activeSheet === 'devices') {
      setRefreshingDevices(true);
      void refreshFromServer().finally(() => setRefreshingDevices(false));
    } else {
      setAssigningCashier(null);
      setAssigningQrId(null);
    }
  }, [activeSheet, refreshFromServer]);

  const handleToggleCashierHideTotals = async (
    device: RegisteredDevice,
    nextHidden: boolean
  ) => {
    if (togglingTotalsDeviceId === device.deviceId) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });
    setTogglingTotalsDeviceId(device.deviceId);
    try {
      await setCashierHideTotals(device.deviceId, nextHidden);
      showToast(
        nextHidden
          ? `Totals & settings hidden for ${device.deviceName || 'Cashier'}`
          : `Full access restored for ${device.deviceName || 'Cashier'}`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Could not update cashier setting', 'error');
    } finally {
      setTogglingTotalsDeviceId(null);
    }
  };

  const handleAssignQrPick = async (qrId: string) => {
    if (!assigningCashier || assigningQrId) return;
    const targetQr = savedQrs.find((q) => q.id === qrId);
    if (!targetQr) return;
    void Haptics.selectionAsync().catch(() => { });
    setAssigningQrId(qrId);
    try {
      await assignCashierToQr(
        assigningCashier.deviceId,
        assigningCashier.merchantId,
        qrId
      );
      showToast(
        `Assigned ${assigningCashier.deviceName || 'Cashier'} to ${targetQr.branchNote || targetQr.vpa}`,
        'success'
      );
      setAssigningCashier(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not assign QR to cashier', 'error');
    } finally {
      setAssigningQrId(null);
    }
  };

  const handleRevokeCashier = (deviceId: string, deviceName: string) => {
    const performRevoke = async () => {
      setRevokingDeviceId(deviceId);
      try {
        await revokeRegisteredDevice(deviceId);
        showToast(`Removed access for ${deviceName}`, 'info');
      } catch (err: any) {
        showToast(err?.message || 'Could not remove cashier device', 'error');
      } finally {
        setRevokingDeviceId(null);
      }
    };

    if (Platform.OS === 'web') {
      void performRevoke();
      return;
    }

    Alert.alert(
      'Remove Cashier Access',
      `Remove "${deviceName}" from this shop? It will immediately stop receiving live payment alerts and history.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove Access',
          style: 'destructive',
          onPress: () => {
            void performRevoke();
          },
        },
      ]
    );
  };

  const currentLangObj = VOICE_LANGUAGES.find((l) => l.code === settings.language);
  const activeVoiceModel = getVoiceModelById(settings.voiceProfileId);
  const selectedVoiceLabel = activeVoiceModel.name;

  useEffect(() => {
    if (activeSheet === 'voice') {
      void soundboxAudio.preloadVoices();
    }
  }, [activeSheet]);

  const handleLanguagePick = async (code: VoiceLanguageCode) => {
    if (isCashierTotalsHidden) {
      showToast('Settings are locked by Shop Admin', 'info');
      return;
    }
    void Haptics.selectionAsync().catch(() => { });
    const model = getVoiceModelById(settings.voiceProfileId);
    await Promise.all([
      syncVoiceNameToNative(''),
      syncVoiceProfileToNative(model.id, model.gender, model.fallbackPitch, model.variantIndex),
      updateSettings({ language: code, voiceIdentifier: '' }),
      saveMerchantProfile({ language: code }),
    ]);
    setTimeout(() => testSampleAnnouncement(), 90);
  };

  const handleVoiceModelPick = async (model: VoiceModelPreset) => {
    if (isCashierTotalsHidden) {
      showToast('Settings are locked by Shop Admin', 'info');
      return;
    }
    void Haptics.selectionAsync().catch(() => { });
    setVoiceDropdownOpen(false);
    await Promise.all([
      syncVoiceNameToNative(''),
      syncVoiceProfileToNative(model.id, model.gender, model.fallbackPitch, model.variantIndex),
      updateSettings({
        voiceProfileId: model.id,
        voiceIdentifier: '',
        speechRate: settings.speechRate || model.rate,
        speechPitch: model.pitch,
      }),
    ]);
    setTimeout(() => testSampleAnnouncement(), 90);
  };

  const isCashier = settings.deviceRole === 'cashier';

  const handlePairShop = async () => {
    if (isCashierTotalsHidden) {
      showToast('Settings are locked by Shop Admin', 'info');
      return;
    }
    const cleanMobile = pairingMobileInput.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      showToast('Enter your valid 10-digit mobile number', 'error');
      return;
    }
    const cleanCode = pairingInput.replace(/[^a-zA-Z0-9]/g, '').trim().toLowerCase();
    if (cleanCode.length !== 6) {
      showToast('Enter a 6-character pairing code', 'error');
      return;
    }
    try {
      const paired = await pairCashier({
        mobileNumber: cleanMobile,
        pairingCode: cleanCode,
      });
      setPairingMobileInput('');
      setPairingInput('');
      showToast(`Connected as Cashier: ${paired.businessName} (${paired.vpa})`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Invalid pairing code or mobile number', 'error');
    }
  };

  const reliabilityHealthy =
    mediaVolumePercent >= 25 &&
    batteryOptimizedOff &&
    androidListenerStatus !== 'denied' &&
    (androidListenerStatus !== 'authorized' || isListenerBound);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {/* Merchant Profile Header Card */}
      <View
        style={[
          styles.profileCard,
          cardShadowStyle,
          {
            backgroundColor: theme.surface,
            borderColor: theme.hairline,
            borderWidth: StyleSheet.hairlineWidth,
          },
        ]}
      >
        <View
          style={[
            styles.profileAvatar,
            { backgroundColor: theme.primaryLight },
          ]}
        >
          <Text style={[styles.profileAvatarText, { color: theme.primaryAccent }]}>
            {(merchant.businessName || merchant.vpa || 'SB').slice(0, 2).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.profileName, { color: theme.text }]} numberOfLines={1}>
            {merchant.businessName || 'Not Signed In'}
          </Text>
          <Text style={[styles.profileMeta, { color: theme.textMuted }]} numberOfLines={1}>
            {merchant.vpa
              ? merchant.vpa
              : 'Tap Sign In to add your UPI QR'}
          </Text>
        </View>
        {isSignedIn ? (
          <View
            style={[
              styles.roleBadge,
              {
                backgroundColor: isCashier ? theme.surfaceAlt : theme.primaryLight,
              },
            ]}
          >
            <MaterialCommunityIcons
              name={isCashier ? 'account-tie-outline' : 'shield-crown-outline'}
              size={13}
              color={isCashier ? theme.textSecondary : theme.primaryAccent}
            />
            <Text
              style={[
                styles.roleBadgeText,
                { color: isCashier ? theme.textSecondary : theme.primaryAccent },
              ]}
            >
              {isCashier ? 'CASHIER' : 'ADMIN'}
            </Text>
          </View>
        ) : (
          <Pressable
            onPress={() => void updateSettings({ hasCompletedOnboarding: false })}
            style={[styles.signOutPill, { backgroundColor: theme.primaryLight }]}
          >
            <MaterialCommunityIcons name="login" size={14} color={theme.primaryAccent} />
            <Text style={[styles.signOutPillText, { color: theme.primaryAccent }]}>Sign In</Text>
          </Pressable>
        )}
      </View>

      {/* Appearance Switcher */}
      <View
        style={[
          styles.themeCard,
          cardShadowStyle,
          {
            backgroundColor: theme.surface,
            borderColor: theme.hairline,
            borderWidth: StyleSheet.hairlineWidth,
            opacity: isCashierTotalsHidden ? 0.65 : 1,
          },
        ]}
      >
        <View style={[styles.themeSegmented, { backgroundColor: theme.background }]}>
          {(
            [
              { mode: 'light' as ThemePreference, label: 'Light' },
              { mode: 'dark' as ThemePreference, label: 'Dark' },
              { mode: 'system' as ThemePreference, label: 'System' },
            ]
          ).map(({ mode, label }) => {
            const active = settings.themePreference === mode;
            return (
              <Pressable
                key={mode}
                onPress={() => {
                  if (isCashierTotalsHidden) {
                    showToast('Settings are locked by Shop Admin', 'info');
                    return;
                  }
                  void Haptics.selectionAsync().catch(() => { });
                  void updateSettings({ themePreference: mode });
                }}
                style={[
                  styles.themePill,
                  active && [styles.themePillActive, { backgroundColor: theme.primary }],
                ]}
              >
                <Text
                  style={[
                    styles.themePillText,
                    { color: theme.textSecondary },
                    active && { color: '#FFFFFF' },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {isCashierTotalsHidden ? (
        <View
          style={[
            styles.warnBanner,
            {
              backgroundColor: theme.primaryLight,
              borderColor: theme.primaryMuted,
              borderWidth: StyleSheet.hairlineWidth,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="lock-outline"
            size={18}
            color={theme.primaryAccent}
          />
          <Text style={[styles.warnText, { color: theme.primaryAccent }]}>
            {syncError || 'Total revenue and settings are locked by the Shop Admin.'}
          </Text>
        </View>
      ) : null}

      {/* Missing TTS Voice Pack Warning */}
      {!ttsLanguageAvailable ? (
        <Pressable
          onPress={() => void openTtsVoiceInstall()}
          style={[styles.warnBanner, { backgroundColor: theme.warningLight }]}
        >
          <MaterialCommunityIcons
            name="download-circle-outline"
            size={18}
            color={theme.warning}
          />
          <Text style={[styles.warnText, { color: theme.warning }]}>
            Voice data for {currentLangObj?.label || settings.language} is missing. Tap to download.
          </Text>
        </Pressable>
      ) : null}

      {/* Main Clean Grouped Settings List */}
      <View
        style={[
          styles.menuCard,
          cardShadowStyle,
          {
            backgroundColor: theme.surface,
            borderColor: theme.hairline,
            borderWidth: StyleSheet.hairlineWidth,
          },
        ]}
      >
        {SUBSCRIPTION_TRIAL_ENABLED && !isCashier ? (() => {
          const isExpired = subscriptionSnapshot.status === 'expired';
          const statusColorMap = {
            success: { bg: theme.successLight, fg: theme.success },
            warning: { bg: theme.warningLight, fg: theme.warning },
            danger: { bg: theme.dangerLight, fg: theme.danger },
            primary: { bg: theme.primaryLight, fg: theme.primaryAccent },
          } as const;
          const badgeColors = statusColorMap[subscriptionSnapshot.statusTone];
          const badgeLabel = isExpired
            ? 'Renew'
            : subscriptionSnapshot.status === 'trial'
              ? 'Trial'
              : 'Active';
          return (
            <MenuRow
              theme={theme}
              icon="crown-outline"
              iconBg={isExpired ? theme.dangerLight : theme.primaryLight}
              iconColor={isExpired ? theme.danger : theme.primaryAccent}
              title="Subscription & Plan"
              subtitle={`${subscriptionSnapshot.plan.name} · ${subscriptionSnapshot.countdownHeadline}`}
              badge={badgeLabel}
              badgeBg={badgeColors.bg}
              badgeColor={badgeColors.fg}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => { });
                setActiveSheet('subscription');
              }}
              showDivider
            />
          );
        })() : null}
        <MenuRow
          theme={theme}
          icon="translate"
          title="Voice & Language"
          subtitle={`${currentLangObj?.nativeLabel || settings.language} • ${selectedVoiceLabel}`}
          badge={isCashierTotalsHidden ? 'Locked' : undefined}
          badgeBg={isCashierTotalsHidden ? theme.primaryLight : undefined}
          badgeColor={isCashierTotalsHidden ? theme.primaryAccent : undefined}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => { });
            setActiveSheet('voice');
          }}
          showDivider
        />
        {!isCashier ? (
          <MenuRow
            theme={theme}
            icon="wallet-outline"
            title="Manage Payment Apps"
            subtitle={
              installedApps.length > 0
                ? activeInstalledCount === 0
                  ? '0 apps selected (muted)'
                  : `${activeInstalledCount} of ${installedApps.length} installed apps`
                : 'Select UPI apps for voice alerts'
            }
            onPress={() => {
              void Haptics.selectionAsync().catch(() => { });
              setActiveSheet('apps');
            }}
            showDivider
          />
        ) : null}
        <MenuRow
          theme={theme}
          icon="cellphone-link"
          title={isCashier ? 'Connected Shop (Cashier)' : 'Shop & Cashier Devices'}
          subtitle={
            isCashier
              ? `${merchant.businessName || merchant.vpa || 'Synced'} • ${socketState === 'connected' ? 'Live' : socketState}`
              : `${connectedDevices.filter((c) => c.role === 'cashier').length} live • Code ${merchant.pairingCode}`
          }
          onPress={() => {
            void Haptics.selectionAsync().catch(() => { });
            setActiveSheet('devices');
          }}
          showDivider={!isCashier}
        />
        {!isCashier ? (
          <MenuRow
            theme={theme}
            icon="shield-check-outline"
            title="Permissions & Power"
            subtitle={reliabilityHealthy ? 'All permissions ready' : 'Action needed'}
            badge={!reliabilityHealthy ? 'Action' : undefined}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => { });
              setActiveSheet('reliability');
            }}
          />
        ) : null}
      </View>

      {isSignedIn ? (
        <View style={styles.authFooterRow}>
          {isCashierTotalsHidden && authSession.token ? (
            <Pressable
              onPress={() =>
                showToast('Ask Shop Admin to unlock or remove this device', 'info')
              }
              style={[
                styles.signOutFullBtn,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.hairline,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <MaterialCommunityIcons name="lock-outline" size={16} color={theme.textMuted} />
              <Text style={[styles.signOutFullText, { color: theme.textMuted }]}>
                Sign Out Locked by Shop Admin
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => {
                if (Platform.OS === 'web') {
                  void signOut().then(() => showToast('Signed out', 'info'));
                  return;
                }
                Alert.alert(
                  'Sign Out',
                  `Sign out of ${merchant.businessName || merchant.vpa}?`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Sign Out',
                      style: 'destructive',
                      onPress: () => {
                        void signOut().then(() => showToast('Signed out', 'info'));
                      },
                    },
                  ]
                );
              }}
              style={[styles.signOutFullBtn, { backgroundColor: theme.dangerLight }]}
            >
              <MaterialCommunityIcons name="logout" size={17} color={theme.danger} />
              <Text style={[styles.signOutFullText, { color: theme.danger }]}>
                Sign Out
              </Text>
            </Pressable>
          )}
        </View>
      ) : (
        <Pressable
          onPress={() => void updateSettings({ hasCompletedOnboarding: false })}
          style={[styles.signOutFullBtn, { backgroundColor: theme.primary, marginTop: 14 }]}
        >
          <MaterialCommunityIcons name="login" size={17} color="#FFFFFF" />
          <Text style={[styles.signOutFullText, { color: '#FFFFFF' }]}>
            Sign In with Your Shop QR
          </Text>
        </Pressable>
      )}

      {/* 1. Voice & Language Sheet */}
      <Modal
        visible={activeSheet === 'voice'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.sheetBackdrop}>
          <View style={[styles.appsSheetContainer, { backgroundColor: theme.surface }]}>
            <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
            <SheetHeader
              theme={theme}
              title="Voice & Language"
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={{ paddingBottom: 12 }}
            >
              {isCashierTotalsHidden ? (
                <View
                  style={[
                    styles.isoCard,
                    {
                      backgroundColor: theme.primaryLight,
                      borderColor: theme.primaryMuted,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="lock-outline"
                    size={16}
                    color={theme.primaryAccent}
                  />
                  <Text
                    style={[
                      styles.isoSub,
                      { color: theme.primaryAccent, flex: 1, marginTop: 0 },
                    ]}
                  >
                    Voice &amp; language settings are locked by the Shop Admin.
                  </Text>
                </View>
              ) : null}

              {/* Live Voice Status & Sample Preview Card */}
              <View
                style={[
                  styles.isoCard,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.hairline,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.isoTitle, { color: theme.text }]} numberOfLines={1}>
                    {currentLangObj?.nativeLabel || settings.language} •{' '}
                    {selectedVoiceLabel}
                  </Text>
                  <Text style={[styles.isoSub, { color: theme.textMuted }]}>
                    Tap Preview to test payment ring
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });
                    testSampleAnnouncement();
                  }}
                  style={[styles.previewVoiceBtn, { backgroundColor: theme.primaryLight }]}
                >
                  <MaterialCommunityIcons name="volume-high" size={15} color={theme.primaryAccent} />
                  <Text style={[styles.previewVoiceBtnText, { color: theme.primaryAccent }]}>
                    Preview
                  </Text>
                </Pressable>
              </View>

              {/* Step 1: Announcement Language */}
              <Text style={[styles.isoSectionLabel, { color: theme.textMuted }]}>
                Language
              </Text>
              <View
                style={[
                  styles.langSquareGrid,
                  isCashierTotalsHidden && { opacity: 0.65 },
                ]}
              >
                {VOICE_LANGUAGES.map((lang) => {
                  const active = settings.language === lang.code;
                  return (
                    <Pressable
                      key={lang.code}
                      onPress={() => void handleLanguagePick(lang.code)}
                      style={[
                        styles.langSquareTile,
                        {
                          backgroundColor: active ? theme.primaryLight : theme.background,
                          borderColor: active ? theme.primaryAccent : theme.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.langSquareNative,
                          { color: active ? theme.primaryAccent : theme.text },
                        ]}
                        numberOfLines={1}
                      >
                        {lang.nativeLabel}
                      </Text>
                      <Text
                        style={[
                          styles.langSquareSub,
                          { color: active ? theme.primaryAccent : theme.textMuted },
                        ]}
                        numberOfLines={1}
                      >
                        {lang.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Step 2: Voice Selection */}
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                Alert Voice
              </Text>

              <Pressable
                onPress={() => {
                  if (isCashierTotalsHidden) {
                    showToast('Settings are locked by Shop Admin', 'info');
                    return;
                  }
                  void Haptics.selectionAsync().catch(() => { });
                  setVoiceDropdownOpen((prev) => !prev);
                }}
                style={[
                  styles.isoCard,
                  {
                    backgroundColor: theme.background,
                    borderColor: voiceDropdownOpen ? theme.primaryAccent : theme.hairline,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    marginBottom: voiceDropdownOpen ? 6 : 10,
                    opacity: isCashierTotalsHidden ? 0.65 : 1,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.isoTitle, { color: theme.text }]} numberOfLines={1}>
                    {selectedVoiceLabel}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name={
                    isCashierTotalsHidden
                      ? 'lock-outline'
                      : voiceDropdownOpen
                        ? 'chevron-up'
                        : 'chevron-down'
                  }
                  size={isCashierTotalsHidden ? 17 : 20}
                  color={theme.textMuted}
                />
              </Pressable>

              {voiceDropdownOpen && !isCashierTotalsHidden ? (
                <View
                  style={[
                    styles.isoCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                      paddingVertical: 6,
                      paddingHorizontal: 6,
                    },
                  ]}
                >
                  {VOICE_MODELS.map((model) => {
                    const selected = activeVoiceModel.id === model.id;
                    return (
                      <Pressable
                        key={model.id}
                        onPress={() => void handleVoiceModelPick(model)}
                        style={[
                          styles.voiceDropdownItem,
                          selected && { backgroundColor: theme.primaryLight },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.systemVoiceName,
                              { color: selected ? theme.primaryAccent : theme.text },
                            ]}
                            numberOfLines={1}
                          >
                            {model.name}
                          </Text>
                        </View>
                        {selected ? (
                          <MaterialCommunityIcons
                            name="check"
                            size={18}
                            color={theme.primaryAccent}
                          />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {/* Step 3: Speed & Soundbox Alert Options */}
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                Speech Speed
              </Text>
              <View
                style={[
                  styles.speedSegmented,
                  {
                    backgroundColor: theme.background,
                    opacity: isCashierTotalsHidden ? 0.65 : 1,
                  },
                ]}
              >
                {[
                  { label: 'Slow', rate: 0.8 },
                  { label: 'Normal', rate: 0.96 },
                  { label: 'Fast', rate: 1.15 },
                ].map((opt) => {
                  const active = Math.abs(settings.speechRate - opt.rate) < 0.06;
                  return (
                    <Pressable
                      key={opt.label}
                      onPress={() => {
                        if (isCashierTotalsHidden) {
                          showToast('Settings are locked by Shop Admin', 'info');
                          return;
                        }
                        void Haptics.selectionAsync().catch(() => { });
                        void updateSettings({ speechRate: opt.rate });
                      }}
                      style={[
                        styles.speedBtnClean,
                        active && { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.speedText,
                          { color: active ? '#FFFFFF' : theme.textSecondary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View
                style={[
                  styles.isoCard,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.hairline,
                    paddingVertical: 2,
                    marginTop: 4,
                  },
                ]}
              >
                <ToggleRow
                  theme={theme}
                  label="Play Chime Before Voice"
                  sub="Crisp payment chime before reading amount"
                  value={settings.playChime}
                  disabled={isCashierTotalsHidden}
                  onValueChange={(v) => updateSettings({ playChime: v })}
                />
                <ToggleRow
                  theme={theme}
                  label="Boost App Volume (+18 dB)"
                  sub="Raises Soundbox alert volume without changing phone sliders"
                  value={settings.autoMaxVolume}
                  disabled={isCashierTotalsHidden}
                  onValueChange={(v) => updateSettings({ autoMaxVolume: v })}
                />
                <ToggleRow
                  theme={theme}
                  label="Announce UPI App Name"
                  sub="Says PhonePe, Google Pay, Paytm, CRED, etc."
                  value={settings.announceAppName}
                  disabled={isCashierTotalsHidden}
                  onValueChange={(v) => updateSettings({ announceAppName: v })}
                />
                <ToggleRow
                  theme={theme}
                  label="Announce Payer Name"
                  sub="Reads customer name when available"
                  value={settings.announcePayerName}
                  disabled={isCashierTotalsHidden}
                  onValueChange={(v) => updateSettings({ announcePayerName: v })}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 2. Shop & Cashier Devices Sheet */}
      <Modal
        visible={activeSheet === 'devices'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.sheetBackdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
            <SheetHeader
              theme={theme}
              title={isCashier ? 'Connected Shop (Cashier)' : 'Shop & Cashier Devices'}
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets
            >
              {isCashier ? (
                <>
                  <View
                    style={[
                      styles.pairingBox,
                      { backgroundColor: theme.primaryLight },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.pairingLabel, { color: theme.primaryAccent }]}
                      >
                        CASHIER MODE • READ-ONLY LIVE SYNC
                      </Text>
                      <Text
                        style={[styles.pairingCode, { color: theme.primaryAccent, fontSize: 18, letterSpacing: 0 }]}
                      >
                        {merchant.businessName || 'Connected Shop'}
                      </Text>
                      <Text
                        style={[styles.toggleSub, { color: theme.primaryAccent, marginTop: 2 }]}
                      >
                        {(() => {
                          const cashierCount = connectedDevices.filter((c) => c.role === 'cashier').length;
                          const statusLabel =
                            socketState === 'connected'
                              ? `${cashierCount} ${cashierCount === 1 ? 'cashier' : 'cashiers'} live`
                              : socketState;
                          return `UPI: ${merchant.vpa || 'Synced'} • ${statusLabel}`;
                        })()}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.qrLimitNote, { color: theme.textMuted }]}>
                    {isCashierTotalsHidden
                      ? 'Counter Lock is active on this phone. Total revenue, reports, and settings changes are disabled by the Shop Admin.'
                      : 'You are signed in as a Cashier. Payment alerts and history sync live from the shop admin phone. Only the shop admin can change QR, pairing code, or permissions.'}
                  </Text>

                  {!isCashierTotalsHidden ? (
                    <>
                      <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                        Connect to a Different Shop
                      </Text>
                      <TextInput
                        value={pairingMobileInput}
                        onChangeText={(t) => {
                          const digits = t.replace(/\D/g, '').slice(0, 10);
                          setPairingMobileInput(digits);
                          if (/^[6-9]\d{9}$/.test(digits) && pairingInput.length < 6) {
                            setTimeout(() => pairingCodeInputRef.current?.focus(), 60);
                          }
                        }}
                        keyboardType="number-pad"
                        maxLength={10}
                        returnKeyType="next"
                        onSubmitEditing={() => pairingCodeInputRef.current?.focus()}
                        placeholder="Enter your 10-digit mobile number"
                        placeholderTextColor={theme.textMuted}
                        style={[
                          styles.input,
                          {
                            backgroundColor: theme.background,
                            color: theme.text,
                            marginBottom: 8,
                          },
                        ]}
                      />
                      <TextInput
                        ref={pairingCodeInputRef}
                        value={pairingInput}
                        onChangeText={(t) =>
                          setPairingInput(t.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 6))
                        }
                        keyboardType="default"
                        autoCapitalize="none"
                        maxLength={6}
                        placeholder="6-character cashier pairing code"
                        placeholderTextColor={theme.textMuted}
                        style={[
                          styles.input,
                          {
                            backgroundColor: theme.background,
                            color: theme.text,
                            marginBottom: 10,
                          },
                        ]}
                      />
                      <Pressable
                        onPress={handlePairShop}
                        style={[
                          styles.fullPrimaryBtn,
                          { backgroundColor: theme.primary },
                        ]}
                      >
                        <Text style={styles.fullPrimaryBtnText}>Connect as Cashier</Text>
                      </Pressable>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  {assigningCashier ? (
                    <View style={styles.assignPickerWrap}>
                      <View style={styles.assignPickerHeader}>
                        <Pressable
                          onPress={() => {
                            if (!assigningQrId) setAssigningCashier(null);
                          }}
                          hitSlop={8}
                          style={[
                            styles.assignBackBtn,
                            { backgroundColor: theme.background },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="arrow-left"
                            size={18}
                            color={theme.text}
                          />
                        </Pressable>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[styles.assignPickerTitle, { color: theme.text }]}
                            numberOfLines={1}
                          >
                            Assign QR to {assigningCashier.deviceName || 'Cashier'}
                          </Text>
                          <Text
                            style={[
                              styles.assignPickerSub,
                              { color: theme.textMuted },
                            ]}
                            numberOfLines={2}
                          >
                            Selected cashier will see and hear alerts only for this QR.
                          </Text>
                        </View>
                      </View>

                      <View
                        style={[
                          styles.assignListCard,
                          {
                            backgroundColor: theme.background,
                            borderColor: theme.hairline,
                          },
                        ]}
                      >
                        {savedQrs.length === 0 ? (
                          <Text
                            style={[
                              styles.emptyDevicesText,
                              { color: theme.textMuted, padding: 14 },
                            ]}
                          >
                            No saved QRs available. Add a QR from the My QR tab first.
                          </Text>
                        ) : (
                          savedQrs.map((qr, idx) => {
                            const isAssigned =
                              (qr.merchantId && qr.merchantId === assigningCashier.merchantId) ||
                              (!qr.merchantId &&
                                assigningCashier.merchantId === merchant.merchantId &&
                                qr.vpa.trim().toLowerCase() ===
                                  (merchant.vpa || '').trim().toLowerCase());
                            const isSavingThis = assigningQrId === qr.id;
                            return (
                              <Pressable
                                key={qr.id}
                                onPress={() => void handleAssignQrPick(qr.id)}
                                disabled={Boolean(assigningQrId)}
                                style={({ pressed }) => [
                                  styles.assignQrRow,
                                  idx < savedQrs.length - 1 && {
                                    borderBottomWidth: StyleSheet.hairlineWidth,
                                    borderBottomColor: theme.hairline,
                                  },
                                  pressed && { backgroundColor: theme.surfaceAlt },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.assignQrIcon,
                                    {
                                      backgroundColor: isAssigned
                                        ? theme.primaryLight
                                        : theme.surface,
                                    },
                                  ]}
                                >
                                  <MaterialCommunityIcons
                                    name="qrcode"
                                    size={18}
                                    color={
                                      isAssigned
                                        ? theme.primaryAccent
                                        : theme.textSecondary
                                    }
                                  />
                                </View>
                                <View style={{ flex: 1, marginRight: 8 }}>
                                  <Text
                                    style={[
                                      styles.assignQrTitle,
                                      { color: theme.text },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {qr.branchNote || qr.businessName || 'Shop QR'}
                                  </Text>
                                  <Text
                                    style={[
                                      styles.assignQrVpa,
                                      { color: theme.textMuted },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {qr.vpa}
                                  </Text>
                                </View>
                                {isSavingThis ? (
                                  <ActivityIndicator
                                    size="small"
                                    color={theme.primaryAccent}
                                  />
                                ) : isAssigned ? (
                                  <View
                                    style={[
                                      styles.assignActivePill,
                                      { backgroundColor: theme.primaryLight },
                                    ]}
                                  >
                                    <MaterialCommunityIcons
                                      name="check"
                                      size={13}
                                      color={theme.primaryAccent}
                                    />
                                    <Text
                                      style={[
                                        styles.assignActivePillText,
                                        { color: theme.primaryAccent },
                                      ]}
                                    >
                                      Assigned
                                    </Text>
                                  </View>
                                ) : (
                                  <MaterialCommunityIcons
                                    name="chevron-right"
                                    size={18}
                                    color={theme.textMuted}
                                  />
                                )}
                              </Pressable>
                            );
                          })
                        )}
                      </View>
                    </View>
                  ) : (
                    <>
                  <View
                    style={[
                      styles.pairingBox,
                      { backgroundColor: theme.primaryLight },
                    ]}
                  >
                    <View>
                      <Text
                        style={[styles.pairingLabel, { color: theme.primaryAccent }]}
                      >
                        FIXED CASHIER PAIRING CODE
                      </Text>
                      <Text
                        style={[styles.pairingCode, { color: theme.primaryAccent }]}
                      >
                        {merchant.pairingCode || '------'}
                      </Text>
                    </View>
                    <Pressable
                      onPress={async () => {
                        if (!merchant.pairingCode) return;
                        await Clipboard.setStringAsync(merchant.pairingCode);
                        showToast('Pairing code copied', 'success');
                      }}
                      accessibilityLabel="Copy fixed pairing code"
                      style={[styles.copyChip, { backgroundColor: theme.surface }]}
                    >
                      <MaterialCommunityIcons
                        name="content-copy"
                        size={15}
                        color={theme.primaryAccent}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.devicesSectionHeader}>
                    <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 0, marginBottom: 0 }]}>
                      Connected Cashier Devices ({registeredDevices.filter((d) => !d.revoked && d.role === 'cashier' && d.deviceId !== authSession.deviceId).length})
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Pressable
                        onPress={() => {
                          if (testingCashierRing) return;
                          setTestingCashierRing(true);
                          void testCashierRing()
                            .then((res) => {
                              showToast(
                                `Test ₹1 ring sent (${res.deliveredDevices} live, ${res.pushTokenCount} push)`,
                                'success'
                              );
                            })
                            .catch((err: any) => {
                              showToast(err?.message || 'Could not send test ring', 'error');
                            })
                            .finally(() => setTestingCashierRing(false));
                        }}
                        disabled={testingCashierRing}
                        style={[styles.refreshMiniBtn, { backgroundColor: theme.primaryLight }]}
                      >
                        <MaterialCommunityIcons
                          name="bell-ring-outline"
                          size={14}
                          color={theme.primaryAccent}
                        />
                        <Text style={[styles.refreshMiniText, { color: theme.primaryAccent }]}>
                          {testingCashierRing ? 'Ringing...' : 'Test Ring'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setRefreshingDevices(true);
                          void refreshFromServer().finally(() => setRefreshingDevices(false));
                        }}
                        disabled={refreshingDevices}
                        style={[styles.refreshMiniBtn, { backgroundColor: theme.background }]}
                      >
                        <MaterialCommunityIcons
                          name="refresh"
                          size={14}
                          color={theme.primaryAccent}
                        />
                        <Text style={[styles.refreshMiniText, { color: theme.primaryAccent }]}>
                          {refreshingDevices ? 'Syncing...' : 'Refresh'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {(() => {
                    const activeCashiers = registeredDevices.filter(
                      (d) => !d.revoked && d.role === 'cashier' && d.deviceId !== authSession.deviceId
                    );
                    if (activeCashiers.length === 0) {
                      return (
                        <View
                          style={[
                            styles.emptyDevicesBox,
                            { backgroundColor: theme.background, borderColor: theme.hairline },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="account-multiple-outline"
                            size={20}
                            color={theme.textMuted}
                          />
                          <Text style={[styles.emptyDevicesText, { color: theme.textMuted }]}>
                            No cashier devices connected yet. Share the pairing code above to connect a cashier.
                          </Text>
                        </View>
                      );
                    }
                    return activeCashiers.map((d) => {
                      const isLiveOnline = connectedDevices.some((c) => c.deviceId === d.deviceId);
                      const isRemoving = revokingDeviceId === d.deviceId;
                      const assignedQr = savedQrs.find(
                        (q) =>
                          q.merchantId === d.merchantId ||
                          (!q.merchantId &&
                            d.merchantId === merchant.merchantId &&
                            q.vpa.trim().toLowerCase() ===
                              (merchant.vpa || '').trim().toLowerCase())
                      );
                      const assignedLabel = assignedQr?.branchNote
                        ? `${assignedQr.branchNote} · ${assignedQr.vpa}`
                        : assignedQr?.vpa ||
                          (d.merchantId === merchant.merchantId
                            ? merchant.branchNote
                              ? `${merchant.branchNote} · ${merchant.vpa}`
                              : merchant.vpa
                            : d.merchantId);
                      return (
                        <View
                          key={d.deviceId}
                          style={[
                            styles.cashierDeviceCard,
                            {
                              backgroundColor: theme.background,
                              borderColor: theme.hairline,
                            },
                          ]}
                        >
                          <View style={styles.cashierDeviceTopRow}>
                            <MaterialCommunityIcons
                              name="cellphone-key"
                              size={18}
                              color={theme.primaryAccent}
                            />
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.deviceName, { color: theme.text }]} numberOfLines={1}>
                                {d.deviceName || 'Cashier Device'}
                              </Text>
                              <View style={styles.deviceStatusRow}>
                                <View
                                  style={[
                                    styles.deviceStatusDot,
                                    { backgroundColor: isLiveOnline ? theme.success : theme.textMuted },
                                  ]}
                                />
                                <Text
                                  style={[
                                    styles.deviceStatusText,
                                    { color: isLiveOnline ? theme.success : theme.textMuted },
                                  ]}
                                >
                                  {d.cashierPhone ? `${d.cashierPhone} • ` : ''}
                                  {isLiveOnline ? 'Online • Live sync' : 'Offline'}
                                </Text>
                              </View>
                              {assignedLabel ? (
                                <View
                                  style={[
                                    styles.assignedQrLine,
                                    {
                                      backgroundColor: theme.surface,
                                      borderColor: theme.hairline,
                                    },
                                  ]}
                                >
                                  <MaterialCommunityIcons
                                    name="qrcode"
                                    size={11}
                                    color={theme.primaryAccent}
                                  />
                                  <Text
                                    style={[
                                      styles.assignedQrLineText,
                                      { color: theme.textSecondary },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {assignedLabel}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            <View style={styles.deviceActionBtns}>
                              {savedQrs.length > 0 ? (
                                <Pressable
                                  onPress={() => {
                                    void Haptics.selectionAsync().catch(() => { });
                                    setAssigningCashier(d);
                                  }}
                                  style={[
                                    styles.assignQrBtn,
                                    { backgroundColor: theme.primaryLight },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.assignQrBtnText,
                                      { color: theme.primaryAccent },
                                    ]}
                                  >
                                    Assign QR
                                  </Text>
                                </Pressable>
                              ) : null}
                              <Pressable
                                onPress={() => handleRevokeCashier(d.deviceId, d.deviceName || 'Cashier Device')}
                                disabled={isRemoving}
                                style={[
                                  styles.revokeBtn,
                                  { backgroundColor: theme.dangerLight },
                                  isRemoving && { opacity: 0.6 },
                                ]}
                              >
                                <Text style={[styles.revokeBtnText, { color: theme.danger }]}>
                                  {isRemoving ? '...' : 'Remove'}
                                </Text>
                              </Pressable>
                            </View>
                          </View>

                          <View
                            style={[
                              styles.cashierToggleDivider,
                              { backgroundColor: theme.hairline },
                            ]}
                          />
                          <View style={styles.cashierToggleRow}>
                            <View style={{ flex: 1, marginRight: 10 }}>
                              <View style={styles.cashierToggleTitleRow}>
                                <MaterialCommunityIcons
                                  name={d.hideTotals ? 'eye-off-outline' : 'eye-outline'}
                                  size={14}
                                  color={d.hideTotals ? theme.primaryAccent : theme.textSecondary}
                                />
                                <Text style={[styles.cashierToggleTitle, { color: theme.text }]}>
                                  Hide Total Revenue
                                </Text>
                              </View>
                              <Text style={[styles.cashierToggleSub, { color: theme.textMuted }]}>
                                Hides totals, reports &amp; settings on this phone
                              </Text>
                            </View>
                            <Switch
                              value={Boolean(d.hideTotals)}
                              disabled={togglingTotalsDeviceId === d.deviceId}
                              accessibilityLabel={`Hide total revenue for ${d.deviceName || 'Cashier Device'}`}
                              onValueChange={(val) =>
                                void handleToggleCashierHideTotals(d, val)
                              }
                              trackColor={{ false: theme.border, true: theme.primaryMuted }}
                              thumbColor={d.hideTotals ? theme.primaryAccent : '#FFFFFF'}
                            />
                          </View>
                        </View>
                      );
                    });
                  })()}

                  {savedQrs.length > 1 ? (
                    <Text
                      style={[
                        styles.assignRoutingNote,
                        { color: theme.textMuted },
                      ]}
                    >
                      All incoming payments ring on this Admin phone and automatically route to the cashier assigned to the matching QR.
                    </Text>
                  ) : null}

                    </>
                  )}
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* 3. Permissions & Power Sheet */}
      <Modal
        visible={activeSheet === 'reliability'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.sheetBackdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
            <SheetHeader
              theme={theme}
              title="Permissions & Power"
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets
            >
              <ToggleRow
                theme={theme}
                label="Keep Background Sync Active"
                sub="Keeps voice alerts working with screen off"
                value={settings.foregroundServiceEnabled}
                onValueChange={(v) =>
                  updateSettings({ foregroundServiceEnabled: v })
                }
              />
              <ToggleRow
                theme={theme}
                label="Keep Screen Awake at Counter"
                sub="Prevents phone sleep while active"
                value={settings.keepScreenAwake}
                onValueChange={(v) => updateSettings({ keepScreenAwake: v })}
              />

              {androidListenerStatus === 'denied' ? (
                <>
                  <Pressable
                    onPress={() => void openAppInfoSettings()}
                    style={[
                      styles.secondaryBtn,
                      { marginTop: 12, backgroundColor: theme.background },
                    ]}
                  >
                    <Text
                      style={[
                        styles.secondaryBtnText,
                        { color: theme.text },
                      ]}
                    >
                      1. Allow Restricted Settings (App Info)
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setActiveSheet(null);
                      setShowDisclosureModal(true);
                    }}
                    style={[
                      styles.fullPrimaryBtn,
                      { marginTop: 8, backgroundColor: theme.primary },
                    ]}
                  >
                    <Text style={styles.fullPrimaryBtnText}>
                      2. Grant Notification Access
                    </Text>
                  </Pressable>
                </>
              ) : !isListenerBound ? (
                <Pressable
                  onPress={() => void rebindAndroidListener()}
                  style={[
                    styles.fullPrimaryBtn,
                    { marginTop: 12, backgroundColor: theme.primary },
                  ]}
                >
                  <Text style={styles.fullPrimaryBtnText}>
                    Reconnect UPI Notification Service
                  </Text>
                </Pressable>
              ) : null}

              {!batteryOptimizedOff ? (
                <Pressable
                  onPress={() => void requestBatteryWhitelist()}
                  style={[
                    styles.secondaryBtn,
                    { marginTop: 10, backgroundColor: theme.primaryLight },
                  ]}
                >
                  <Text
                    style={[
                      styles.secondaryBtnText,
                      { color: theme.primaryAccent },
                    ]}
                  >
                    Disable Battery Optimization
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Manage Payment Apps Sheet */}
      <Modal
        visible={activeSheet === 'apps'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.sheetBackdrop}>
          <View
            style={[
              styles.appsSheetContainer,
              { backgroundColor: theme.surface },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: theme.textMuted }]} />

            <View style={[styles.appsSheetHeader, { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.appsSheetTitle, { color: theme.text }]}>
                  Manage Payment Apps
                </Text>
                <Text style={[styles.appsSheetSub, { color: theme.textSecondary }]}>
                  Voice alerts ring only for the selected apps
                </Text>
              </View>
              {installedApps.length > 0 ? (
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    const allChecked = draftWatchedPackages.length >= installedApps.length;
                    setDraftWatchedPackages(allChecked ? [] : installedApps.map((a) => a.packageName));
                  }}
                  style={[styles.refreshMiniBtn, { backgroundColor: theme.primaryLight, marginTop: 4 }]}
                >
                  <Text style={[styles.refreshMiniText, { color: theme.primaryAccent }]}>
                    {draftWatchedPackages.length >= installedApps.length ? 'Clear All' : 'Select All'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={styles.appsSheetList}
            >
              {loadingInstalledApps && installedApps.length === 0 ? (
                <View style={styles.emptyInstalledBox}>
                  <ActivityIndicator size="small" color={theme.primaryAccent} />
                  <Text style={[styles.emptyInstalledText, { color: theme.textMuted }]}>
                    Scanning installed UPI apps on this device...
                  </Text>
                </View>
              ) : installedApps.length === 0 ? (
                <View
                  style={[
                    styles.emptyInstalledBox,
                    { backgroundColor: theme.background, borderRadius: 16, padding: 18 },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="cellphone-information"
                    size={24}
                    color={theme.textMuted}
                  />
                  <Text style={[styles.emptyInstalledText, { color: theme.textSecondary }]}>
                    {Platform.OS === 'android'
                      ? 'No installed UPI apps detected. Install or update PhonePe, GPay, Paytm, BHIM, or rebuild the Android APK to enable native app detection.'
                      : 'Installed UPI app detection is available on Android devices.'}
                  </Text>
                </View>
              ) : (
                installedApps.map((app) => {
                  const checked = draftWatchedPackages.includes(app.packageName);
                  return (
                    <Pressable
                      key={app.packageName}
                      onPress={() => toggleInstalledApp(app.packageName)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      style={[
                        styles.paymentAppCard,
                        {
                          backgroundColor: isDark ? theme.background : '#F7F3FD',
                          borderColor: checked && isDark ? theme.primaryAccent : 'transparent',
                          borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
                        },
                      ]}
                    >
                      {app.iconDataUri ? (
                        <Image
                          source={{ uri: app.iconDataUri }}
                          style={styles.paymentAppIconImg}
                          resizeMode="cover"
                        />
                      ) : (
                        <View
                          style={[
                            styles.paymentAppBadge,
                            { backgroundColor: theme.primaryLight },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="apps"
                            size={20}
                            color={theme.primaryAccent}
                          />
                        </View>
                      )}

                      <View style={{ flex: 1 }}>
                        <Text
                          style={[styles.paymentAppName, { color: theme.text }]}
                          numberOfLines={1}
                        >
                          {app.label}
                        </Text>
                        {app.isDefault ? (
                          <Text
                            style={[
                              styles.paymentAppDefaultTag,
                              { color: theme.primaryAccent },
                            ]}
                          >
                            Default
                          </Text>
                        ) : null}
                      </View>

                      <View
                        style={[
                          styles.paymentAppCheckbox,
                          {
                            backgroundColor: checked ? theme.primary : 'transparent',
                            borderColor: checked ? theme.primary : theme.textMuted,
                          },
                        ]}
                      >
                        {checked ? (
                          <MaterialCommunityIcons name="check" size={14} color="#FFFFFF" />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            <Pressable
              onPress={() => void handleSavePaymentApps()}
              style={({ pressed }) => [
                styles.appsSaveBtn,
                { backgroundColor: theme.primary },
                pressed && { opacity: 0.9 },
              ]}
            >
              <Text style={styles.appsSaveBtnText}>Save</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Subscription Timeline & Upgrade Sheet */}
      <SubscriptionSheetModal
        visible={SUBSCRIPTION_TRIAL_ENABLED && activeSheet === 'subscription'}
        initialTab={subscriptionSnapshot.status === 'expired' ? 'upgrade' : 'timeline'}
        onClose={() => setActiveSheet(null)}
      />

      {/* Google Play Prominent Disclosure Modal */}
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
              BOL PAISA uses Android Notification Access solely to detect incoming UPI credit alerts from your payment apps and bank SMS so it can announce received amounts out loud—even when the screen is off.
            </Text>
            <Text style={[styles.modalBody, { color: theme.textSecondary }]}>
              Non-payment messages, chats, OTPs, and outgoing debits are immediately ignored and never stored or uploaded.
            </Text>
            <View style={styles.inlineRow}>
              <Pressable
                onPress={() => setShowDisclosureModal(false)}
                style={[
                  styles.secondaryBtn,
                  { flex: 1, backgroundColor: theme.primaryLight },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: theme.primaryAccent },
                  ]}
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
                  styles.smallPrimaryBtn,
                  {
                    flex: 1,
                    alignItems: 'center',
                    backgroundColor: theme.primary,
                  },
                ]}
              >
                <Text style={styles.smallPrimaryBtnText}>Continue</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function MenuRow({
  theme,
  icon,
  iconBg,
  iconColor,
  title,
  subtitle,
  badge,
  badgeBg,
  badgeColor,
  onPress,
  showDivider = false,
}: {
  theme: ThemePalette;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  iconBg?: string;
  iconColor?: string;
  title: string;
  subtitle: string;
  badge?: string;
  badgeBg?: string;
  badgeColor?: string;
  onPress: () => void;
  showDivider?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [
        styles.menuRow,
        showDivider && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.hairline,
        },
        pressed && { backgroundColor: theme.surfaceAlt },
      ]}
    >
      <View
        style={[
          styles.menuIconWrap,
          { backgroundColor: iconBg || theme.primaryLight },
        ]}
      >
        <MaterialCommunityIcons
          name={icon}
          size={20}
          color={iconColor || theme.primaryAccent}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.menuTitle, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.menuSub, { color: theme.textMuted }]} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {badge ? (
        <View
          style={[
            styles.badgePill,
            { backgroundColor: badgeBg || theme.warningLight },
          ]}
        >
          <Text
            style={[
              styles.badgePillText,
              { color: badgeColor || theme.warning },
            ]}
          >
            {badge}
          </Text>
        </View>
      ) : null}
      <MaterialCommunityIcons
        name="chevron-right"
        size={20}
        color={theme.textMuted}
      />
    </Pressable>
  );
}

function SheetHeader({
  theme,
  title,
  onClose,
}: {
  theme: ThemePalette;
  title: string;
  onClose: () => void;
}) {
  return (
    <View style={styles.sheetHeader}>
      <Text style={[styles.sheetTitle, { color: theme.text }]}>{title}</Text>
      <Pressable
        onPress={onClose}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Close ${title}`}
      >
        <MaterialCommunityIcons name="close" size={22} color={theme.textMuted} />
      </Pressable>
    </View>
  );
}

function ToggleRow({
  theme,
  label,
  sub,
  value,
  disabled = false,
  onValueChange,
}: {
  theme: ThemePalette;
  label: string;
  sub: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (val: boolean) => void;
}) {
  return (
    <View
      style={[
        styles.toggleRow,
        { borderBottomColor: theme.hairline, opacity: disabled ? 0.65 : 1 },
      ]}
    >
      <View style={{ flex: 1, marginRight: 10 }}>
        <Text style={[styles.toggleLabel, { color: theme.text }]}>{label}</Text>
        <Text style={[styles.toggleSub, { color: theme.textMuted }]}>{sub}</Text>
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        trackColor={{ false: theme.border, true: theme.primaryMuted }}
        thumbColor={value ? theme.primaryAccent : '#FFFFFF'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
  },
  profileAvatar: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  profileAvatarText: {
    fontSize: 16,
    fontFamily: FontFamily.extraBold,
  },
  profileName: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
  },
  profileMeta: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  sectionKicker: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.7,
    marginBottom: 7,
    marginTop: 4,
    marginLeft: 4,
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  roleBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.4,
  },
  themeCard: {
    borderRadius: 18,
    padding: 6,
    marginBottom: 14,
  },
  themeSegmented: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  themePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
  },
  themePillActive: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  themePillText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  warnText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  menuCard: {
    borderRadius: 20,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: 16,
  },
  menuIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  menuTitle: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
  menuSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginRight: 6,
  },
  badgePillText: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
  },
  wizardLink: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  wizardLinkText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.52)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    maxHeight: '86%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
  },
  langGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  langChip: {
    width: '48%',
    borderRadius: 14,
    padding: 12,
  },
  langNative: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  langSub: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toggleLabel: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  toggleSub: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  sectionLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    marginTop: 14,
    marginBottom: 6,
  },
  speedRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  speedBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  speedText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  pairingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  pairingLabel: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
  },
  pairingCode: {
    fontSize: 24,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 3,
    marginTop: 2,
  },
  copyChip: {
    padding: 9,
    borderRadius: 99,
  },
  devicesSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 8,
  },
  refreshMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  refreshMiniText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
  },
  emptyDevicesBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyDevicesText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.regular,
    lineHeight: 17,
  },
  deviceStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  deviceStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  deviceStatusText: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
  },
  voicePreviewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  voicePreviewTitle: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
  voicePreviewSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  previewVoiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  previewVoiceBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  voiceModelList: {
    gap: 8,
    marginBottom: 12,
  },
  voiceModelCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  voiceModelTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  voiceModelName: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
  voiceModelBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  voiceModelBadgeText: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
  },
  voiceModelSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  systemVoiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  systemVoiceName: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  systemVoiceSub: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    marginTop: 1,
  },
  langPillsRow: {
    gap: 8,
    paddingBottom: 4,
    marginBottom: 8,
  },
  langPillClean: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  langNativeClean: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  voiceAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceAvatarText: {
    fontSize: 13,
    fontFamily: FontFamily.extraBold,
  },
  speedSegmented: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    gap: 4,
    marginBottom: 14,
  },
  speedBtnClean: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  appsSheetContainer: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '88%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    opacity: 0.45,
    marginBottom: 14,
  },
  appsSheetHeader: {
    marginBottom: 14,
  },
  appsSheetTitle: {
    fontSize: 22,
    fontFamily: FontFamily.extraBold,
    letterSpacing: -0.3,
  },
  appsSheetSub: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    marginTop: 4,
  },
  appsSheetList: {
    gap: 10,
    paddingBottom: 16,
  },
  paymentAppCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  paymentAppIconImg: {
    width: 40,
    height: 40,
    borderRadius: 11,
  },
  emptyInstalledBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    paddingHorizontal: 14,
    gap: 10,
  },
  emptyInstalledText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    textAlign: 'center',
    lineHeight: 19,
  },
  paymentAppBadge: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentAppBadgeText: {
    fontFamily: FontFamily.extraBold,
  },
  paymentAppName: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  paymentAppDefaultTag: {
    fontSize: 11.5,
    fontFamily: FontFamily.semiBold,
    marginTop: 1,
  },
  paymentAppCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appsSaveBtn: {
    height: 52,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  appsSaveBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontFamily: FontFamily.bold,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    gap: 10,
  },
  cashierDeviceCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
  },
  cashierDeviceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cashierToggleDivider: {
    height: StyleSheet.hairlineWidth,
    marginTop: 10,
    marginBottom: 8,
  },
  cashierToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cashierToggleTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  cashierToggleTitle: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  cashierToggleSub: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    marginTop: 1,
  },
  deviceName: {
    fontSize: 13.5,
    fontFamily: FontFamily.semiBold,
  },
  assignedQrLine: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 5,
    maxWidth: '100%',
  },
  assignedQrLineText: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
  },
  deviceActionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  assignQrBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  assignQrBtnText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  revokeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  revokeBtnText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  assignRoutingNote: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    lineHeight: 16,
    marginTop: 12,
  },
  assignPickerWrap: {
    paddingBottom: 6,
  },
  assignPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  assignBackBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assignPickerTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  assignPickerSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  assignListCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  assignQrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 10,
  },
  assignQrIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assignQrTitle: {
    fontSize: 13.5,
    fontFamily: FontFamily.semiBold,
  },
  assignQrVpa: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 1,
  },
  assignActivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  assignActivePillText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  inlineRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  smallPrimaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  smallPrimaryBtnText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 13,
  },
  fullPrimaryBtn: {
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  fullPrimaryBtnText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 14,
  },
  secondaryBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
  },
  otpHint: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    marginTop: 6,
  },
  healthCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  healthText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    marginRight: 8,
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
    marginBottom: 10,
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
  qrLimitNote: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    lineHeight: 15,
    marginTop: 8,
  },
  signOutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  signOutPillText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  authFooterRow: {
    marginTop: 6,
    gap: 6,
  },
  signOutFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 16,
    marginTop: 6,
  },
  signOutFullText: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  isoCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 10,
  },
  isoToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  isoTitle: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
  isoSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    lineHeight: 16,
    marginTop: 2,
  },
  isoSectionLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 8,
    marginBottom: 8,
  },
  voiceDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 8,
  },
  langSquareGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
    marginBottom: 8,
  },
  langSquareTile: {
    width: '48.6%',
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    gap: 2,
  },
  langSquareNative: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  langSquareSub: {
    fontSize: 10.5,
    fontFamily: FontFamily.medium,
  },
});
