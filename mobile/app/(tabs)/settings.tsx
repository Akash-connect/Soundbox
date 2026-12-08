import React, { useState } from 'react';
import {
  Alert,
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
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  ThemePalette,
  cardShadowStyle,
} from '@/src/constants/theme';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import {
  QR_PROVIDER_APP_GROUPS,
  WATCHED_UPI_APPS,
  inferQrProviderFromVpa,
} from '@/src/utils/upiParser';
import { getDefaultBackendUrl } from '@/src/services/soundboxApi';
import { ThemePreference, VoiceLanguageCode } from '@/src/types/soundbox';

type ActiveSheet = 'voice' | 'devices' | 'reliability' | 'developer' | null;

export default function SettingsScreen() {
  const {
    isSignedIn,
    theme,
    merchant,
    settings,
    authSession,
    connectedDevices,
    registeredDevices,
    socketState,
    androidListenerStatus,
    isListenerBound,
    smsPermissionGranted,
    recentNotificationsLog,
    ttsLanguageAvailable,
    batteryOptimizedOff,
    mediaVolumePercent,
    pendingSyncCount,
    updateSettings,
    saveMerchantProfile,
    signOut,
    authenticateOwner,
    requestOwnerOtp,
    verifyOwnerOtp,
    pairWithMerchantCode,
    revokeRegisteredDevice,
    refreshFromServer,
    testSampleAnnouncement,
    ingestLocalNotificationTest,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    requestSmsBackupAccess,
    rebindAndroidListener,
    refreshAndroidDiagnostics,
    refreshDiagnosticLog,
    requestBatteryWhitelist,
    openTtsVoiceInstall,
    showToast,
  } = useSoundbox();

  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [showDisclosureModal, setShowDisclosureModal] = useState(false);

  const [backendInput, setBackendInput] = useState(settings.backendUrl);
  const [deviceNameInput, setDeviceNameInput] = useState(settings.deviceName);
  const [pairingInput, setPairingInput] = useState('');
  const [fixedCodeInput, setFixedCodeInput] = useState('');
  const [ownerPinInput, setOwnerPinInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSentInfo, setOtpSentInfo] = useState<string | null>(null);
  const [accountLast4Input, setAccountLast4Input] = useState(
    merchant.linkedAccountLast4 || ''
  );
  const [samplePkg, setSamplePkg] = useState<string>('');
  const [sampleNotification, setSampleNotification] = useState(() => {
    const provider = inferQrProviderFromVpa(merchant.vpa);
    const label = provider.label && provider.label !== 'Not configured' ? provider.label : 'UPI';
    const ref = String(Date.now()).slice(-12);
    return `${label} - Received Rs. 250 from Customer via UPI. UTR ${ref}`;
  });

  const inferredProvider = inferQrProviderFromVpa(merchant.vpa);
  const activeQrProviderLabel =
    (merchant.qrAllowedPackages && merchant.qrAllowedPackages.length > 0
      ? QR_PROVIDER_APP_GROUPS.find(
          (g) => g.packages.join(',') === merchant.qrAllowedPackages?.join(',')
        )?.label || 'Custom App'
      : inferredProvider.label) || 'Added QR';

  const currentLangObj = VOICE_LANGUAGES.find((l) => l.code === settings.language);

  const handleLanguagePick = async (code: VoiceLanguageCode) => {
    await updateSettings({ language: code });
    await saveMerchantProfile({ language: code });
    setTimeout(() => testSampleAnnouncement(), 80);
  };

  const toggleWatchedPackage = async (pkg: string) => {
    const exists = settings.watchedPackages.includes(pkg);
    const next = exists
      ? settings.watchedPackages.filter((p) => p !== pkg)
      : [...settings.watchedPackages, pkg];
    await updateSettings({ watchedPackages: next });
  };

  const isCashier = settings.deviceRole === 'cashier';

  const handlePairShop = async () => {
    const cleanCode = pairingInput.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      showToast('Enter a 6-digit pairing code', 'error');
      return;
    }
    try {
      const paired = await pairWithMerchantCode(cleanCode);
      setPairingInput('');
      showToast(`Connected as Cashier: ${paired.businessName} (${paired.vpa})`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Invalid pairing code', 'error');
    }
  };

  const handleSetFixedPairingCode = async () => {
    const cleanCode = fixedCodeInput.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      showToast('Fixed pairing code must be exactly 6 digits', 'error');
      return;
    }
    try {
      await saveMerchantProfile({ pairingCode: cleanCode });
      setFixedCodeInput('');
      showToast(`Fixed pairing code set to ${cleanCode}`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not update fixed pairing code', 'error');
    }
  };

  const handleOwnerPinAction = async () => {
    const cleanPin = ownerPinInput.trim();
    if (cleanPin.length < 4) {
      showToast('Enter at least a 4-digit PIN', 'error');
      return;
    }
    try {
      if (settings.deviceRole === 'owner') {
        await saveMerchantProfile({ ownerPin: cleanPin });
        setOwnerPinInput('');
        showToast('Owner PIN saved for this QR', 'success');
      } else {
        await authenticateOwner(cleanPin);
        setOwnerPinInput('');
        showToast('Owner session unlocked', 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Invalid PIN', 'error');
    }
  };

  const handleRequestOtp = async () => {
    try {
      const res = await requestOwnerOtp(phoneInput);
      setOtpSentInfo(
        res.devOtpPreview
          ? `OTP sent (Dev preview: ${res.devOtpPreview})`
          : 'OTP sent to your mobile number'
      );
      showToast('OTP sent', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not send OTP', 'error');
    }
  };

  const handleVerifyOtp = async () => {
    try {
      await verifyOwnerOtp(
        phoneInput,
        otpInput,
        ownerPinInput.trim().length >= 4 ? ownerPinInput.trim() : undefined
      );
      setOtpInput('');
      setOtpSentInfo(null);
      showToast('Owner mobile verified', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Incorrect OTP', 'error');
    }
  };

  const handleTestParser = () => {
    const fallbackPkg =
      samplePkg ||
      merchant.qrAllowedPackages?.[0] ||
      inferredProvider.packages?.[0] ||
      WATCHED_UPI_APPS[0].packageName;
    const result = ingestLocalNotificationTest({
      packageName: fallbackPkg,
      title: 'Payment Received',
      body: sampleNotification,
    });
    if (!result.accepted) {
      showToast(result.reason || 'Ignored by filter', 'error');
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
    >
      {/* Merchant Profile Header Card */}
      <View
        style={[
          styles.profileCard,
          cardShadowStyle,
          { backgroundColor: theme.surface },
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
              ? `${merchant.vpa} • ${settings.deviceRole.toUpperCase()}`
              : 'Tap Sign In to add your UPI QR'}
          </Text>
        </View>
        {isSignedIn ? (
          <Pressable
            onPress={() => {
              if (Platform.OS === 'web') {
                void signOut().then(() => showToast('Signed out', 'info'));
                return;
              }
              Alert.alert(
                'Sign Out',
                `Sign out of ${merchant.businessName || merchant.vpa}? Live payment voice alerts will pause until you sign in again.`,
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
            style={[styles.signOutPill, { backgroundColor: theme.dangerLight }]}
          >
            <MaterialCommunityIcons name="logout" size={14} color={theme.danger} />
            <Text style={[styles.signOutPillText, { color: theme.danger }]}>Sign Out</Text>
          </Pressable>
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
          { backgroundColor: theme.surface },
        ]}
      >
        <Text style={[styles.themeTitle, { color: theme.text }]}>
          Counter Theme
        </Text>
        <View style={styles.themePills}>
          {(['light', 'dark', 'system'] as ThemePreference[]).map((mode) => {
            const active = settings.themePreference === mode;
            return (
              <Pressable
                key={mode}
                onPress={() => void updateSettings({ themePreference: mode })}
                style={[
                  styles.themePill,
                  { backgroundColor: theme.background },
                  active && { backgroundColor: theme.primary },
                ]}
              >
                <Text
                  style={[
                    styles.themePillText,
                    { color: theme.textSecondary },
                    active && { color: '#FFFFFF' },
                  ]}
                >
                  {mode[0].toUpperCase() + mode.slice(1)}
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
          { backgroundColor: theme.surface },
        ]}
      >
        <MenuRow
          theme={theme}
          icon="translate"
          title="Voice & Language"
          subtitle={`${currentLangObj?.nativeLabel || settings.language} • ${
            settings.playChime ? 'Chime + Voice' : 'Voice Only'
          }`}
          onPress={() => setActiveSheet('voice')}
          showDivider
        />
        <MenuRow
          theme={theme}
          icon="cellphone-link"
          title={isCashier ? 'Connected Shop (Cashier)' : 'Shop & Cashier Devices'}
          subtitle={
            isCashier
              ? `${merchant.businessName || merchant.vpa || 'Synced'} • ${socketState === 'connected' ? 'Live' : socketState}`
              : `${Math.max(1, connectedDevices.length)} live • Code ${merchant.pairingCode}`
          }
          onPress={() => setActiveSheet('devices')}
          showDivider
        />
        {!isCashier ? (
          <MenuRow
            theme={theme}
            icon="shield-check-outline"
            title="Background & Added QR Filter"
            subtitle={
              (settings.onlyAddedQrAlerts
                ? `Only Added QR (${activeQrProviderLabel})`
                : settings.universalListenAllApps
                  ? 'All UPI Apps'
                  : 'Selected Apps') +
              ' • ' +
              (reliabilityHealthy ? 'Healthy' : 'Check Needed')
            }
            badge={!reliabilityHealthy ? 'Action' : undefined}
            onPress={() => {
              setAccountLast4Input(merchant.linkedAccountLast4 || '');
              setActiveSheet('reliability');
            }}
            showDivider
          />
        ) : null}
        <MenuRow
          theme={theme}
          icon="code-tags"
          title="Developer & Server Tools"
          subtitle={
            isCashier
              ? `${socketState.toUpperCase()} • Cloud Connection`
              : `${socketState.toUpperCase()} • Parser Tester`
          }
          onPress={() => setActiveSheet('developer')}
        />
      </View>

      {isSignedIn ? (
        <View style={styles.authFooterRow}>
          {!isCashier ? (
            <Pressable
              onPress={() => void updateSettings({ hasCompletedOnboarding: false })}
              style={styles.wizardLink}
            >
              <Text style={[styles.wizardLinkText, { color: theme.primaryAccent }]}>
                Switch QR / Voice & Permissions Setup
              </Text>
            </Pressable>
          ) : null}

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
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
            <SheetHeader
              theme={theme}
              title="Voice & Language"
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.langGrid}>
                {VOICE_LANGUAGES.map((lang) => {
                  const active = settings.language === lang.code;
                  return (
                    <Pressable
                      key={lang.code}
                      onPress={() => void handleLanguagePick(lang.code)}
                      style={[
                        styles.langChip,
                        { backgroundColor: theme.background },
                        active && { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.langNative,
                          { color: active ? '#FFFFFF' : theme.text },
                        ]}
                      >
                        {lang.nativeLabel}
                      </Text>
                      <Text
                        style={[
                          styles.langSub,
                          {
                            color: active
                              ? 'rgba(255,255,255,0.85)'
                              : theme.textSecondary,
                          },
                        ]}
                      >
                        {lang.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <ToggleRow
                theme={theme}
                label="Boost Soundbox Pay App Volume"
                sub="Amplifies only Soundbox Pay (+18 dB) and uses alert audio if media is muted (0%), without changing system sliders"
                value={settings.autoMaxVolume}
                onValueChange={(v) => updateSettings({ autoMaxVolume: v })}
              />
              <ToggleRow
                theme={theme}
                label="Play Chime Before Voice"
                sub="Crisp payment chime before reading amount"
                value={settings.playChime}
                onValueChange={(v) => updateSettings({ playChime: v })}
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
                sub="Reads customer name when provided"
                value={settings.announcePayerName}
                onValueChange={(v) => updateSettings({ announcePayerName: v })}
              />

              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                Speech Speed
              </Text>
              <View style={styles.speedRow}>
                {[
                  { label: 'Slow', rate: 0.8 },
                  { label: 'Normal', rate: 0.95 },
                  { label: 'Fast', rate: 1.15 },
                ].map((opt) => {
                  const active = Math.abs(settings.speechRate - opt.rate) < 0.05;
                  return (
                    <Pressable
                      key={opt.label}
                      onPress={() => updateSettings({ speechRate: opt.rate })}
                      style={[
                        styles.speedBtn,
                        { backgroundColor: theme.background },
                        active && { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.speedText,
                          { color: active ? '#FFFFFF' : theme.text },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 2. Shop & Cashier Devices Sheet */}
      <Modal
        visible={activeSheet === 'devices'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
            <SheetHeader
              theme={theme}
              title={isCashier ? 'Connected Shop (Cashier)' : 'Shop & Cashier Devices'}
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView showsVerticalScrollIndicator={false}>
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
                        UPI: {merchant.vpa || 'Synced'} • {socketState === 'connected' ? `${Math.max(1, connectedDevices.length)} live` : socketState}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.qrLimitNote, { color: theme.textMuted }]}>
                    You are signed in as a Cashier. Payment alerts and history sync live from the shop admin phone. Only the shop admin can change QR, pairing code, or permissions.
                  </Text>

                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    Connect to a Different Shop Code
                  </Text>
                  <View style={styles.inlineRow}>
                    <TextInput
                      value={pairingInput}
                      onChangeText={(t) =>
                        setPairingInput(t.replace(/\D/g, '').slice(0, 6))
                      }
                      keyboardType="number-pad"
                      maxLength={6}
                      placeholder="6-digit cashier pairing code"
                      placeholderTextColor={theme.textMuted}
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.background,
                          color: theme.text,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handlePairShop}
                      style={[
                        styles.smallPrimaryBtn,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Pair</Text>
                    </Pressable>
                  </View>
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
                        FIXED PAIRING CODE (SAME QR • NO EXPIRY)
                      </Text>
                      <Text
                        style={[styles.pairingCode, { color: theme.primaryAccent }]}
                      >
                        {merchant.pairingCode || '------'}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Pressable
                        onPress={async () => {
                          if (!merchant.pairingCode) return;
                          await Clipboard.setStringAsync(merchant.pairingCode);
                          showToast('Fixed pairing code copied', 'success');
                        }}
                        style={[styles.copyChip, { backgroundColor: theme.surface }]}
                      >
                        <MaterialCommunityIcons
                          name="content-copy"
                          size={15}
                          color={theme.primaryAccent}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          void saveMerchantProfile({ regeneratePairingCode: true }).catch((err: any) =>
                            showToast(err?.message || 'Could not rotate pairing code', 'error')
                          )
                        }
                        style={[styles.copyChip, { backgroundColor: theme.surface }]}
                      >
                        <MaterialCommunityIcons
                          name="refresh"
                          size={15}
                          color={theme.primaryAccent}
                        />
                      </Pressable>
                    </View>
                  </View>

                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    Set Custom Fixed Pairing Code (Optional)
                  </Text>
                  <View style={styles.inlineRow}>
                    <TextInput
                      value={fixedCodeInput}
                      onChangeText={(t) =>
                        setFixedCodeInput(t.replace(/\D/g, '').slice(0, 6))
                      }
                      keyboardType="number-pad"
                      maxLength={6}
                      placeholder="Set 6-digit fixed code"
                      placeholderTextColor={theme.textMuted}
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.background,
                          color: theme.text,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={() => void handleSetFixedPairingCode()}
                      style={[
                        styles.smallPrimaryBtn,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Set Code</Text>
                    </Pressable>
                  </View>

                  {registeredDevices
                    .filter((d) => !d.revoked && d.deviceId !== authSession.deviceId)
                    .map((d) => (
                      <View key={d.deviceId} style={styles.deviceRow}>
                        <MaterialCommunityIcons
                          name="cellphone-key"
                          size={18}
                          color={theme.primaryAccent}
                        />
                        <Text style={[styles.deviceName, { color: theme.text }]}>
                          {d.deviceName} ({d.role})
                        </Text>
                        <Pressable
                          onPress={() => void revokeRegisteredDevice(d.deviceId)}
                          style={[
                            styles.revokeBtn,
                            { backgroundColor: theme.dangerLight },
                          ]}
                        >
                          <Text
                            style={[styles.revokeBtnText, { color: theme.danger }]}
                          >
                            Revoke
                          </Text>
                        </Pressable>
                      </View>
                    ))}

                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    Switch to Another Shop via Cashier Pairing Code
                  </Text>
                  <View style={styles.inlineRow}>
                    <TextInput
                      value={pairingInput}
                      onChangeText={(t) =>
                        setPairingInput(t.replace(/\D/g, '').slice(0, 6))
                      }
                      keyboardType="number-pad"
                      maxLength={6}
                      placeholder="6-digit fixed pairing code"
                      placeholderTextColor={theme.textMuted}
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.background,
                          color: theme.text,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handlePairShop}
                      style={[
                        styles.smallPrimaryBtn,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Pair</Text>
                    </Pressable>
                  </View>

                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    Phone OTP Verification
                  </Text>
                  <View style={styles.inlineRow}>
                    <TextInput
                      value={phoneInput}
                      onChangeText={setPhoneInput}
                      keyboardType="phone-pad"
                      placeholder="10-digit mobile"
                      placeholderTextColor={theme.textMuted}
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.background,
                          color: theme.text,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handleRequestOtp}
                      style={[
                        styles.smallPrimaryBtn,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Send OTP</Text>
                    </Pressable>
                  </View>
                  {otpSentInfo ? (
                    <Text style={[styles.otpHint, { color: theme.success }]}>
                      {otpSentInfo}
                    </Text>
                  ) : null}
                  <View style={[styles.inlineRow, { marginTop: 8 }]}>
                    <TextInput
                      value={otpInput}
                      onChangeText={setOtpInput}
                      keyboardType="number-pad"
                      placeholder="6-digit OTP"
                      placeholderTextColor={theme.textMuted}
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.background,
                          color: theme.text,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handleVerifyOtp}
                      style={[
                        styles.smallPrimaryBtn,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Verify</Text>
                    </Pressable>
                  </View>

                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    Owner PIN
                  </Text>
                  <View style={styles.inlineRow}>
                    <TextInput
                      value={ownerPinInput}
                      onChangeText={setOwnerPinInput}
                      keyboardType="number-pad"
                      secureTextEntry
                      placeholder="4-6 digit owner PIN"
                      placeholderTextColor={theme.textMuted}
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.background,
                          color: theme.text,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handleOwnerPinAction}
                      style={[
                        styles.smallPrimaryBtn,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Save PIN</Text>
                    </Pressable>
                  </View>
                  <Text style={[styles.qrLimitNote, { color: theme.textMuted }]}>
                    Same QR Auto-Sync: Another Admin phone scanning {merchant.vpa} joins this cloud channel
                    {merchant.hasOwnerPin
                      ? ' after entering your Owner PIN.'
                      : ' (set an Owner PIN above if you want to lock admin QR setup). Cashier phones use the 6-digit pairing code above.'}
                  </Text>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 3. Background & Universal UPI Reliability Sheet */}
      <Modal
        visible={activeSheet === 'reliability'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
            <SheetHeader
              theme={theme}
              title="Added QR & Background UPI"
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView showsVerticalScrollIndicator={false}>
              <View
                style={[styles.healthCard, { backgroundColor: theme.background }]}
              >
                <Text style={[styles.healthText, { color: theme.text }]}>
                  Access: {androidListenerStatus === 'authorized' ? 'Granted' : 'Denied'} • Bound: {isListenerBound ? 'Yes' : 'No'} • SMS: {smsPermissionGranted ? 'Active' : 'Off'} • Vol: {mediaVolumePercent}% • Battery: {batteryOptimizedOff ? 'OK' : 'Restricted'} • Pending: {pendingSyncCount}
                </Text>
                <Pressable onPress={() => void refreshAndroidDiagnostics()}>
                  <MaterialCommunityIcons
                    name="refresh"
                    size={18}
                    color={theme.primaryAccent}
                  />
                </Pressable>
              </View>

              <ToggleRow
                theme={theme}
                label="Only Added QR Alerts (Ignore Other QRs)"
                sub={`Only rings for ${merchant.vpa}'s app (${activeQrProviderLabel})${
                  merchant.linkedAccountLast4
                    ? ` & Bank A/c **${merchant.linkedAccountLast4}`
                    : ''
                }. Payments on other QR apps stay silent.`}
                value={settings.onlyAddedQrAlerts}
                onValueChange={(v) =>
                  updateSettings({ onlyAddedQrAlerts: v })
                }
              />

              {settings.onlyAddedQrAlerts ? (
                <View
                  style={[
                    styles.qrFilterCard,
                    { backgroundColor: theme.background },
                  ]}
                >
                  <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 0 }]}>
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
                            merchant.qrAllowedPackages.join(',') ===
                              grp.packages.join(',')) ||
                          ((!merchant.qrAllowedPackages ||
                            merchant.qrAllowedPackages.length === 0) &&
                            inferredProvider.packages.join(',') ===
                              grp.packages.join(','));
                        return (
                          <Pressable
                            key={grp.id}
                            onPress={() => {
                              void saveMerchantProfile({
                                qrAllowedPackages: grp.packages,
                              });
                              showToast(`Receiving app set to ${grp.label}`, 'success');
                            }}
                            style={[
                              styles.providerChip,
                              {
                                backgroundColor: active
                                  ? theme.primary
                                  : theme.surface,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.providerChipText,
                                {
                                  color: active ? '#FFFFFF' : theme.textSecondary,
                                },
                              ]}
                            >
                              {grp.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </ScrollView>

                  <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 2 }]}>
                    Linked Bank A/c Last 4 Digits (Bank SMS Filter)
                  </Text>
                  <View style={styles.inlineRow}>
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
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.surface,
                          color: theme.text,
                        },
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
                      style={[
                        styles.smallPrimaryBtn,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Save</Text>
                    </Pressable>
                  </View>

                  <Text style={[styles.qrLimitNote, { color: theme.textMuted }]}>
                    UPI push alerts do not contain your QR ID. Filtering isolates payments by the Added QR&apos;s UPI app and Linked Bank A/c last 4 digits (for SMS). Two different QRs on the exact same app and same bank account cannot be distinguished from OS notifications alone.
                  </Text>
                </View>
              ) : null}

              <ToggleRow
                theme={theme}
                label="Universal Mode (All UPI Apps)"
                sub="Captures all installed payment & SMS notifications before applying the Added-QR filter"
                value={settings.universalListenAllApps}
                onValueChange={(v) =>
                  updateSettings({ universalListenAllApps: v })
                }
              />
              <ToggleRow
                theme={theme}
                label="Background Foreground Service"
                sub="Auto-restarts on reboot & keeps listener alive"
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
                      2. Grant Android Notification Access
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
                    Enable Direct Bank SMS Backup (Android 15 Fix)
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

              {!settings.universalListenAllApps ? (
                <>
                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    Selected UPI Apps
                  </Text>
                  {WATCHED_UPI_APPS.map((app) => {
                    const enabled = settings.watchedPackages.includes(
                      app.packageName
                    );
                    return (
                      <ToggleRow
                        theme={theme}
                        key={app.packageName}
                        label={app.label}
                        sub={app.packageName}
                        value={enabled}
                        onValueChange={() =>
                          void toggleWatchedPackage(app.packageName)
                        }
                      />
                    );
                  })}
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 4. Developer & Server Tools Sheet */}
      <Modal
        visible={activeSheet === 'developer'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
            <SheetHeader
              theme={theme}
              title="Developer & Server Tools"
              onClose={() => setActiveSheet(null)}
            />
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                Backend URL ({socketState.toUpperCase()})
              </Text>
              <TextInput
                value={backendInput}
                onChangeText={setBackendInput}
                autoCapitalize="none"
                autoCorrect={false}
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  { backgroundColor: theme.background, color: theme.text },
                ]}
              />

              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                Device Name
              </Text>
              <TextInput
                value={deviceNameInput}
                onChangeText={setDeviceNameInput}
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  { backgroundColor: theme.background, color: theme.text },
                ]}
              />

              <View style={[styles.inlineRow, { marginTop: 12 }]}>
                <Pressable
                  onPress={async () => {
                    await updateSettings({
                      backendUrl: backendInput,
                      deviceName: deviceNameInput.trim() || settings.deviceName,
                    });
                    showToast('Reconnecting to server...', 'info');
                    setTimeout(() => void refreshFromServer(), 150);
                  }}
                  style={[
                    styles.smallPrimaryBtn,
                    { flex: 1, alignItems: 'center', backgroundColor: theme.primary },
                  ]}
                >
                  <Text style={styles.smallPrimaryBtnText}>Save & Reconnect</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    const defaultUrl = getDefaultBackendUrl();
                    setBackendInput(defaultUrl);
                    await updateSettings({ backendUrl: defaultUrl });
                    showToast('Reset to default cloud URL', 'info');
                    setTimeout(() => void refreshFromServer(), 150);
                  }}
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: theme.primaryLight },
                  ]}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.primaryAccent }]}>
                    Default URL
                  </Text>
                </Pressable>
              </View>

              {!isCashier ? (
                <>
                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    Universal Notification Parser Tester
                  </Text>
                  <TextInput
                    value={sampleNotification}
                    onChangeText={(t) => {
                      setSamplePkg('');
                      setSampleNotification(t);
                    }}
                    multiline
                    placeholderTextColor={theme.textMuted}
                    style={[
                      styles.input,
                      {
                        minHeight: 68,
                        textAlignVertical: 'top',
                        backgroundColor: theme.background,
                        color: theme.text,
                      },
                    ]}
                  />
                  <View style={[styles.inlineRow, { marginTop: 10 }]}>
                    <Pressable
                      onPress={() => {
                        const digits = merchant.linkedAccountLast4 || '1234';
                        const ref = String(Date.now()).slice(-12);
                        setSamplePkg('sms.bank');
                        setSampleNotification(
                          `Bank Alert - Your A/c XX${digits} is credited with INR 500.00 via UPI/CR/${ref}`
                        );
                      }}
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
                        Bank SMS
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={handleTestParser}
                      style={[
                        styles.smallPrimaryBtn,
                        {
                          flex: 1,
                          alignItems: 'center',
                          backgroundColor: theme.primary,
                        },
                      ]}
                    >
                      <Text style={styles.smallPrimaryBtnText}>Parse & Speak</Text>
                    </Pressable>
                  </View>

                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginTop: 16,
                      marginBottom: 6,
                    }}
                  >
                    <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 0, marginBottom: 0 }]}>
                      Captured Android Notifications ({recentNotificationsLog.length})
                    </Text>
                    <Pressable onPress={() => void refreshDiagnosticLog()}>
                      <MaterialCommunityIcons
                        name="refresh"
                        size={16}
                        color={theme.primaryAccent}
                      />
                    </Pressable>
                  </View>
                  {recentNotificationsLog.length === 0 ? (
                    <Text style={[styles.toggleSub, { color: theme.textMuted }]}>
                      No notifications captured yet. Ensure Notification Access is enabled above and receive a payment or test alert.
                    </Text>
                  ) : (
                    recentNotificationsLog.map((item, idx) => (
                      <View
                        key={`${item.ts}_${idx}`}
                        style={[
                          styles.healthCard,
                          {
                            backgroundColor: theme.background,
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            marginBottom: 6,
                          },
                        ]}
                      >
                        <Text style={[styles.toggleSub, { color: theme.primaryAccent, fontFamily: FontFamily.bold }]}>
                          {item.pkg} • {item.outcome}
                        </Text>
                        <Text style={[styles.toggleSub, { color: theme.textSecondary }]} numberOfLines={2}>
                          {item.preview}
                        </Text>
                      </View>
                    ))
                  )}
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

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
              Soundbox Pay uses Android Notification Access solely to detect incoming UPI credit alerts from your payment apps and bank SMS so it can announce received amounts out loud—even when the screen is off.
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
  themeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 12,
  },
  themeTitle: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  themePills: {
    flexDirection: 'row',
    gap: 6,
  },
  themePill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  themePillText: {
    fontSize: 12,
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
});
