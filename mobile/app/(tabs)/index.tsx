import React, { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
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
import { PaymentTransaction } from '@/src/types/soundbox';

interface PriorityAlertConfig {
  tone: 'warning' | 'primary';
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  subtitle: string;
  actionLabel: string;
  onAction: () => void;
  actionDisabled?: boolean;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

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
    ttsLanguageAvailable,
    isSpeaking,
    speakingQueueCount,
    syncError,
    pendingSyncCount,
    updateSettings,
    refreshFromServer,
    retryPendingSync,
    replayTransactionVoice,
    stopVoiceAlerts,
    testSampleAnnouncement,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    rebindAndroidListener,
    openTtsVoiceInstall,
  } = useSoundbox();

  const [refreshing, setRefreshing] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [selectedTx, setSelectedTx] = useState<PaymentTransaction | null>(null);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshFromServer();
    setRefreshing(false);
  };

  const handleRetrySync = async () => {
    if (retryingSync) return;
    setRetryingSync(true);
    try {
      await retryPendingSync();
    } finally {
      setRetryingSync(false);
    }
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
      : !needsAndroidPermission &&
        (androidListenerStatus === 'authorized' || socketState === 'connected'));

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

  const statusIndicator = useMemo(() => {
    if (!isSignedIn) {
      return { dot: theme.textMuted, label: 'Sign in with Shop QR' };
    }
    if (!settings.isSoundboxActive) {
      return { dot: theme.textMuted, label: 'Soundbox Muted' };
    }
    if (isCashier) {
      return {
        dot: socketState === 'connected' ? theme.success : theme.warning,
        label:
          socketState === 'connected' ? 'Cashier · Live Alerts' : 'Cashier · Syncing',
      };
    }
    if (needsAndroidPermission) {
      return { dot: theme.warning, label: 'Notification Access Needed' };
    }
    if (isListening) {
      return {
        dot: theme.success,
        label:
          connectedDevices.length > 1
            ? `Listening · ${connectedDevices.length} Live`
            : 'Listening for Payments',
      };
    }
    return { dot: theme.warning, label: 'Ready' };
  }, [
    isSignedIn,
    settings.isSoundboxActive,
    isCashier,
    socketState,
    needsAndroidPermission,
    isListening,
    connectedDevices.length,
    theme.textMuted,
    theme.success,
    theme.warning,
  ]);

  // Surface at most one actionable status notice at a time in priority order.
  const priorityAlert: PriorityAlertConfig | null = useMemo(() => {
    if (!isSignedIn) {
      return {
        tone: 'primary',
        icon: 'login',
        title: 'Sign in to activate alerts',
        subtitle: 'Add your Shop QR to start instant voice announcements.',
        actionLabel: 'Sign In',
        onAction: () => void updateSettings({ hasCompletedOnboarding: false }),
      };
    }
    if (needsAndroidPermission) {
      return {
        tone: 'warning',
        icon: 'bell-alert-outline',
        title: 'Notification access needed',
        subtitle:
          'Allow Notification Access (for APKs, enable Restricted Settings in App Info first).',
        actionLabel: 'Allow',
        onAction: () => void openAndroidNotificationSettings(),
        secondaryLabel: 'App Info',
        onSecondary: () => void openAppInfoSettings(),
      };
    }
    if (needsListenerRebind) {
      return {
        tone: 'warning',
        icon: 'sync-alert',
        title: 'Listener paused by Android',
        subtitle: 'Tap Reconnect to resume background UPI voice alerts.',
        actionLabel: 'Reconnect',
        onAction: () => void rebindAndroidListener(),
      };
    }
    if (syncError) {
      return {
        tone: 'warning',
        icon: 'cloud-alert',
        title: 'QR sync issue',
        subtitle: syncError,
        actionLabel: 'Fix QR',
        onAction: () => router.push('/qr'),
      };
    }
    if (pendingSyncCount > 0) {
      return {
        tone: 'warning',
        icon: 'cloud-upload-outline',
        title: `${pendingSyncCount} payment${pendingSyncCount === 1 ? '' : 's'} waiting to sync`,
        subtitle: 'Saved safely on this phone until cloud connection returns.',
        actionLabel: retryingSync ? 'Syncing...' : 'Retry',
        onAction: () => void handleRetrySync(),
        actionDisabled: retryingSync,
      };
    }
    if (!ttsLanguageAvailable) {
      return {
        tone: 'primary',
        icon: 'translate',
        title: `${currentLang} voice pack missing`,
        subtitle: 'Speaking English fallback. Install offline voice pack.',
        actionLabel: 'Install',
        onAction: () => void openTtsVoiceInstall(),
      };
    }
    return null;
  }, [
    isSignedIn,
    needsAndroidPermission,
    needsListenerRebind,
    syncError,
    pendingSyncCount,
    retryingSync,
    ttsLanguageAvailable,
    currentLang,
    router,
    updateSettings,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    rebindAndroidListener,
    openTtsVoiceInstall,
  ]);

  const handleToggleSoundbox = (val: boolean) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    void updateSettings({ isSoundboxActive: val });
  };

  const shopDisplayName =
    merchant.businessName ||
    (merchant.vpa ? merchant.vpa.split('@')[0] : 'BOL PAISA');

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.background }]}
      edges={['top']}
    >
      <ScrollView
        style={[styles.container, { backgroundColor: theme.background }]}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.primaryAccent}
          />
        }
      >
        {/* Minimal Airy Top Bar */}
        <View style={styles.topBar}>
          <View style={styles.brandCol}>
            <Text
              style={[styles.shopName, { color: theme.text }]}
              numberOfLines={1}
            >
              {shopDisplayName}
            </Text>
            <View style={styles.statusLine}>
              <View
                style={[styles.statusDot, { backgroundColor: statusIndicator.dot }]}
              />
              <Text
                style={[styles.statusText, { color: theme.textSecondary }]}
                numberOfLines={1}
              >
                {statusIndicator.label}
              </Text>
            </View>
          </View>

          <View style={styles.toggleWrap}>
            <Switch
              value={settings.isSoundboxActive}
              accessibilityLabel="Toggle Soundbox voice alerts"
              onValueChange={handleToggleSoundbox}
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

        {/* Calm Hero Collection Card */}
        <View
          style={[
            styles.heroCard,
            !theme.isDark && cardShadowStyle,
            {
              backgroundColor: theme.surface,
              borderColor: theme.hairline,
            },
          ]}
        >
          <View style={styles.heroKickerRow}>
            <Text style={[styles.kicker, { color: theme.textMuted }]}>
              TODAY&apos;S COLLECTION
            </Text>
            <Pressable
              onPress={() => router.push('/settings')}
              hitSlop={6}
              style={[
                styles.langBadge,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderColor: theme.hairline,
                },
              ]}
            >
              <Text style={[styles.langBadgeText, { color: theme.textSecondary }]}>
                {currentLang}
              </Text>
            </Pressable>
          </View>

          <Text
            style={[
              styles.todayAmount,
              tabularNumsStyle,
              { color: theme.text },
            ]}
          >
            {formatINR(summary.todayTotal)}
          </Text>

          <Text style={[styles.todaySub, { color: theme.textSecondary }]}>
            {summary.todayCount === 0
              ? 'No payments received yet today'
              : `${summary.todayCount} payment${summary.todayCount === 1 ? '' : 's'} received today`}
          </Text>

          {/* Multi-App Breakdown (shown cleanly when 2+ apps used today) */}
          {appBreakdownEntries.length > 1 ? (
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
                    <Text
                      style={[
                        styles.legendText,
                        tabularNumsStyle,
                        { color: theme.textSecondary },
                      ]}
                    >
                      {item.app} {formatINR(item.amt)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Active Speaking Strip (shown only during live playback) */}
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
                Announcing payment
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
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                testSampleAnnouncement();
              }}
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: theme.primary, opacity: pressed ? 0.88 : 1 },
              ]}
            >
              <MaterialCommunityIcons
                name="volume-high"
                size={17}
                color="#FFFFFF"
              />
              <Text style={styles.primaryBtnText}>Test Voice</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                router.push('/qr');
              }}
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderColor: theme.border,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="qrcode-scan"
                size={16}
                color={theme.text}
              />
              <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
                Show QR
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Single Priority Notice Banner */}
        {priorityAlert ? (
          <View
            style={[
              styles.alertCard,
              {
                backgroundColor: theme.surface,
                borderColor: theme.hairline,
              },
            ]}
          >
            <View
              style={[
                styles.alertIconWrap,
                {
                  backgroundColor:
                    priorityAlert.tone === 'warning'
                      ? theme.warningLight
                      : theme.primaryLight,
                },
              ]}
            >
              <MaterialCommunityIcons
                name={priorityAlert.icon}
                size={18}
                color={
                  priorityAlert.tone === 'warning'
                    ? theme.warning
                    : theme.primaryAccent
                }
              />
            </View>

            <View style={styles.alertBody}>
              <Text style={[styles.alertTitle, { color: theme.text }]}>
                {priorityAlert.title}
              </Text>
              <Text
                style={[styles.alertSub, { color: theme.textSecondary }]}
                numberOfLines={2}
              >
                {priorityAlert.subtitle}
              </Text>

              {priorityAlert.secondaryLabel && priorityAlert.onSecondary ? (
                <View style={styles.alertInlineActions}>
                  <Pressable
                    onPress={priorityAlert.onSecondary}
                    style={[
                      styles.alertSecondaryPill,
                      {
                        backgroundColor: theme.surfaceAlt,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.alertSecondaryPillText,
                        { color: theme.text },
                      ]}
                    >
                      {priorityAlert.secondaryLabel}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={priorityAlert.onAction}
                    disabled={priorityAlert.actionDisabled}
                    style={[
                      styles.alertPrimaryPill,
                      {
                        backgroundColor: theme.primary,
                        opacity: priorityAlert.actionDisabled ? 0.65 : 1,
                      },
                    ]}
                  >
                    <Text style={styles.alertPrimaryPillText}>
                      {priorityAlert.actionLabel}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            {!priorityAlert.secondaryLabel ? (
              <Pressable
                onPress={priorityAlert.onAction}
                disabled={priorityAlert.actionDisabled}
                style={[
                  styles.alertActionPill,
                  {
                    backgroundColor: theme.primary,
                    opacity: priorityAlert.actionDisabled ? 0.65 : 1,
                  },
                ]}
              >
                <Text style={styles.alertPrimaryPillText}>
                  {priorityAlert.actionLabel}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Recent Payments */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            Recent Payments
          </Text>
          <Pressable
            onPress={() => router.push('/history')}
            hitSlop={8}
            style={styles.sectionLinkRow}
          >
            <Text style={[styles.sectionLink, { color: theme.primaryAccent }]}>
              See all
            </Text>
            <MaterialCommunityIcons
              name="chevron-right"
              size={16}
              color={theme.primaryAccent}
            />
          </Pressable>
        </View>

        {isSyncingInitial && transactions.length === 0 ? (
          <SkeletonList count={4} />
        ) : transactions.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              !theme.isDark && cardShadowStyle,
              {
                backgroundColor: theme.surface,
                borderColor: theme.hairline,
              },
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
                size={24}
                color={theme.primaryAccent}
              />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              Ready for payments
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              Share or display your Shop QR to start receiving live UPI voice alerts.
            </Text>
            <Pressable
              onPress={() => router.push('/qr')}
              style={[
                styles.emptyBtn,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderColor: theme.border,
                },
              ]}
            >
              <Text style={[styles.emptyBtnText, { color: theme.text }]}>
                View My QR
              </Text>
            </Pressable>
          </View>
        ) : (
          <View
            style={[
              styles.listCard,
              !theme.isDark && cardShadowStyle,
              {
                backgroundColor: theme.surface,
                borderColor: theme.hairline,
              },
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
  },
  brandCol: {
    flex: 1,
    marginRight: 12,
  },
  shopName: {
    fontSize: 20,
    lineHeight: 26,
    fontFamily: FontFamily.bold,
    letterSpacing: -0.3,
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  statusText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontFamily: FontFamily.medium,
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
  heroCard: {
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
  },
  heroKickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kicker: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontFamily.semiBold,
    letterSpacing: 0.8,
  },
  langBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  langBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontFamily.medium,
  },
  todayAmount: {
    fontSize: 36,
    lineHeight: 42,
    fontFamily: FontFamily.extraBold,
    letterSpacing: -0.8,
    marginTop: 8,
  },
  todaySub: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: FontFamily.medium,
    marginTop: 3,
  },
  breakdownWrap: {
    marginTop: 16,
  },
  segmentedBar: {
    flexDirection: 'row',
    height: 4,
    borderRadius: 99,
    overflow: 'hidden',
    gap: 3,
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
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: FontFamily.medium,
  },
  speakingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 14,
    gap: 8,
  },
  speakingText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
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
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  primaryBtn: {
    flex: 1.15,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    gap: 7,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 13.5,
  },
  secondaryBtn: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    gap: 7,
  },
  secondaryBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13.5,
  },
  alertCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  alertIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBody: {
    flex: 1,
  },
  alertTitle: {
    fontSize: 13.5,
    lineHeight: 18,
    fontFamily: FontFamily.semiBold,
  },
  alertSub: {
    fontSize: 12,
    lineHeight: 16.5,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  alertInlineActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  alertSecondaryPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  alertSecondaryPillText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  alertPrimaryPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  alertActionPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  alertPrimaryPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 22,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: FontFamily.bold,
    letterSpacing: -0.2,
  },
  sectionLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionLink: {
    fontSize: 13.5,
    fontFamily: FontFamily.semiBold,
  },
  listCard: {
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  emptyCard: {
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 30,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontFamily: FontFamily.bold,
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 260,
  },
  emptyBtn: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  emptyBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
});
