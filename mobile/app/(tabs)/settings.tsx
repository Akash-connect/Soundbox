import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { FontFamily, cardShadowStyle } from '@/src/constants/theme';
import { evaluatePermissionDashboard } from '@/src/utils/permissionDashboard';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import {
  QR_PROVIDER_APP_GROUPS,
  WATCHED_UPI_APPS,
  inferQrProviderFromVpa,
} from '@/src/utils/upiParser';
import { SettingsMenuRow } from '@/src/components/settings/SettingsShared';
import {
  SpeakerLanguageSheet,
  TestSoundboxSheet,
  ThemePickerSheet,
} from '@/src/components/settings/SettingsAudioSheets';
import { ShopAndCashierDevicesSheet } from '@/src/components/settings/SettingsShopAndDevicesSheets';
import {
  ManagePaymentAppsSheet,
  PermissionsSheet,
  SupportInfoModal,
} from '@/src/components/settings/SettingsPermissionsAndAppsSheets';

type ActiveSheet =
  | 'theme'
  | 'language'
  | 'test'
  | 'devices'
  | 'permissions'
  | 'apps'
  | null;

export default function SettingsScreen() {
  const {
    isSignedIn,
    theme,
    merchant,
    settings,
    connectedDevices,
    socketState,
    androidListenerStatus,
    isListenerBound,
    smsPermissionGranted,
    sensitiveRedactedSeen,
    ttsLanguageAvailable,
    batteryOptimizedOff,
    permissionChecking,
    appNotificationsGranted,
    overlayPermissionGranted,
    foregroundServiceRunning,
    deviceManufacturer,
    androidSdkInt,
    signOut,
    updateSettings,
    refreshAndroidDiagnostics,
    openTtsVoiceInstall,
    showToast,
  } = useSoundbox();

  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [supportTopic, setSupportTopic] = useState<'privacy' | 'terms' | 'help' | null>(
    null
  );

  useEffect(() => {
    void refreshAndroidDiagnostics();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshAndroidDiagnostics();
      }
    });
    return () => sub.remove();
  }, [refreshAndroidDiagnostics]);

  const isCashier = settings.deviceRole === 'cashier';
  const currentLangObj = VOICE_LANGUAGES.find((l) => l.code === settings.language);

  const themeLabel =
    settings.themePreference === 'light'
      ? 'Light'
      : settings.themePreference === 'dark'
        ? 'Dark'
        : 'System';

  const inferredProvider = inferQrProviderFromVpa(merchant.vpa);
  const activeQrProviderLabel =
    (merchant.qrAllowedPackages && merchant.qrAllowedPackages.length > 0
      ? QR_PROVIDER_APP_GROUPS.find(
          (g) => g.packages.join(',') === merchant.qrAllowedPackages?.join(',')
        )?.label || 'Custom App'
      : inferredProvider.label) || 'Added QR';

  const customAppsCount = useMemo(() => {
    const builtIn = new Set(WATCHED_UPI_APPS.map((a) => a.packageName));
    return settings.watchedPackages.filter((p) => !builtIn.has(p)).length;
  }, [settings.watchedPackages]);

  const paymentAppsSubtitle = useMemo(() => {
    const customSuffix =
      customAppsCount > 0 ? ` • ${customAppsCount} custom` : '';
    if (settings.onlyAddedQrAlerts && merchant.vpa) {
      return `${activeQrProviderLabel}${customSuffix}`;
    }
    if (settings.universalListenAllApps) {
      return `All supported UPI apps${customSuffix}`;
    }
    return `${settings.watchedPackages.length} apps enabled${customSuffix}`;
  }, [
    settings.onlyAddedQrAlerts,
    settings.universalListenAllApps,
    settings.watchedPackages.length,
    merchant.vpa,
    activeQrProviderLabel,
    customAppsCount,
  ]);

  const permissionDashboard = useMemo(
    () =>
      evaluatePermissionDashboard({
        platform: Platform.OS,
        checking: permissionChecking,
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

  const handlePermissionsPress = () => {
    void refreshAndroidDiagnostics();
    setActiveSheet('permissions');
  };

  const appVersion = Constants.expoConfig?.version || '1.0.0';

  const handleConfirmLogout = () => {
    if (Platform.OS === 'web') {
      void signOut().then(() => showToast('Signed out', 'info'));
      return;
    }
    Alert.alert(
      'Logout',
      `Sign out of ${merchant.businessName || 'this account'}? Voice alerts will pause until you sign in again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: () => {
            void signOut().then(() => showToast('Signed out', 'info'));
          },
        },
      ]
    );
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Minimal Merchant Profile Card (No UPI ID / No Static Clutter) */}
      <View
        style={[
          styles.profileCard,
          cardShadowStyle,
          {
            backgroundColor: theme.surface,
            borderColor: theme.hairline,
          },
        ]}
      >
        <View
          style={[styles.profileAvatar, { backgroundColor: theme.primaryLight }]}
        >
          <Text style={[styles.profileAvatarText, { color: theme.primaryAccent }]}>
            {(merchant.businessName || 'SB').slice(0, 2).toUpperCase()}
          </Text>
        </View>

        <View style={{ flex: 1 }}>
          <Text style={[styles.profileName, { color: theme.text }]} numberOfLines={1}>
            {merchant.businessName || 'Not Signed In'}
          </Text>
          <Text style={[styles.profilePhone, { color: theme.textMuted }]} numberOfLines={1}>
            {merchant.ownerPhone
              ? merchant.ownerPhone
              : isSignedIn
                ? merchant.businessCategory || 'Active Soundbox Shop'
                : 'Sign in to connect your soundbox'}
          </Text>
        </View>

        {isSignedIn ? (
          <View style={[styles.roleBadge, { backgroundColor: theme.primaryLight }]}>
            <Text style={[styles.roleBadgeText, { color: theme.primaryAccent }]}>
              {isCashier ? 'Cashier' : 'Owner'}
            </Text>
          </View>
        ) : (
          <Pressable
            onPress={() => void updateSettings({ hasCompletedOnboarding: false })}
            style={[styles.roleBadge, { backgroundColor: theme.primary }]}
          >
            <Text style={[styles.roleBadgeText, { color: '#FFFFFF' }]}>Sign In</Text>
          </Pressable>
        )}
      </View>

      {/* Missing Voice Pack Alert */}
      {!ttsLanguageAvailable ? (
        <Pressable
          onPress={() => void openTtsVoiceInstall()}
          style={[
            styles.warnBanner,
            {
              backgroundColor: theme.warningLight,
              borderColor: theme.hairline,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="download-circle-outline"
            size={18}
            color={theme.warning}
          />
          <Text style={[styles.warnText, { color: theme.warning }]}>
            {currentLangObj?.label || settings.language} voice pack missing in System TTS. Tap to manage.
          </Text>
        </Pressable>
      ) : null}

      {/* Main Settings Group */}
      <View
        style={[
          styles.menuCard,
          cardShadowStyle,
          { backgroundColor: theme.surface, borderColor: theme.hairline, marginTop: 10 },
        ]}
      >
        <SettingsMenuRow
          theme={theme}
          icon="palette-outline"
          title="Theme"
          subtitle={themeLabel}
          onPress={() => setActiveSheet('theme')}
          showDivider
        />
        <SettingsMenuRow
          theme={theme}
          icon="translate"
          title="Speaker Language"
          subtitle={currentLangObj?.nativeLabel || settings.language}
          onPress={() => setActiveSheet('language')}
          showDivider
        />
        <SettingsMenuRow
          theme={theme}
          icon="volume-high"
          title="Test Soundbox"
          subtitle="Verify speaker output and readiness"
          onPress={() => setActiveSheet('test')}
          showDivider
        />
        <SettingsMenuRow
          theme={theme}
          icon="cellphone-link"
          title={isCashier ? 'Connected Shop (Cashier)' : 'Shop & Cashier Devices'}
          subtitle={
            isCashier
              ? `${merchant.businessName || 'Connected Shop'} • ${
                  socketState === 'connected' ? 'Live' : socketState
                }`
              : `${Math.max(1, connectedDevices.length)} live${
                  merchant.pairingCode ? ` • Code ${merchant.pairingCode}` : ''
                }`
          }
          onPress={() => setActiveSheet('devices')}
          showDivider
        />
        <SettingsMenuRow
          theme={theme}
          icon="shield-check-outline"
          title="Permissions & Access"
          subtitle={permissionDashboard.summarySubtitle}
          badge={
            permissionDashboard.actionNeededCount > 0
              ? `${permissionDashboard.actionNeededCount} Needed`
              : undefined
          }
          onPress={handlePermissionsPress}
          showDivider={!isCashier}
        />
        {!isCashier ? (
          <SettingsMenuRow
            theme={theme}
            icon="apps"
            title="Manage Payment Apps"
            subtitle={paymentAppsSubtitle}
            onPress={() => setActiveSheet('apps')}
          />
        ) : null}
      </View>

      {/* Support & Legal */}
      <View
        style={[
          styles.menuCard,
          cardShadowStyle,
          { backgroundColor: theme.surface, borderColor: theme.hairline, marginTop: 14 },
        ]}
      >
        <SettingsMenuRow
          theme={theme}
          icon="lock-outline"
          title="Privacy Policy"
          onPress={() => setSupportTopic('privacy')}
          showDivider
        />
        <SettingsMenuRow
          theme={theme}
          icon="file-document-outline"
          title="Terms & Conditions"
          onPress={() => setSupportTopic('terms')}
          showDivider
        />
        <SettingsMenuRow
          theme={theme}
          icon="help-circle-outline"
          title="Help & Support"
          onPress={() => setSupportTopic('help')}
        />
      </View>

      {/* Account Action Card */}
      <View
        style={[
          styles.menuCard,
          cardShadowStyle,
          {
            backgroundColor: theme.surface,
            borderColor: theme.hairline,
            marginTop: 18,
          },
        ]}
      >
        {isSignedIn ? (
          <Pressable
            onPress={handleConfirmLogout}
            accessibilityRole="button"
            accessibilityLabel="Logout"
            style={({ pressed }) => [
              styles.logoutRow,
              pressed && { backgroundColor: theme.surfaceAlt },
            ]}
          >
            <View
              style={[styles.logoutIconWrap, { backgroundColor: theme.dangerLight }]}
            >
              <MaterialCommunityIcons
                name="logout"
                size={20}
                color={theme.danger}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.logoutTitle, { color: theme.danger }]}>Logout</Text>
              <Text style={[styles.logoutSub, { color: theme.textMuted }]}>
                Sign out of your account
              </Text>
            </View>
            <MaterialCommunityIcons
              name="chevron-right"
              size={20}
              color={theme.textMuted}
            />
          </Pressable>
        ) : (
          <SettingsMenuRow
            theme={theme}
            icon="login"
            title="Sign In / Set Up Soundbox"
            subtitle="Connect your shop account or cashier code"
            onPress={() => void updateSettings({ hasCompletedOnboarding: false })}
          />
        )}
      </View>

      <Text style={[styles.versionFooter, { color: theme.textMuted }]}>
        Soundbox Pay • v{appVersion}
      </Text>

      {/* Modals & Sheets */}
      <ThemePickerSheet
        visible={activeSheet === 'theme'}
        onClose={() => setActiveSheet(null)}
      />
      <SpeakerLanguageSheet
        visible={activeSheet === 'language'}
        onClose={() => setActiveSheet(null)}
      />
      <TestSoundboxSheet
        visible={activeSheet === 'test'}
        onClose={() => setActiveSheet(null)}
      />
      <ShopAndCashierDevicesSheet
        visible={activeSheet === 'devices'}
        onClose={() => setActiveSheet(null)}
      />
      <PermissionsSheet
        visible={activeSheet === 'permissions'}
        onClose={() => setActiveSheet(null)}
      />
      <ManagePaymentAppsSheet
        visible={activeSheet === 'apps'}
        onClose={() => setActiveSheet(null)}
      />
      <SupportInfoModal
        topic={supportTopic}
        onClose={() => setSupportTopic(null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 38,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 15,
    marginBottom: 8,
  },
  profileAvatar: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  profileAvatarText: {
    fontSize: 16,
    fontFamily: FontFamily.extraBold,
  },
  profileName: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
  },
  profilePhone: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  roleBadge: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    marginLeft: 8,
  },
  roleBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    marginTop: 10,
    gap: 8,
  },
  warnText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  sectionTitle: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.7,
    marginTop: 18,
    marginBottom: 8,
    marginLeft: 4,
  },
  menuCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  logoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 15,
  },
  logoutIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  logoutTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  logoutSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 22,
  },
});
