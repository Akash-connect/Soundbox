import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FontFamily,
  ThemePalette,
  tabularNumsStyle,
} from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { SubscriptionPlanId, UpiAutopayAppId } from '@/src/types/soundbox';
import {
  AUTOPAY_APPS,
  SUBSCRIPTION_PLANS,
  SubscriptionTimelineSnapshot,
  calculateUpgradePreview,
} from '@/src/utils/subscription';
import {
  RazorpayCancelledError,
  RazorpayUnavailableError,
} from '@/src/services/razorpayCheckout';
import {
  UpiAppIcon,
  resolveInstalledAutoPayIconUri,
  useInstalledUpiAppIcons,
} from '@/src/components/UpiAppIcon';

export type SubscriptionSheetTab = 'timeline' | 'upgrade' | 'billing';

export interface SubscriptionSheetModalProps {
  visible: boolean;
  initialTab?: SubscriptionSheetTab;
  onClose: () => void;
}

const PLAN_ORDER: Array<'annual' | 'quarterly' | 'monthly'> = [
  'annual',
  'quarterly',
  'monthly',
];

const AUTOPAY_APP_ORDER: UpiAutopayAppId[] = ['paytm', 'phonepe', 'gpay', 'upi'];

const AUTOPAY_CHIP_LABELS: Record<UpiAutopayAppId, string> = {
  paytm: 'Paytm',
  phonepe: 'PhonePe',
  gpay: 'GPay',
  upi: 'Any UPI',
};

function getToneColors(
  theme: ThemePalette,
  tone: SubscriptionTimelineSnapshot['statusTone']
): { bg: string; fg: string } {
  switch (tone) {
    case 'success':
      return { bg: theme.successLight, fg: theme.success };
    case 'warning':
      return { bg: theme.warningLight, fg: theme.warning };
    case 'danger':
      return { bg: theme.dangerLight, fg: theme.danger };
    case 'primary':
    default:
      return { bg: theme.primaryLight, fg: theme.primaryAccent };
  }
}

function getPlanPeriodCaption(planId: SubscriptionPlanId): string {
  switch (planId) {
    case 'annual':
      return 'per year';
    case 'quarterly':
      return 'every 3 mo';
    case 'monthly':
    default:
      return 'per month';
  }
}

function getPlanSubtext(
  planId: SubscriptionPlanId,
  effectiveMonthlyPrice: number
): string {
  switch (planId) {
    case 'annual':
      return `₹${effectiveMonthlyPrice}/mo · 12 months`;
    case 'quarterly':
      return `₹${effectiveMonthlyPrice}/mo · 3 months`;
    case 'monthly':
    default:
      return `₹${effectiveMonthlyPrice}/mo · Billed monthly`;
  }
}

function formatInvoiceDate(iso: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function SubscriptionSheetModal({
  visible,
  onClose,
}: SubscriptionSheetModalProps) {
  const insets = useSafeAreaInsets();
  const systemAppIcons = useInstalledUpiAppIcons();
  const {
    theme,
    subscriptionSnapshot,
    razorpayNativeAvailable,
    updateSubscriptionPreferences,
    updateSettings,
    checkoutWithRazorpay,
    toggleSubscriptionReminder,
    cancelSubscriptionAutopay,
    resumeSubscriptionAutopay,
    showToast,
  } = useSoundbox();

  const [selectedPlanId, setSelectedPlanId] = useState<
    'monthly' | 'quarterly' | 'annual'
  >('annual');
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showInvoices, setShowInvoices] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const {
    reconciledState,
    plan: currentPlan,
    billingMode,
    preferredMethod,
    status,
    statusLabel,
    statusTone,
    countdownHeadline,
    progressRatio,
    endDateLabel,
  } = subscriptionSnapshot;

  useEffect(() => {
    if (visible) {
      setSelectedPlanId('annual');
      setConfirmingCancel(false);
      setCheckoutError(null);
      setShowInvoices(false);
    }
  }, [visible]);

  const upgradePreview = useMemo(
    () => calculateUpgradePreview(reconciledState, selectedPlanId, new Date()),
    [reconciledState, selectedPlanId]
  );

  const selectedPlan = SUBSCRIPTION_PLANS[selectedPlanId];
  const payableAmount =
    billingMode === 'manual' ? upgradePreview.payableToday : selectedPlan.price;
  const isCurrentActivePlan = upgradePreview.isCurrentPlan;

  const tone = getToneColors(theme, statusTone);
  const progressPct = Math.max(6, Math.min(100, Math.round(progressRatio * 100)));

  const canCancelAutopay =
    reconciledState.autoRenew &&
    (status === 'active' ||
      (status === 'trial' && Boolean(reconciledState.gatewaySubscriptionId)));
  const canResumeAutopay = status === 'cancelled';

  const handleSelectPlan = (planId: 'monthly' | 'quarterly' | 'annual') => {
    void Haptics.selectionAsync().catch(() => {});
    setSelectedPlanId(planId);
    setCheckoutError(null);
  };

  const handleSelectAutopayApp = async (appId: UpiAutopayAppId) => {
    if (reconciledState.autopayAppId === appId) return;
    void Haptics.selectionAsync().catch(() => {});
    setCheckoutError(null);
    await updateSubscriptionPreferences({ autopayAppId: appId });
    showToast(`AutoPay app set to ${AUTOPAY_APPS[appId].label}`, 'info');
  };

  const handleSubscribe = async () => {
    if (submitting || isCurrentActivePlan) return;
    setSubmitting(true);
    setCheckoutError(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      const res = await checkoutWithRazorpay({
        planId: selectedPlanId,
        billingMode,
        preferredMethod,
        autopayAppId: reconciledState.autopayAppId,
        startWithTrial: false,
        applyProration: billingMode === 'manual',
      });
      if (status === 'expired') {
        await updateSettings({ isSoundboxActive: true });
      }
      showToast(
        `${selectedPlan.name} activated (₹${res.amountPaid})`,
        'success'
      );
      onClose();
    } catch (err: any) {
      if (err instanceof RazorpayCancelledError) {
        showToast('Payment cancelled — no charge made', 'info');
      } else if (err instanceof RazorpayUnavailableError) {
        setCheckoutError(err.message);
        showToast('Build Android APK to open Razorpay Checkout', 'error');
      } else {
        const msg = err?.message || 'Could not start Razorpay checkout';
        setCheckoutError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelAutopay = async () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
      () => {}
    );
    await cancelSubscriptionAutopay();
    setConfirmingCancel(false);
    showToast(`AutoPay cancelled · Active until ${endDateLabel}`, 'info');
  };

  const handleResumeAutopay = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await resumeSubscriptionAutopay();
    showToast('AutoPay resumed', 'success');
  };

  const handleToggleReminder = async (enabled: boolean) => {
    void Haptics.selectionAsync().catch(() => {});
    await toggleSubscriptionReminder(enabled);
    showToast(
      enabled ? 'Renewal reminders enabled' : 'Renewal reminders paused',
      'info'
    );
  };

  const ctaLabel = isCurrentActivePlan
    ? 'Current Plan Active'
    : status === 'active'
      ? `Switch to ${selectedPlan.shortName} · ₹${payableAmount}`
      : `Continue with ${selectedPlan.shortName} · ₹${payableAmount}`;

  const invoices = reconciledState.invoices;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              paddingBottom: Math.max(insets.bottom + 14, 24),
            },
          ]}
        >
          {/* Handle */}
          <View style={styles.handleRow}>
            <View style={[styles.handle, { backgroundColor: theme.border }]} />
          </View>

          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.text }]}>
              Subscription & Plan
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityLabel="Close subscription modal"
              style={[
                styles.closeBtn,
                { backgroundColor: theme.surfaceAlt },
              ]}
            >
              <MaterialCommunityIcons
                name="close"
                size={18}
                color={theme.textSecondary}
              />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            bounces={false}
          >
            {/* Current Status Card */}
            <View
              style={[
                styles.statusCard,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderColor: theme.hairline,
                },
              ]}
            >
              <View style={styles.statusTopRow}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={[styles.statusPlanName, { color: theme.text }]}>
                    {currentPlan.name}
                  </Text>
                  <Text
                    style={[
                      styles.statusMeta,
                      { color: theme.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {countdownHeadline} · Ends {endDateLabel}
                  </Text>
                </View>

                <View style={[styles.statusPill, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.statusPillText, { color: tone.fg }]}>
                    {statusLabel}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: theme.hairline },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      backgroundColor: tone.fg,
                      width: `${progressPct}%`,
                    },
                  ]}
                />
              </View>

              {(canCancelAutopay || canResumeAutopay) && (
                <View
                  style={[
                    styles.statusActionRow,
                    { borderTopColor: theme.hairline },
                  ]}
                >
                  {canCancelAutopay && !confirmingCancel && (
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setConfirmingCancel(true);
                      }}
                      hitSlop={6}
                    >
                      <Text
                        style={[
                          styles.inlineActionText,
                          { color: theme.textMuted },
                        ]}
                      >
                        Cancel AutoPay
                      </Text>
                    </Pressable>
                  )}

                  {canCancelAutopay && confirmingCancel && (
                    <View style={styles.confirmRow}>
                      <Text
                        style={[
                          styles.confirmPrompt,
                          { color: theme.textSecondary },
                        ]}
                      >
                        Pause AutoPay after {endDateLabel}?
                      </Text>
                      <View style={styles.confirmButtons}>
                        <Pressable
                          onPress={() => setConfirmingCancel(false)}
                          style={[
                            styles.confirmBtn,
                            { backgroundColor: theme.surface },
                          ]}
                        >
                          <Text
                            style={[
                              styles.confirmBtnText,
                              { color: theme.textSecondary },
                            ]}
                          >
                            Keep
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={handleCancelAutopay}
                          style={[
                            styles.confirmBtn,
                            { backgroundColor: theme.dangerLight },
                          ]}
                        >
                          <Text
                            style={[
                              styles.confirmBtnText,
                              { color: theme.danger },
                            ]}
                          >
                            Cancel
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {canResumeAutopay && (
                    <View style={styles.confirmRow}>
                      <Text
                        style={[
                          styles.confirmPrompt,
                          { color: theme.textMuted },
                        ]}
                      >
                        AutoPay is paused
                      </Text>
                      <Pressable onPress={handleResumeAutopay} hitSlop={6}>
                        <Text
                          style={[
                            styles.inlineActionText,
                            { color: theme.primaryAccent },
                          ]}
                        >
                          Resume AutoPay
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* Choose a Plan */}
            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
              CHOOSE A PLAN
            </Text>

            <View style={styles.planList}>
              {PLAN_ORDER.map((planId) => {
                const item = SUBSCRIPTION_PLANS[planId];
                const isSelected = selectedPlanId === planId;
                const isActiveHere =
                  status === 'active' && currentPlan.id === planId;

                return (
                  <Pressable
                    key={planId}
                    onPress={() => handleSelectPlan(planId)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    style={({ pressed }) => [
                      styles.planCard,
                      {
                        backgroundColor: isSelected
                          ? theme.primaryLight
                          : theme.surface,
                        borderColor: isSelected
                          ? theme.primaryAccent
                          : theme.border,
                        opacity: pressed ? 0.92 : 1,
                      },
                      isSelected && !theme.isDark && styles.planCardSelectedShadow,
                    ]}
                  >
                    <View
                      style={[
                        styles.radioOuter,
                        {
                          borderColor: isSelected
                            ? theme.primaryAccent
                            : theme.border,
                          backgroundColor: isSelected
                            ? theme.primary
                            : 'transparent',
                        },
                      ]}
                    >
                      {isSelected && (
                        <MaterialCommunityIcons
                          name="check"
                          size={12}
                          color="#FFFFFF"
                        />
                      )}
                    </View>

                    <View style={styles.planInfo}>
                      <View style={styles.planNameRow}>
                        <Text
                          style={[styles.planName, { color: theme.text }]}
                        >
                          {item.name}
                        </Text>
                        {isActiveHere ? (
                          <View
                            style={[
                              styles.saveBadge,
                              { backgroundColor: theme.successLight },
                            ]}
                          >
                            <Text
                              style={[
                                styles.saveBadgeText,
                                { color: theme.success },
                              ]}
                            >
                              Current
                            </Text>
                          </View>
                        ) : item.savingsPercent > 0 ? (
                          <View
                            style={[
                              styles.saveBadge,
                              {
                                backgroundColor: isSelected
                                  ? theme.primary
                                  : theme.primaryLight,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.saveBadgeText,
                                {
                                  color: isSelected
                                    ? '#FFFFFF'
                                    : theme.primaryAccent,
                                },
                              ]}
                            >
                              Save {item.savingsPercent}%
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.planSub,
                          tabularNumsStyle,
                          { color: theme.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {getPlanSubtext(planId, item.effectiveMonthlyPrice)}
                      </Text>
                    </View>

                    <View style={styles.planPriceCol}>
                      <Text
                        style={[
                          styles.planPrice,
                          tabularNumsStyle,
                          {
                            color: isSelected
                              ? theme.primaryAccent
                              : theme.text,
                          },
                        ]}
                      >
                        ₹{item.price}
                      </Text>
                      <Text
                        style={[
                          styles.planPeriod,
                          { color: theme.textMuted },
                        ]}
                      >
                        {getPlanPeriodCaption(planId)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {/* Single-Row AutoPay UPI App Selector */}
            <View style={styles.autopaySection}>
              <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                AUTOPAY VIA UPI
              </Text>
              <View style={styles.autopayRow}>
                {AUTOPAY_APP_ORDER.map((appId) => {
                  const selected = reconciledState.autopayAppId === appId;
                  const iconUri = resolveInstalledAutoPayIconUri(
                    systemAppIcons,
                    appId
                  );
                  return (
                    <Pressable
                      key={appId}
                      onPress={() => handleSelectAutopayApp(appId)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      style={({ pressed }) => [
                        styles.appChip,
                        {
                          backgroundColor: selected
                            ? theme.primaryLight
                            : theme.surfaceAlt,
                          borderColor: selected
                            ? theme.primaryAccent
                            : theme.hairline,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      {selected && (
                        <View
                          style={[
                            styles.appCheckBadge,
                            { backgroundColor: theme.primary },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="check"
                            size={9}
                            color="#FFFFFF"
                          />
                        </View>
                      )}
                      <View style={styles.appIconWrap}>
                        <UpiAppIcon
                          id={appId}
                          size={26}
                          systemIconUri={iconUri}
                        />
                      </View>
                      <Text
                        style={[
                          styles.appChipText,
                          {
                            color: selected ? theme.primaryAccent : theme.text,
                            fontFamily: selected
                              ? FontFamily.semiBold
                              : FontFamily.medium,
                          },
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                      >
                        {AUTOPAY_CHIP_LABELS[appId]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Inline error only if checkout failed */}
            {checkoutError ? (
              <View
                style={[
                  styles.errorBanner,
                  { backgroundColor: theme.dangerLight },
                ]}
              >
                <MaterialCommunityIcons
                  name="alert-circle-outline"
                  size={15}
                  color={theme.danger}
                />
                <Text style={[styles.errorText, { color: theme.danger }]}>
                  {checkoutError}
                </Text>
              </View>
            ) : null}

            {/* Primary CTA */}
            <Pressable
              onPress={handleSubscribe}
              disabled={submitting || isCurrentActivePlan}
              style={({ pressed }) => [
                styles.ctaButton,
                {
                  backgroundColor: isCurrentActivePlan
                    ? theme.surfaceAlt
                    : theme.primary,
                  opacity:
                    submitting || pressed
                      ? 0.85
                      : isCurrentActivePlan
                        ? 0.75
                        : 1,
                },
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text
                  style={[
                    styles.ctaText,
                    tabularNumsStyle,
                    {
                      color: isCurrentActivePlan
                        ? theme.textSecondary
                        : '#FFFFFF',
                    },
                  ]}
                >
                  {ctaLabel}
                </Text>
              )}
            </Pressable>

            <View style={styles.trustRow}>
              <MaterialCommunityIcons
                name="lock-outline"
                size={12}
                color={theme.textMuted}
              />
              <Text style={[styles.trustText, { color: theme.textMuted }]}>
                {razorpayNativeAvailable
                  ? 'Secured by Razorpay · Cancel anytime'
                  : 'Secured by Razorpay · Live checkout requires APK build'}
              </Text>
            </View>

            {/* Quiet Bottom List: Reminders + Collapsible Billing History */}
            <View
              style={[
                styles.groupedCard,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.hairline,
                  marginTop: 20,
                },
              ]}
            >
              <View style={[styles.prefRow, styles.prefSwitchRow]}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={[styles.prefTitle, { color: theme.text }]}>
                    Renewal reminders
                  </Text>
                  <Text style={[styles.prefSub, { color: theme.textMuted }]}>
                    Notify 24 hours before renewal
                  </Text>
                </View>
                <Switch
                  value={reconciledState.reminderEnabled}
                  onValueChange={handleToggleReminder}
                  trackColor={{
                    false: theme.border,
                    true: theme.primary,
                  }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View
                style={[
                  styles.fullDivider,
                  { backgroundColor: theme.hairline },
                ]}
              />

              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  setShowInvoices((prev) => !prev);
                }}
                style={styles.prefRow}
              >
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={[styles.prefTitle, { color: theme.text }]}>
                    Payment history
                  </Text>
                  <Text style={[styles.prefSub, { color: theme.textMuted }]}>
                    {invoices.length === 0
                      ? 'No payments recorded yet'
                      : `${invoices.length} invoice${invoices.length === 1 ? '' : 's'}`}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name={showInvoices ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={theme.textMuted}
                />
              </Pressable>

              {showInvoices && (
                <View
                  style={[
                    styles.invoiceContainer,
                    {
                      borderTopColor: theme.hairline,
                      backgroundColor: theme.surfaceAlt,
                    },
                  ]}
                >
                  {invoices.length === 0 ? (
                    <Text
                      style={[
                        styles.emptyInvoices,
                        { color: theme.textMuted },
                      ]}
                    >
                      Your billing receipts will appear here after your first
                      payment.
                    </Text>
                  ) : (
                    invoices.map((inv, idx) => (
                      <View
                        key={inv.id}
                        style={[
                          styles.invoiceRow,
                          idx < invoices.length - 1 && {
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: theme.hairline,
                          },
                        ]}
                      >
                        <View style={{ flex: 1, marginRight: 10 }}>
                          <Text
                            style={[styles.invoiceTitle, { color: theme.text }]}
                            numberOfLines={1}
                          >
                            {inv.title}
                          </Text>
                          <Text
                            style={[
                              styles.invoiceMeta,
                              { color: theme.textMuted },
                            ]}
                            numberOfLines={1}
                          >
                            {formatInvoiceDate(inv.date)} · {inv.paymentMethod}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text
                            style={[
                              styles.invoiceAmt,
                              tabularNumsStyle,
                              { color: theme.text },
                            ]}
                          >
                            ₹{inv.amount}
                          </Text>
                          <Text
                            style={[
                              styles.invoiceStatus,
                              {
                                color:
                                  inv.status === 'PAID'
                                    ? theme.success
                                    : inv.status === 'REFUNDED'
                                      ? theme.warning
                                      : theme.primary,
                              },
                            ]}
                          >
                            {inv.status}
                          </Text>
                        </View>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 16, 26, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 14,
  },
  title: {
    fontSize: 18.5,
    lineHeight: 24,
    fontFamily: FontFamily.bold,
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  statusCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 20,
  },
  statusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  statusPlanName: {
    fontSize: 15.5,
    lineHeight: 21,
    fontFamily: FontFamily.semiBold,
  },
  statusMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11.5,
    fontFamily: FontFamily.semiBold,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  statusActionRow: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inlineActionText: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  confirmPrompt: {
    fontSize: 12.5,
    fontFamily: FontFamily.medium,
    flex: 1,
  },
  confirmButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  confirmBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  confirmBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  sectionLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontFamily.semiBold,
    letterSpacing: 0.7,
    marginBottom: 8,
    marginLeft: 4,
  },
  planList: {
    gap: 10,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  planCardSelectedShadow: {
    shadowColor: '#5F259F',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  groupedCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  planInfo: {
    flex: 1,
    marginRight: 12,
  },
  planNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  planName: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: FontFamily.semiBold,
    letterSpacing: -0.2,
  },
  saveBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  saveBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontFamily.semiBold,
  },
  planSub: {
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: FontFamily.regular,
    marginTop: 3,
  },
  planPriceCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  planPrice: {
    fontSize: 16.5,
    lineHeight: 21,
    fontFamily: FontFamily.bold,
  },
  planPeriod: {
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: FontFamily.medium,
    marginTop: 2,
  },
  fullDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 16,
  },
  autopaySection: {
    marginTop: 20,
    marginBottom: 18,
  },
  autopayRow: {
    flexDirection: 'row',
    gap: 8,
  },
  appChip: {
    flex: 1,
    minHeight: 74,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  appCheckBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appIconWrap: {
    marginTop: 2,
    marginBottom: 6,
  },
  appChipText: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: FontFamily.medium,
  },
  ctaButton: {
    height: 52,
    borderRadius: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    fontSize: 15.5,
    fontFamily: FontFamily.bold,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 10,
  },
  trustText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: FontFamily.regular,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  prefSwitchRow: {
    paddingVertical: 11,
  },
  prefTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontFamily: FontFamily.medium,
  },
  prefSub: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  invoiceContainer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  emptyInvoices: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FontFamily.regular,
    paddingVertical: 14,
  },
  invoiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  invoiceTitle: {
    fontSize: 13.5,
    lineHeight: 18,
    fontFamily: FontFamily.medium,
  },
  invoiceMeta: {
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  invoiceAmt: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  invoiceStatus: {
    fontSize: 10.5,
    fontFamily: FontFamily.semiBold,
    marginTop: 2,
  },
});
