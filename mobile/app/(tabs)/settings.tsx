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
import * as Speech from 'expo-speech';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  ThemePalette,
  cardShadowStyle,
} from '@/src/constants/theme';
import {
  DeviceVoiceOption,
  VOICE_LANGUAGES,
  filterAndFormatDeviceVoices,
} from '@/src/utils/voiceTemplates';
import {
  InstalledPaymentApp,
  getInstalledPaymentApps,
} from '@/src/services/androidNotificationListener';
import {
  QR_PROVIDER_APP_GROUPS,
  inferQrProviderFromVpa,
} from '@/src/utils/upiParser';
import { ThemePreference, VoiceLanguageCode } from '@/src/types/soundbox';
import { SubscriptionSheetModal } from '@/src/components/settings/SubscriptionSheetModal';

type ActiveSheet =
  | 'voice'
  | 'qr_isolation'
  | 'apps'
  | 'devices'
  | 'reliability'
  | 'subscription'
  | null;

export default function SettingsScreen() {
  const {
    isSignedIn,
    theme,
    isDark,
    merchant,
    settings,
    authSession,
    connectedDevices,
    registeredDevices,
    socketState,
    androidListenerStatus,
    isListenerBound,
    smsPermissionGranted,
    ttsLanguageAvailable,
    batteryOptimizedOff,
    mediaVolumePercent,
    subscriptionSnapshot,
    updateSettings,
    saveMerchantProfile,
    signOut,
    pairCashier,
    revokeRegisteredDevice,
    refreshFromServer,
    testSampleAnnouncement,
    testCashierRing,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    requestSmsBackupAccess,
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
  const [refreshingDevices, setRefreshingDevices] = useState(false);
  const [testingCashierRing, setTestingCashierRing] = useState(false);
  const [deviceVoices, setDeviceVoices] = useState<DeviceVoiceOption[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [voiceDropdownOpen, setVoiceDropdownOpen] = useState(false);
  const [installedApps, setInstalledApps] = useState<InstalledPaymentApp[]>([]);
  const [loadingInstalledApps, setLoadingInstalledApps] = useState(false);
  const [draftWatchedPackages, setDraftWatchedPackages] = useState<string[]>([]);
  const [draftAcct4, setDraftAcct4] = useState('');
  const [draftQrPackages, setDraftQrPackages] = useState<string[]>([]);

  useEffect(() => {
    if (activeSheet === 'qr_isolation') {
      setDraftAcct4((merchant.linkedAccountLast4 || '').replace(/\D/g, '').slice(-4));
      setDraftQrPackages(merchant.qrAllowedPackages || []);
    }
  }, [activeSheet, merchant.linkedAccountLast4, merchant.qrAllowedPackages]);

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
    if (draftWatchedPackages.length === 0) {
      showToast('Select at least 1 installed app to monitor', 'error');
      return;
    }
    const allSelected =
      installedApps.length > 0 &&
      draftWatchedPackages.length >= installedApps.length;
    await updateSettings({
      watchedPackages: draftWatchedPackages,
      universalListenAllApps: allSelected,
    });
    setActiveSheet(null);
    showToast(
      `Monitoring ${draftWatchedPackages.length} installed app${draftWatchedPackages.length === 1 ? '' : 's'}`,
      'success'
    );
  };

  const qrProviderInfo = inferQrProviderFromVpa(merchant.vpa || '');

  const packagesMatch = (a: string[], b: string[]) =>
    a.length === b.length && a.every((pkg) => b.includes(pkg));

  const handleSaveQrIsolation = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const cleanDigits = draftAcct4.replace(/\D/g, '');
    if (cleanDigits.length > 0 && cleanDigits.length !== 4) {
      showToast('Enter all 4 digits of your Bank A/c or leave blank', 'error');
      return;
    }
    await saveMerchantProfile({
      linkedAccountLast4: cleanDigits,
      qrAllowedPackages: draftQrPackages,
    });
    setActiveSheet(null);
    showToast(
      settings.onlyAddedQrAlerts
        ? 'QR isolation settings saved'
        : 'QR isolation preferences saved (currently off)',
      'success'
    );
  };

  useEffect(() => {
    if (activeSheet === 'devices') {
      setRefreshingDevices(true);
      void refreshFromServer().finally(() => setRefreshingDevices(false));
    }
  }, [activeSheet, refreshFromServer]);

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
  const selectedDeviceVoice = deviceVoices.find(
    (v) => v.identifier === settings.voiceIdentifier
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingVoices(true);
    Speech.getAvailableVoicesAsync()
      .then((voices) => {
        if (cancelled) return;
        setDeviceVoices(filterAndFormatDeviceVoices(voices || [], settings.language));
      })
      .catch(() => {
        if (!cancelled) setDeviceVoices([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingVoices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSheet, settings.language]);

  const handleLanguagePick = async (code: VoiceLanguageCode) => {
    void Haptics.selectionAsync().catch(() => { });
    await updateSettings({ language: code, voiceIdentifier: '' });
    await saveMerchantProfile({ language: code });
    setTimeout(() => testSampleAnnouncement(), 90);
  };

  const handleDeviceVoicePick = async (identifier: string) => {
    void Haptics.selectionAsync().catch(() => { });
    setVoiceDropdownOpen(false);
    await updateSettings({ voiceIdentifier: identifier });
    setTimeout(() => testSampleAnnouncement(), 90);
  };

  const isCashier = settings.deviceRole === 'cashier';

  const handlePairShop = async () => {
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
    (androidListenerStatus !== 'denied' || smsPermissionGranted) &&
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
        <MenuRow
          theme={theme}
          icon="translate"
          title="Voice & Language"
          subtitle={`${currentLangObj?.nativeLabel || settings.language} • ${selectedDeviceVoice?.displayName || 'Auto Voice'
            }`}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => { });
            setActiveSheet('voice');
          }}
          showDivider
        />
        {!isCashier ? (
          <MenuRow
            theme={theme}
            icon="qrcode-scan"
            title="QR Alert Isolation"
            subtitle={
              settings.onlyAddedQrAlerts
                ? merchant.vpa
                  ? `Only ${merchant.vpa}${merchant.linkedAccountLast4 ? ` • A/c **${merchant.linkedAccountLast4}` : ''}`
                  : 'Announcing only your added QR'
                : 'Off • Announces all payment notifications'
            }
            badge={settings.onlyAddedQrAlerts ? 'Active' : undefined}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => { });
              setActiveSheet('qr_isolation');
            }}
            showDivider
          />
        ) : null}
        {!isCashier ? (
          <MenuRow
            theme={theme}
            icon="wallet-outline"
            title="Manage Payment Apps"
            subtitle={
              installedApps.length > 0
                ? settings.universalListenAllApps
                  ? `All ${installedApps.length} installed UPI apps`
                  : `${activeInstalledCount} of ${installedApps.length} installed apps`
                : 'Select installed UPI apps to monitor'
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
            icon="crown-outline"
            title="Subscription & Upgrade"
            subtitle={`${subscriptionSnapshot.plan.name} • ${subscriptionSnapshot.nextActionSummary}`}
            badge={
              subscriptionSnapshot.status === 'expired'
                ? 'Expired'
                : subscriptionSnapshot.status === 'trial'
                  ? 'Trial'
                  : subscriptionSnapshot.upgradeWindow.urgency === 'soon'
                    ? 'Upgrade'
                    : undefined
            }
            onPress={() => {
              void Haptics.selectionAsync().catch(() => { });
              setActiveSheet('subscription');
            }}
            showDivider
          />
        ) : null}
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
                    {selectedDeviceVoice?.displayName || 'Auto Voice'}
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
              <View style={styles.langSquareGrid}>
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
              <View style={styles.devicesSectionHeader}>
                <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 0, marginBottom: 0 }]}>
                  Alert Voice
                </Text>
                <Pressable
                  onPress={() => void openTtsVoiceInstall()}
                  style={[styles.refreshMiniBtn, { backgroundColor: theme.background }]}
                >
                  <MaterialCommunityIcons
                    name="download-outline"
                    size={14}
                    color={theme.primaryAccent}
                  />
                  <Text style={[styles.refreshMiniText, { color: theme.primaryAccent }]}>
                    Get Free Voices
                  </Text>
                </Pressable>
              </View>

              <Pressable
                onPress={() => {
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
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.isoTitle, { color: theme.text }]} numberOfLines={1}>
                    {selectedDeviceVoice?.displayName || 'Auto (Default)'}
                  </Text>
                  <Text style={[styles.isoSub, { color: theme.textMuted }]} numberOfLines={1}>
                    {selectedDeviceVoice?.subtitle ||
                      `Best match for ${currentLangObj?.label || settings.language}`}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name={voiceDropdownOpen ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={theme.textMuted}
                />
              </Pressable>

              {voiceDropdownOpen ? (
                <View
                  style={[
                    styles.isoCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                      paddingVertical: 4,
                      paddingHorizontal: 6,
                      maxHeight: 220,
                    },
                  ]}
                >
                  <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false}>
                    <Pressable
                      onPress={() => void handleDeviceVoicePick('')}
                      style={[
                        styles.voiceDropdownItem,
                        !settings.voiceIdentifier && { backgroundColor: theme.primaryLight },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.systemVoiceName,
                            {
                              color: !settings.voiceIdentifier
                                ? theme.primaryAccent
                                : theme.text,
                            },
                          ]}
                        >
                          Auto (Default)
                        </Text>
                        <Text style={[styles.systemVoiceSub, { color: theme.textMuted }]}>
                          Best match for {currentLangObj?.label || settings.language}
                        </Text>
                      </View>
                      {!settings.voiceIdentifier ? (
                        <MaterialCommunityIcons
                          name="check"
                          size={18}
                          color={theme.primaryAccent}
                        />
                      ) : null}
                    </Pressable>

                    {loadingVoices ? (
                      <Text
                        style={[
                          styles.systemVoiceSub,
                          { color: theme.textMuted, padding: 10 },
                        ]}
                      >
                        Loading voices...
                      </Text>
                    ) : (
                      deviceVoices.map((v) => {
                        const selected = settings.voiceIdentifier === v.identifier;
                        return (
                          <Pressable
                            key={v.identifier}
                            onPress={() => void handleDeviceVoicePick(v.identifier)}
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
                                {v.displayName}
                              </Text>
                              <Text
                                style={[styles.systemVoiceSub, { color: theme.textMuted }]}
                                numberOfLines={1}
                              >
                                {v.subtitle}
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
                      })
                    )}
                  </ScrollView>
                </View>
              ) : null}

              {/* Step 3: Speed & Soundbox Alert Options */}
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                Speech Speed
              </Text>
              <View style={[styles.speedSegmented, { backgroundColor: theme.background }]}>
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
                  onValueChange={(v) => updateSettings({ playChime: v })}
                />
                <ToggleRow
                  theme={theme}
                  label="Boost App Volume (+18 dB)"
                  sub="Raises Soundbox alert volume without changing phone sliders"
                  value={settings.autoMaxVolume}
                  onValueChange={(v) => updateSettings({ autoMaxVolume: v })}
                />
                <ToggleRow
                  theme={theme}
                  label="Announce UPI App Name"
                  sub="Says PhonePe, Google Pay, Paytm, CRED, etc."
                  value={settings.announceAppName}
                  onValueChange={(v) => updateSettings({ announceAppName: v })}
                />
                <ToggleRow
                  theme={theme}
                  label="Announce Payer Name"
                  sub="Reads customer name when available"
                  value={settings.announcePayerName}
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
                    You are signed in as a Cashier. Payment alerts and history sync live from the shop admin phone. Only the shop admin can change QR, pairing code, or permissions.
                  </Text>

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
                      Connected Cashier Devices ({registeredDevices.filter((d) => !d.revoked && d.deviceId !== authSession.deviceId).length})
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
                      (d) => !d.revoked && d.deviceId !== authSession.deviceId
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
                      return (
                        <View
                          key={d.deviceId}
                          style={[
                            styles.deviceRow,
                            { borderBottomColor: theme.hairline, borderBottomWidth: StyleSheet.hairlineWidth },
                          ]}
                        >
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
                          </View>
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
                              {isRemoving ? 'Removing...' : 'Remove'}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    });
                  })()}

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

              {!smsPermissionGranted ? (
                <Pressable
                  onPress={() => void requestSmsBackupAccess()}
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
                    Enable Bank SMS Backup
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

            <View style={styles.appsSheetHeader}>
              <Text style={[styles.appsSheetTitle, { color: theme.text }]}>
                Manage Payment Apps
              </Text>
              <Text style={[styles.appsSheetSub, { color: theme.textSecondary }]}>
                Select additional apps to monitor for payment alerts
              </Text>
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

      {/* QR Alert Isolation Sheet */}
      <Modal
        visible={activeSheet === 'qr_isolation'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.sheetBackdrop}>
          <View style={[styles.appsSheetContainer, { backgroundColor: theme.surface }]}>
            <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
            <SheetHeader
              theme={theme}
              title="QR Alert Isolation"
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={{ paddingBottom: 12 }}
            >
              {/* Primary Toggle Card */}
              <View
                style={[
                  styles.isoCard,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.hairline,
                  },
                ]}
              >
                <View style={styles.isoToggleRow}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={[styles.isoTitle, { color: theme.text }]}>
                      Only Added QR Alerts
                    </Text>
                    <Text style={[styles.isoSub, { color: theme.textMuted }]}>
                      Silence payments from other QRs, apps, or bank accounts
                    </Text>
                  </View>
                  <Switch
                    value={settings.onlyAddedQrAlerts}
                    onValueChange={(v) => {
                      void Haptics.selectionAsync().catch(() => {});
                      void updateSettings({ onlyAddedQrAlerts: v });
                    }}
                    trackColor={{ false: theme.border, true: theme.primaryMuted }}
                    thumbColor={settings.onlyAddedQrAlerts ? theme.primaryAccent : '#FFFFFF'}
                  />
                </View>
              </View>

              {/* Active QR Summary */}
              <View
                style={[
                  styles.isoCard,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.hairline,
                    opacity: settings.onlyAddedQrAlerts ? 1 : 0.5,
                  },
                ]}
              >
                <View style={styles.isoCardHeader}>
                  <Text style={[styles.isoMicroLabel, { color: theme.textMuted }]}>
                    ACTIVE QR
                  </Text>
                  <View
                    style={[
                      styles.isoStatusPill,
                      {
                        backgroundColor:
                          draftQrPackages.length > 0 || qrProviderInfo.packages.length > 0
                            ? theme.primaryLight
                            : theme.surfaceAlt,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.isoStatusText,
                        {
                          color:
                            draftQrPackages.length > 0 || qrProviderInfo.packages.length > 0
                              ? theme.primaryAccent
                              : theme.textMuted,
                        },
                      ]}
                    >
                      {draftQrPackages.length > 0
                        ? 'Custom app'
                        : qrProviderInfo.packages.length > 0
                          ? qrProviderInfo.label
                          : 'Select app or A/c'}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.isoVpaText, { color: theme.text }]} numberOfLines={1}>
                  {merchant.vpa || 'No QR added yet'}
                </Text>
              </View>

              {/* Receiving App & Bank A/c Controls */}
              <View
                pointerEvents={settings.onlyAddedQrAlerts ? 'auto' : 'none'}
                style={{ opacity: settings.onlyAddedQrAlerts ? 1 : 0.45 }}
              >
                <Text style={[styles.isoSectionLabel, { color: theme.textMuted }]}>
                  Receiving App
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.isoChipRow}
                >
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setDraftQrPackages([]);
                    }}
                    style={[
                      styles.isoChip,
                      {
                        backgroundColor:
                          draftQrPackages.length === 0 ? theme.primaryLight : theme.background,
                        borderColor:
                          draftQrPackages.length === 0 ? theme.primaryAccent : theme.hairline,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.isoChipText,
                        {
                          color:
                            draftQrPackages.length === 0
                              ? theme.primaryAccent
                              : theme.textSecondary,
                        },
                      ]}
                    >
                      Auto ({qrProviderInfo.label || 'QR'})
                    </Text>
                  </Pressable>
                  {QR_PROVIDER_APP_GROUPS.map((group) => {
                    const selected =
                      draftQrPackages.length > 0 &&
                      packagesMatch(draftQrPackages, group.packages);
                    return (
                      <Pressable
                        key={group.id}
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setDraftQrPackages(group.packages);
                        }}
                        style={[
                          styles.isoChip,
                          {
                            backgroundColor: selected ? theme.primaryLight : theme.background,
                            borderColor: selected ? theme.primaryAccent : theme.hairline,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.isoChipText,
                            { color: selected ? theme.primaryAccent : theme.textSecondary },
                          ]}
                        >
                          {group.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.isoSectionLabel, { color: theme.textMuted }]}>
                  Bank A/c Last 4 (Optional)
                </Text>
                <View
                  style={[
                    styles.isoInputWrap,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  <Text style={[styles.isoInputPrefix, { color: theme.textMuted }]}>
                    ••••
                  </Text>
                  <TextInput
                    value={draftAcct4}
                    onChangeText={(t) => setDraftAcct4(t.replace(/\D/g, '').slice(0, 4))}
                    keyboardType="number-pad"
                    maxLength={4}
                    placeholder="4812"
                    placeholderTextColor={theme.textMuted}
                    style={[styles.isoInputField, { color: theme.text }]}
                  />
                  {draftAcct4.length > 0 ? (
                    <Pressable
                      onPress={() => setDraftAcct4('')}
                      hitSlop={8}
                      accessibilityLabel="Clear bank account digits"
                    >
                      <MaterialCommunityIcons
                        name="close-circle"
                        size={17}
                        color={theme.textMuted}
                      />
                    </Pressable>
                  ) : null}
                </View>
                <Text style={[styles.isoHint, { color: theme.textMuted }]}>
                  Silences Bank SMS alerts for other account numbers.
                </Text>
              </View>
            </ScrollView>

            <Pressable
              onPress={() => void handleSaveQrIsolation()}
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
        visible={activeSheet === 'subscription'}
        initialTab="timeline"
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
  title,
  subtitle,
  badge,
  onPress,
  showDivider = false,
}: {
  theme: ThemePalette;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  subtitle: string;
  badge?: string;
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
        style={[styles.menuIconWrap, { backgroundColor: theme.primaryLight }]}
      >
        <MaterialCommunityIcons
          name={icon}
          size={20}
          color={theme.primaryAccent}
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
          style={[styles.badgePill, { backgroundColor: theme.warningLight }]}
        >
          <Text style={[styles.badgePillText, { color: theme.warning }]}>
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
  onValueChange,
}: {
  theme: ThemePalette;
  label: string;
  sub: string;
  value: boolean;
  onValueChange: (val: boolean) => void;
}) {
  return (
    <View style={[styles.toggleRow, { borderBottomColor: theme.hairline }]}>
      <View style={{ flex: 1, marginRight: 10 }}>
        <Text style={[styles.toggleLabel, { color: theme.text }]}>{label}</Text>
        <Text style={[styles.toggleSub, { color: theme.textMuted }]}>{sub}</Text>
      </View>
      <Switch
        value={value}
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
    paddingVertical: 8,
    gap: 8,
  },
  deviceName: {
    flex: 1,
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  revokeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  revokeBtnText: {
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
  isoCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  isoMicroLabel: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.6,
  },
  isoStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  isoStatusText: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
  },
  isoVpaText: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  isoSectionLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 8,
    marginBottom: 8,
  },
  isoChipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 6,
  },
  isoChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  isoChipText: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
  },
  isoInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    height: 46,
    gap: 8,
  },
  isoInputPrefix: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
    letterSpacing: 2,
  },
  isoInputField: {
    flex: 1,
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
    letterSpacing: 2,
    paddingVertical: 0,
  },
  isoHint: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 6,
    marginBottom: 4,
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
