import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  cardShadowStyle,
  formatINR,
  getAppBrand,
  tabularNumsStyle,
} from '@/src/constants/theme';
import { TransactionRow } from '@/src/components/TransactionRow';
import { ReceiptModal } from '@/src/components/ReceiptModal';
import { SkeletonList } from '@/src/components/SkeletonList';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import {
  QR_PROVIDER_APP_GROUPS,
  WATCHED_UPI_APPS,
  inferQrProviderFromVpa,
} from '@/src/utils/upiParser';
import { PaymentTransaction } from '@/src/types/soundbox';

const SIM_APPS = Array.from(
  new Set(WATCHED_UPI_APPS.slice(0, 8).map((a) => a.label.replace(' Business', '')))
).slice(0, 6);

export default function SoundboxHomeScreen() {
  const router = useRouter();
  const {
    isSignedIn,
    theme,
    isSyncingInitial,
    merchant,
    settings,
    transactions,
    summary,
    connectedDevices,
    socketState,
    androidListenerStatus,
    isListenerBound,
    smsPermissionGranted,
    sensitiveRedactedSeen,
    recentNotificationsLog,
    ttsLanguageAvailable,
    mediaVolumePercent,
    volumeDndBlocked,
    isSpeaking,
    speakingQueueCount,
    lastSpokenText,
    syncError,
    updateSettings,
    refreshFromServer,
    simulatePayment,
    replayTransactionVoice,
    stopVoiceAlerts,
    playChimeTest,
    testSampleAnnouncement,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    requestSmsBackupAccess,
    rebindAndroidListener,
    maximizeVolumeNow,
    openDndPolicyAccess,
    openTtsVoiceInstall,
  } = useSoundbox();

  const [refreshing, setRefreshing] = useState(false);
  const [selectedTx, setSelectedTx] = useState<PaymentTransaction | null>(null);
  const [showSimModal, setShowSimModal] = useState(false);
  const [simAmount, setSimAmount] = useState('100');
  const [simPayerName, setSimPayerName] = useState('');
  const [simApp, setSimApp] = useState(
    () => inferQrProviderFromVpa(merchant.vpa).label || SIM_APPS[0] || 'UPI'
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshFromServer();
    setRefreshing(false);
  };

  const isCashier = settings.deviceRole === 'cashier';

  const currentLang =
    VOICE_LANGUAGES.find((l) => l.code === settings.language)?.nativeLabel ||
    settings.language;

  const needsAndroidPermission =
    !isCashier && Platform.OS === 'android' && androidListenerStatus === 'denied';
  const needsListenerRebind =
    !isCashier &&
    Platform.OS === 'android' &&
    androidListenerStatus === 'authorized' &&
    !isListenerBound;

  const isListening =
    settings.isSoundboxActive &&
    (isCashier
      ? socketState === 'connected' || isSignedIn
      : (!needsAndroidPermission || smsPermissionGranted) &&
        (androidListenerStatus === 'authorized' ||
          smsPermissionGranted ||
          socketState === 'connected'));

  const latestDiag = recentNotificationsLog[0] || null;

  const appBreakdownEntries = useMemo(() => {
    const entries = Object.entries(summary.byApp).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, [, val]) => sum + val, 0) || 1;
    return entries.map(([app, amt]) => ({
      app,
      amt,
      pct: Math.max(6, Math.round((amt / total) * 100)),
      color: getAppBrand(app).color,
    }));
  }, [summary.byApp]);

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.primary }]}
      edges={['top']}
    >
      <ScrollView
        style={[styles.container, { backgroundColor: theme.background }]}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.primaryAccent}
          />
        }
      >
        {/* Deep Teal Header */}
        <View style={[styles.header, { backgroundColor: theme.primary }]}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.shopName} numberOfLines={1}>
                {merchant.businessName || (merchant.vpa ? merchant.vpa.split('@')[0] : 'Soundbox Pay')}
              </Text>
              <View style={styles.statusLine}>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor: !isSignedIn
                        ? '#9CA3AF'
                        : !settings.isSoundboxActive
                          ? '#9CA3AF'
                          : needsAndroidPermission
                            ? '#F87171'
                            : isListening
                              ? '#34D399'
                              : '#FBBF24',
                    },
                  ]}
                />
                <Text style={styles.statusText}>
                  {!isSignedIn
                    ? 'Sign in with your Shop QR'
                    : !settings.isSoundboxActive
                      ? 'Soundbox Muted'
                      : isCashier
                        ? `Cashier • ${
                            socketState === 'connected'
                              ? 'Live Cloud Alerts'
                              : `Syncing (${socketState})`
                          }`
                        : needsAndroidPermission
                          ? 'Notification Access Needed'
                          : androidListenerStatus === 'authorized'
                            ? `${
                                settings.onlyAddedQrAlerts
                                  ? `Listening • Only ${
                                      (merchant.qrAllowedPackages?.length
                                        ? QR_PROVIDER_APP_GROUPS.find(
                                            (g) =>
                                              g.packages.join(',') ===
                                              merchant.qrAllowedPackages?.join(',')
                                          )?.label
                                        : undefined) ||
                                      inferQrProviderFromVpa(merchant.vpa).label
                                    }`
                                  : 'Listening • All QRs'
                              }${
                                socketState === 'connected'
                                  ? ` • ${Math.max(1, connectedDevices.length)} Live`
                                  : ''
                              }`
                            : isListening
                              ? `Listening • ${Math.max(1, connectedDevices.length)} device${
                                  connectedDevices.length > 1 ? 's' : ''
                                }`
                              : 'Cloud Sync Ready'}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={() => router.push('/qr')}
              accessibilityRole="button"
              accessibilityLabel="Open shop UPI QR code"
              style={({ pressed }) => [styles.qrIconBtn, pressed && { opacity: 0.75 }]}
            >
              <MaterialCommunityIcons name="qrcode" size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        {/* Hero Collection + Soundbox Card */}
        <View
          style={[
            styles.heroCard,
            cardShadowStyle,
            { backgroundColor: theme.surface },
          ]}
        >
          <View style={styles.heroTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.kicker, { color: theme.textMuted }]}>
                TODAY&apos;S COLLECTION
              </Text>
              <Text style={[styles.todayAmount, tabularNumsStyle, { color: theme.text }]}>
                {formatINR(summary.todayTotal)}
              </Text>
              <Text style={[styles.todaySub, { color: theme.textSecondary }]}>
                {summary.todayCount} payment{summary.todayCount === 1 ? '' : 's'} •{' '}
                {currentLang} voice
              </Text>
            </View>

            <View style={styles.toggleWrap}>
              <Switch
                value={settings.isSoundboxActive}
                accessibilityLabel="Toggle Soundbox voice alerts"
                onValueChange={(val) => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                    () => {}
                  );
                  void updateSettings({ isSoundboxActive: val });
                }}
                trackColor={{ false: theme.border, true: theme.primaryMuted }}
                thumbColor={
                  settings.isSoundboxActive ? theme.primaryAccent : '#FFFFFF'
                }
              />
              <Text style={[styles.toggleCaption, { color: theme.textMuted }]}>
                {settings.isSoundboxActive ? 'Active' : 'Muted'}
              </Text>
            </View>
          </View>

          {/* Proportional App Breakdown Bar */}
          {appBreakdownEntries.length > 0 ? (
            <View style={styles.breakdownWrap}>
              <View style={styles.segmentedBar}>
                {appBreakdownEntries.map((item) => (
                  <View
                    key={item.app}
                    style={[
                      styles.segment,
                      { flex: item.pct, backgroundColor: item.color },
                    ]}
                  />
                ))}
              </View>
              <View style={styles.legendRow}>
                {appBreakdownEntries.slice(0, 4).map((item) => (
                  <View key={item.app} style={styles.legendItem}>
                    <View
                      style={[styles.legendDot, { backgroundColor: item.color }]}
                    />
                    <Text style={[styles.legendText, { color: theme.textSecondary }]}>
                      {item.app} {formatINR(item.amt)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Active Speaking Status & Stop Pill */}
          {isSpeaking ? (
            <View
              style={[
                styles.speakingRow,
                { backgroundColor: theme.primaryLight },
              ]}
            >
              <MaterialCommunityIcons
                name="equalizer"
                size={16}
                color={theme.primaryAccent}
              />
              <Text
                style={[styles.speakingText, { color: theme.primaryAccent }]}
                numberOfLines={1}
              >
                Speaking now
                {speakingQueueCount > 0 ? ` (+${speakingQueueCount} queued)` : ''}...
              </Text>
              <Pressable
                onPress={stopVoiceAlerts}
                accessibilityRole="button"
                accessibilityLabel="Stop voice playback"
                style={[styles.stopPill, { backgroundColor: theme.danger }]}
              >
                <Text style={styles.stopPillText}>Stop</Text>
              </Pressable>
            </View>
          ) : lastSpokenText ? (
            <View
              style={[
                styles.lastSpokenRow,
                { backgroundColor: theme.primaryLight },
              ]}
            >
              <MaterialCommunityIcons
                name="waveform"
                size={15}
                color={theme.primaryAccent}
              />
              <Text
                style={[styles.lastSpokenText, { color: theme.primaryAccent }]}
                numberOfLines={1}
              >
                “{lastSpokenText}”
              </Text>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                testSampleAnnouncement();
              }}
              style={({ pressed }) => [
                styles.primaryPill,
                { backgroundColor: theme.primary },
                pressed && { opacity: 0.85 },
              ]}
            >
              <MaterialCommunityIcons name="volume-high" size={16} color="#FFFFFF" />
              <Text style={styles.primaryPillText}>Test Voice</Text>
            </Pressable>

            {!isCashier ? (
              <Pressable
                onPress={() => setShowSimModal(true)}
                style={({ pressed }) => [
                  styles.secondaryPill,
                  { backgroundColor: theme.primaryLight },
                  pressed && { opacity: 0.75 },
                ]}
              >
                <MaterialCommunityIcons
                  name="flash-outline"
                  size={16}
                  color={theme.primaryAccent}
                />
                <Text
                  style={[styles.secondaryPillText, { color: theme.primaryAccent }]}
                >
                  Simulate Pay
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => router.push('/qr')}
              style={({ pressed }) => [
                styles.secondaryPill,
                { backgroundColor: theme.primaryLight },
                pressed && { opacity: 0.75 },
              ]}
            >
              <MaterialCommunityIcons
                name="qrcode-scan"
                size={16}
                color={theme.primaryAccent}
              />
              <Text
                style={[styles.secondaryPillText, { color: theme.primaryAccent }]}
              >
                Show QR
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Android Notification Access & APK Restricted Settings Guard */}
        {needsAndroidPermission ? (
          <View
            style={[
              styles.permGuardCard,
              cardShadowStyle,
              { backgroundColor: theme.warningLight },
            ]}
          >
            <View style={styles.permGuardTop}>
              <MaterialCommunityIcons
                name="bell-alert-outline"
                size={20}
                color={theme.warning}
              />
              <Text style={[styles.permGuardTitle, { color: theme.warning }]}>
                Enable Notification Access for Real UPI Alerts
              </Text>
            </View>
            <Text style={[styles.permGuardSub, { color: theme.textSecondary }]}>
              Required to speak real payments on your QR. For APK installs (Android 13+), first tap App Info → ⋮ (top right) → Allow restricted settings, then enable Notification Access.
            </Text>
            <View style={styles.permGuardBtns}>
              <Pressable
                onPress={() => void openAppInfoSettings()}
                style={[styles.permGuardSecondaryBtn, { backgroundColor: theme.surface }]}
              >
                <Text style={[styles.permGuardSecondaryText, { color: theme.text }]}>
                  1. App Info
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void openAndroidNotificationSettings()}
                style={[styles.permGuardPrimaryBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={styles.permGuardPrimaryText}>
                  2. Notification Access
                </Text>
              </Pressable>
            </View>
          </View>
        ) : needsListenerRebind ? (
          <View
            style={[
              styles.alertStrip,
              { backgroundColor: theme.warningLight },
            ]}
          >
            <MaterialCommunityIcons
              name="sync-alert"
              size={18}
              color={theme.warning}
            />
            <Text style={[styles.alertText, { color: theme.warning }]}>
              Android paused the background UPI listener service.
            </Text>
            <Pressable
              onPress={() => void rebindAndroidListener()}
              style={[styles.chimeCheckBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.chimeCheckText}>Reconnect</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Direct Bank SMS Backup Card (Required on Android 15+ when SMS notifications are redacted, or when personal GPay/PhonePe only sends SMS) */}
        {!isCashier && Platform.OS === 'android' && !smsPermissionGranted ? (
          <View
            style={[
              styles.permGuardCard,
              cardShadowStyle,
              {
                backgroundColor: sensitiveRedactedSeen
                  ? theme.dangerLight
                  : theme.surface,
              },
            ]}
          >
            <View style={styles.permGuardTop}>
              <MaterialCommunityIcons
                name="message-text-lock-outline"
                size={20}
                color={sensitiveRedactedSeen ? theme.danger : theme.primaryAccent}
              />
              <Text
                style={[
                  styles.permGuardTitle,
                  {
                    color: sensitiveRedactedSeen ? theme.danger : theme.text,
                  },
                ]}
              >
                {sensitiveRedactedSeen
                  ? 'Android 15 Hid Bank SMS from Notifications!'
                  : 'Enable Direct Bank SMS Backup'}
              </Text>
            </View>
            <Text style={[styles.permGuardSub, { color: theme.textSecondary }]}>
              {sensitiveRedactedSeen
                ? 'Your phone redacted a financial notification ("Sensitive notification content hidden"). Allow Direct Bank SMS Backup so real UPI payments still speak reliably.'
                : 'Catches real UPI payments from SBI, HDFC, ICICI, Axis, Kotak, etc. even if GPay/PhonePe hides or suppresses push alerts on Android 14/15.'}
            </Text>
            <View style={styles.permGuardBtns}>
              <Pressable
                onPress={() => void openAppInfoSettings()}
                style={[
                  styles.permGuardSecondaryBtn,
                  { backgroundColor: theme.background },
                ]}
              >
                <Text style={[styles.permGuardSecondaryText, { color: theme.text }]}>
                  App Info
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void requestSmsBackupAccess()}
                style={[
                  styles.permGuardPrimaryBtn,
                  { backgroundColor: theme.primary },
                ]}
              >
                <Text style={styles.permGuardPrimaryText}>
                  Allow Bank SMS Backup
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Live Capture / Cashier Sync Status Strip on Android */}
        {Platform.OS === 'android' ? (
          <View
            style={[
              styles.liveDiagCard,
              cardShadowStyle,
              { backgroundColor: theme.surface },
            ]}
          >
            {isCashier ? (
              <>
                <View style={styles.liveDiagRow}>
                  <Text style={[styles.liveDiagBadge, { color: theme.primaryAccent }]}>
                    ● Mode: Cashier (Read-only)
                  </Text>
                  <Text style={[styles.liveDiagBadge, { color: mediaVolumePercent > 0 ? theme.success : theme.danger }]}>
                    ● Vol: {mediaVolumePercent}%
                  </Text>
                  <Text style={[styles.liveDiagBadge, { color: socketState === 'connected' ? theme.success : theme.warning }]}>
                    ● Sync: {socketState === 'connected' ? 'Live Cloud Alerts' : socketState}
                  </Text>
                </View>
                <Text
                  style={[styles.liveDiagPreview, { color: theme.primaryAccent, marginTop: 4 }]}
                  numberOfLines={1}
                >
                  Connected QR: {merchant.vpa || merchant.businessName || 'Shop Account'}
                </Text>
                <Text style={[styles.liveDiagPreview, { color: theme.textSecondary }]} numberOfLines={2}>
                  Real-time payment alerts sync automatically when admin phone receives UPI payments.
                </Text>
              </>
            ) : (
              <>
                <View style={styles.liveDiagRow}>
                  <Text style={[styles.liveDiagBadge, { color: isListenerBound ? theme.success : theme.warning }]}>
                    ● Listener: {androidListenerStatus === 'denied' ? 'Denied' : isListenerBound ? 'Connected' : 'Reconnecting'}
                  </Text>
                  <Text style={[styles.liveDiagBadge, { color: smsPermissionGranted ? theme.success : theme.textMuted }]}>
                    ● Bank SMS: {smsPermissionGranted ? 'Active' : 'Off'}
                  </Text>
                  <Text style={[styles.liveDiagBadge, { color: mediaVolumePercent > 0 ? theme.success : theme.danger }]}>
                    ● Vol: {mediaVolumePercent}%
                  </Text>
                  <Text style={[styles.liveDiagBadge, { color: socketState === 'connected' ? theme.success : theme.warning }]}>
                    ● Sync: {socketState === 'connected' ? `${Math.max(1, connectedDevices.length)} Live` : socketState}
                  </Text>
                </View>
                <Text
                  style={[styles.liveDiagPreview, { color: theme.primaryAccent, marginTop: 4 }]}
                  numberOfLines={1}
                >
                  {settings.onlyAddedQrAlerts
                    ? merchant.vpa
                      ? `QR Filter: ${merchant.vpa}${
                          merchant.linkedAccountLast4
                            ? ` • Bank A/c **${merchant.linkedAccountLast4}`
                            : ' (App-matched)'
                        }`
                      : 'QR Filter: Sign in with your Shop QR'
                    : 'QR Filter: Off (Announcing all UPI & Bank alerts)'}
                </Text>
                <Text style={[styles.liveDiagPreview, { color: theme.textSecondary }]} numberOfLines={2}>
                  {latestDiag
                    ? `Last signal: ${latestDiag.outcome} (${latestDiag.pkg})`
                    : 'Waiting for incoming UPI notification or bank credit SMS...'}
                </Text>
              </>
            )}
          </View>
        ) : null}

        {!isSignedIn ? (
          <View
            style={[
              styles.alertStrip,
              { backgroundColor: theme.primaryLight },
            ]}
          >
            <MaterialCommunityIcons
              name="login"
              size={18}
              color={theme.primaryAccent}
            />
            <Text style={[styles.alertText, { color: theme.primaryAccent }]}>
              Not signed in. Add your Shop QR to start voice alerts.
            </Text>
            <Pressable
              onPress={() => void updateSettings({ hasCompletedOnboarding: false })}
              style={[styles.chimeCheckBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.chimeCheckText}>Sign In</Text>
            </Pressable>
          </View>
        ) : syncError ? (
          <View
            style={[
              styles.alertStrip,
              { backgroundColor: theme.warningLight || theme.primaryLight },
            ]}
          >
            <MaterialCommunityIcons
              name="cloud-alert"
              size={18}
              color={theme.warning || theme.primaryAccent}
            />
            <Text style={[styles.alertText, { color: theme.warning || theme.primaryAccent }]}>
              {syncError}
            </Text>
            <Pressable
              onPress={() => router.push('/qr')}
              style={[styles.chimeCheckBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.chimeCheckText}>Fix QR</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Voice Pack Notice (with auto English fallback) */}
        {!ttsLanguageAvailable ? (
          <Pressable
            onPress={() => void openTtsVoiceInstall()}
            style={[
              styles.alertStrip,
              { backgroundColor: theme.primaryLight },
            ]}
          >
            <MaterialCommunityIcons
              name="translate"
              size={18}
              color={theme.primaryAccent}
            />
            <Text style={[styles.alertText, { color: theme.primaryAccent }]}>
              {currentLang} offline voice missing (speaking English fallback). Tap to install.
            </Text>
          </Pressable>
        ) : null}

        {/* Passive mute notice (app-only +18 dB boost handles low volumes automatically) */}
        {mediaVolumePercent <= 0 ? (
          <View
            style={[
              styles.alertStrip,
              { backgroundColor: theme.dangerLight },
            ]}
          >
            <MaterialCommunityIcons
              name="volume-off"
              size={18}
              color={theme.danger}
            />
            <Text style={[styles.alertText, { color: theme.danger }]}>
              {volumeDndBlocked
                ? `Phone media is at ${mediaVolumePercent}% (DND blocked).`
                : `Phone media is muted (${mediaVolumePercent}%). App boost needs media above 0%.`}
            </Text>
            <Pressable
              onPress={() =>
                volumeDndBlocked ? void openDndPolicyAccess() : void maximizeVolumeNow()
              }
              style={[styles.chimeCheckBtn, { backgroundColor: theme.danger }]}
            >
              <Text style={styles.chimeCheckText}>
                {volumeDndBlocked ? 'Allow DND' : 'Unmute'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Recent Payments Grouped Card */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Recent Payments
          </Text>
          <Pressable onPress={() => router.push('/history')}>
            <Text style={[styles.sectionLink, { color: theme.primaryAccent }]}>
              See all
            </Text>
          </Pressable>
        </View>

        {isSyncingInitial && transactions.length === 0 ? (
          <SkeletonList count={4} />
        ) : transactions.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              cardShadowStyle,
              { backgroundColor: theme.surface },
            ]}
          >
            <View
              style={[
                styles.emptyIconWrap,
                { backgroundColor: theme.primaryLight },
              ]}
            >
              <MaterialCommunityIcons
                name="qrcode-scan"
                size={28}
                color={theme.primaryAccent}
              />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              Ready for payments
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              Display your universal UPI QR or tap Simulate Pay to test voice alerts across any UPI app.
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.listCard,
              cardShadowStyle,
              { backgroundColor: theme.surface },
            ]}
          >
            {transactions.slice(0, 8).map((tx, idx, arr) => (
              <TransactionRow
                key={tx.id}
                transaction={tx}
                onReplay={replayTransactionVoice}
                onPress={setSelectedTx}
                showDivider={idx < arr.length - 1}
              />
            ))}
          </View>
        )}
      </ScrollView>

      {/* Receipt Detail Sheet */}
      <ReceiptModal
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
        onReplay={replayTransactionVoice}
      />

      {/* Custom Payment Simulator Modal */}
      <Modal
        visible={showSimModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSimModal(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowSimModal(false)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: theme.surface }]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Simulate Universal UPI Payment
            </Text>
            <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
              Test voice announcement and multi-device cashier sync
            </Text>

            <View
              style={[styles.simInputWrap, { backgroundColor: theme.background }]}
            >
              <Text style={[styles.rupee, { color: theme.primaryAccent }]}>₹</Text>
              <TextInput
                value={simAmount}
                onChangeText={setSimAmount}
                keyboardType="numeric"
                style={[styles.simInput, tabularNumsStyle, { color: theme.text }]}
                placeholder="100"
                placeholderTextColor={theme.textMuted}
              />
            </View>

            <View style={styles.simChips}>
              {['50', '100', '250', '500', '1250'].map((amt) => (
                <Pressable
                  key={amt}
                  onPress={() => setSimAmount(amt)}
                  style={[
                    styles.simChip,
                    { backgroundColor: theme.surfaceAlt },
                    simAmount === amt && { backgroundColor: theme.primaryLight },
                  ]}
                >
                  <Text
                    style={[
                      styles.simChipText,
                      { color: theme.textSecondary },
                      simAmount === amt && { color: theme.primaryAccent },
                    ]}
                  >
                    ₹{amt}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.appPickLabel, { color: theme.textMuted }]}>
              CUSTOMER NAME (OPTIONAL)
            </Text>
            <TextInput
              value={simPayerName}
              onChangeText={setSimPayerName}
              placeholder="Customer name"
              placeholderTextColor={theme.textMuted}
              style={[
                styles.simInputWrap,
                {
                  backgroundColor: theme.background,
                  color: theme.text,
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  fontSize: 15,
                  fontFamily: FontFamily.semiBold,
                  marginBottom: 14,
                },
              ]}
            />

            <Text style={[styles.appPickLabel, { color: theme.textMuted }]}>
              UPI APP
            </Text>
            <View style={styles.simApps}>
              {SIM_APPS.map((app) => (
                <Pressable
                  key={app}
                  onPress={() => setSimApp(app)}
                  style={[
                    styles.simAppBtn,
                    { backgroundColor: theme.surfaceAlt },
                    simApp === app && { backgroundColor: theme.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.simAppText,
                      { color: theme.textSecondary },
                      simApp === app && { color: '#FFFFFF' },
                    ]}
                  >
                    {app}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              onPress={() => {
                const amt = Number(simAmount) || 100;
                const payer = simPayerName.trim() || 'Customer';
                setShowSimModal(false);
                void simulatePayment(amt, simApp, payer);
              }}
              style={[styles.simSubmitBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.simSubmitText}>Trigger Payment Alert</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  content: {
    paddingBottom: 28,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 28,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  shopName: {
    fontSize: 19,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  statusText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: 'rgba(255,255,255,0.88)',
  },
  qrIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  heroCard: {
    marginHorizontal: 16,
    marginTop: -16,
    borderRadius: 22,
    padding: 18,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  kicker: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.8,
  },
  todayAmount: {
    fontSize: 32,
    fontFamily: FontFamily.extraBold,
    marginTop: 4,
  },
  todaySub: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 2,
  },
  toggleWrap: {
    alignItems: 'center',
    marginLeft: 8,
  },
  toggleCaption: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    marginTop: 2,
  },
  breakdownWrap: {
    marginTop: 14,
  },
  segmentedBar: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 99,
    overflow: 'hidden',
    gap: 2,
  },
  segment: {
    height: '100%',
    borderRadius: 99,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  legendText: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
  },
  speakingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 14,
    gap: 7,
  },
  speakingText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  stopPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  stopPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  lastSpokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 14,
    gap: 7,
  },
  lastSpokenText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  primaryPill: {
    flex: 1.1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    gap: 6,
  },
  primaryPillText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 12,
  },
  secondaryPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    gap: 5,
  },
  secondaryPillText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
  },
  alertStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  alertText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  chimeCheckBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  chimeCheckText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 18,
    marginTop: 20,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  sectionLink: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  listCard: {
    marginHorizontal: 16,
    borderRadius: 20,
    overflow: 'hidden',
  },
  emptyCard: {
    marginHorizontal: 16,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  emptySub: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.52)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 24,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontFamily: FontFamily.extraBold,
  },
  modalSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 3,
    marginBottom: 14,
  },
  simInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rupee: {
    fontSize: 24,
    fontFamily: FontFamily.extraBold,
    marginRight: 8,
  },
  simInput: {
    flex: 1,
    fontSize: 24,
    fontFamily: FontFamily.extraBold,
  },
  simChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  simChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  simChipText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  appPickLabel: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    marginTop: 14,
    marginBottom: 8,
    letterSpacing: 0.6,
  },
  simApps: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  simAppBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  simAppText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  simSubmitBtn: {
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  simSubmitText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  permGuardCard: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 16,
    padding: 14,
  },
  permGuardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  permGuardTitle: {
    flex: 1,
    fontSize: 13,
    fontFamily: FontFamily.extraBold,
  },
  permGuardSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    lineHeight: 17,
    marginTop: 6,
  },
  permGuardBtns: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  permGuardSecondaryBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  permGuardSecondaryText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  permGuardPrimaryBtn: {
    flex: 1.3,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  permGuardPrimaryText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  liveDiagCard: {
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  liveDiagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  liveDiagBadge: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  liveDiagPreview: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    lineHeight: 15,
  },
});
