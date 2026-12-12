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
import {
  PaymentMethodPreference,
  SubscriptionBillingMode,
  UpiAutopayAppId,
} from '@/src/types/soundbox';
import {
  AUTOPAY_APPS,
  PAYMENT_METHOD_OPTIONS,
  SUBSCRIPTION_PLANS,
  SubscriptionTimelineSnapshot,
  calculateUpgradePreview,
  formatShortDate,
} from '@/src/utils/subscription';
import {
  RazorpayCancelledError,
  RazorpayUnavailableError,
} from '@/src/services/razorpayCheckout';

export type SubscriptionSheetTab = 'timeline' | 'upgrade' | 'billing';

export interface SubscriptionSheetModalProps {
  visible: boolean;
  initialTab: SubscriptionSheetTab;
  onClose: () => void;
}

const PLAN_DISPLAY_ORDER: Array<'annual' | 'quarterly' | 'monthly'> = [
  'annual',
  'quarterly',
  'monthly',
];

const AUTOPAY_APP_ORDER: UpiAutopayAppId[] = ['paytm', 'phonepe', 'gpay', 'upi'];

export function SubscriptionSheetModal({
  visible,
  initialTab,
  onClose,
}: SubscriptionSheetModalProps) {
  const insets = useSafeAreaInsets();
  const {
    theme,
    subscriptionSnapshot,
    razorpayNativeAvailable,
    updateSubscriptionPreferences,
    checkoutWithRazorpay,
    toggleSubscriptionReminder,
    cancelSubscriptionAutopay,
    resumeSubscriptionAutopay,
    showToast,
  } = useSoundbox();

  const [activeTab, setActiveTab] = useState<SubscriptionSheetTab>(initialTab);
  const [selectedPlanId, setSelectedPlanId] = useState<'monthly' | 'quarterly' | 'annual'>(
    'annual'
  );
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [submittingUpgrade, setSubmittingUpgrade] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [authorizeTrialOnly, setAuthorizeTrialOnly] = useState(false);

  const {
    reconciledState,
    plan,
    autopayApp,
    billingMode,
    preferredMethod,
    paymentMethodMeta,
    mandateStatus,
    upgradeWindow,
    milestones,
  } = subscriptionSnapshot;

  useEffect(() => {
    if (visible) {
      setActiveTab(initialTab);
      setConfirmingCancel(false);
      setCheckoutError(null);
      setAuthorizeTrialOnly(false);
      setSelectedPlanId('annual');
    }
  }, [visible, initialTab]);

  const upgradePreview = useMemo(
    () => calculateUpgradePreview(reconciledState, selectedPlanId, new Date()),
    [reconciledState, selectedPlanId]
  );

  const progressPct = Math.max(
    6,
    Math.min(100, Math.round(subscriptionSnapshot.progressRatio * 100))
  );

  const toneColors = getSubscriptionToneColors(theme, subscriptionSnapshot.statusTone);

  const handleSelectTab = (tab: SubscriptionSheetTab) => {
    void Haptics.selectionAsync().catch(() => { });
    setActiveTab(tab);
    setConfirmingCancel(false);
    setCheckoutError(null);
  };

  const isTrialAuthorizeAction =
    authorizeTrialOnly &&
    subscriptionSnapshot.status === 'trial' &&
    billingMode === 'autopay';

  const handleConfirmUpgrade = async () => {
    if (submittingUpgrade || (!isTrialAuthorizeAction && upgradePreview.isCurrentPlan)) {
      return;
    }
    setSubmittingUpgrade(true);
    setCheckoutError(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => { });
    try {
      const targetPlan = isTrialAuthorizeAction ? 'monthly' : selectedPlanId;
      const res = await checkoutWithRazorpay({
        planId: targetPlan,
        billingMode,
        preferredMethod,
        autopayAppId: reconciledState.autopayAppId,
        startWithTrial: isTrialAuthorizeAction,
        applyProration: billingMode === 'manual',
      });
      setAuthorizeTrialOnly(false);
      showToast(
        isTrialAuthorizeAction
          ? '₹0 Trial AutoPay mandate verified via Razorpay!'
          : `${SUBSCRIPTION_PLANS[targetPlan].name} activated (₹${res.amountPaid})`,
        'success'
      );
      setActiveTab('timeline');
    } catch (err: any) {
      if (err instanceof RazorpayCancelledError) {
        showToast('Payment cancelled — no charge made', 'info');
      } else if (err instanceof RazorpayUnavailableError) {
        setCheckoutError(err.message);
        showToast('Build Android/iOS APK to open Razorpay Checkout', 'error');
      } else {
        const msg = err?.message || 'Could not start Razorpay checkout';
        setCheckoutError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setSubmittingUpgrade(false);
    }
  };

  const handleUpdatePrefs = async (prefs: {
    billingMode?: SubscriptionBillingMode;
    preferredMethod?: PaymentMethodPreference;
    autopayAppId?: UpiAutopayAppId;
  }) => {
    void Haptics.selectionAsync().catch(() => { });
    setCheckoutError(null);
    await updateSubscriptionPreferences(prefs);
    if (prefs.billingMode === 'manual') {
      setAuthorizeTrialOnly(false);
    }
    if (prefs.autopayAppId) {
      showToast(`Preferred UPI app set to ${AUTOPAY_APPS[prefs.autopayAppId].label}`, 'success');
    } else if (prefs.billingMode) {
      showToast(
        prefs.billingMode === 'autopay'
          ? 'Renewal mode set to AutoPay'
          : 'Renewal mode set to Manual (no auto-debit)',
        'info'
      );
    } else if (prefs.preferredMethod) {
      const label =
        PAYMENT_METHOD_OPTIONS.find((m) => m.id === prefs.preferredMethod)?.label ||
        prefs.preferredMethod;
      showToast(`Preferred payment method: ${label}`, 'info');
    }
  };

  const handleToggleReminder = async (enabled: boolean) => {
    void Haptics.selectionAsync().catch(() => { });
    await toggleSubscriptionReminder(enabled);
    showToast(
      enabled
        ? 'Pre-renewal reminders enabled'
        : 'Pre-renewal reminders paused',
      'info'
    );
  };

  const handleCancelAutopay = async () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => { });
    await cancelSubscriptionAutopay();
    setConfirmingCancel(false);
    showToast(
      `AutoPay cancelled • Access remains until ${subscriptionSnapshot.endDateLabel}`,
      'info'
    );
    setActiveTab('timeline');
  };

  const handleResumeAutopay = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });
    await resumeSubscriptionAutopay();
    showToast('AutoPay resumed smoothly', 'success');
    setActiveTab('timeline');
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              paddingBottom: Math.max(insets.bottom + 14, 22),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          <View style={styles.headerRow}>
            <View>
              <Text style={[styles.sheetTitle, { color: theme.text }]}>
                Subscription & Plans
              </Text>
              <Text style={[styles.sheetSubtitle, { color: theme.textMuted }]}>
                {plan.name} • {billingMode === 'autopay' ? 'AutoPay' : 'Manual'} •{' '}
                {preferredMethod === 'upi' || preferredMethod === 'any'
                  ? autopayApp.label
                  : paymentMethodMeta.label}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close Subscription and Plans"
              style={[styles.closeBtn, { backgroundColor: theme.background }]}
            >
              <MaterialCommunityIcons name="close" size={20} color={theme.textMuted} />
            </Pressable>
          </View>

          {/* 3-Tab Segmented Switch */}
          <View style={[styles.tabsWrap, { backgroundColor: theme.background }]}>
            {(
              [
                { key: 'timeline' as SubscriptionSheetTab, label: 'Timeline' },
                { key: 'upgrade' as SubscriptionSheetTab, label: 'Upgrade Plans' },
                { key: 'billing' as SubscriptionSheetTab, label: 'Billing' },
              ]
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => handleSelectTab(tab.key)}
                  style={[
                    styles.tabBtn,
                    active && [styles.tabBtnActive, { backgroundColor: theme.primary }],
                  ]}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      { color: theme.textSecondary },
                      active && { color: '#FFFFFF' },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {activeTab === 'timeline' ? (
              <>
                {/* Hero Plan Status + Progress */}
                <View
                  style={[
                    styles.heroCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  <View style={styles.heroTopRow}>
                    <View style={[styles.statusPill, { backgroundColor: toneColors.bg }]}>
                      <View
                        style={[styles.statusDot, { backgroundColor: toneColors.fg }]}
                      />
                      <Text style={[styles.statusPillText, { color: toneColors.fg }]}>
                        {subscriptionSnapshot.statusLabel.toUpperCase()}
                      </Text>
                    </View>
                    <Text style={[styles.ratePillText, { color: theme.textSecondary }]}>
                      {plan.billingLabel}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.heroCountdown,
                      tabularNumsStyle,
                      { color: theme.text },
                    ]}
                  >
                    {subscriptionSnapshot.countdownHeadline}
                  </Text>
                  <Text style={[styles.heroNextLine, { color: theme.textSecondary }]}>
                    {subscriptionSnapshot.nextActionSummary}
                  </Text>

                  <View
                    style={[styles.progressTrack, { backgroundColor: theme.surfaceAlt }]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${progressPct}%`,
                          backgroundColor: toneColors.fg,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.dateFooterRow}>
                    <View>
                      <Text style={[styles.dateMicroLabel, { color: theme.textMuted }]}>
                        CYCLE START
                      </Text>
                      <Text style={[styles.dateMicroVal, { color: theme.text }]}>
                        {subscriptionSnapshot.startDateLabel}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'center' }}>
                      <Text style={[styles.dateMicroLabel, { color: theme.textMuted }]}>
                        PROGRESS
                      </Text>
                      <Text style={[styles.dateMicroVal, { color: toneColors.fg }]}>
                        {subscriptionSnapshot.elapsedLabel}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.dateMicroLabel, { color: theme.textMuted }]}>
                        {subscriptionSnapshot.status === 'expired'
                          ? 'ENDED ON'
                          : reconciledState.autoRenew
                            ? 'NEXT BILLING'
                            : 'ACCESS ENDS'}
                      </Text>
                      <Text style={[styles.dateMicroVal, { color: theme.text }]}>
                        {subscriptionSnapshot.endDateLabel}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* When to Upgrade Advisory Box */}
                <View
                  style={[
                    styles.whenUpgradeCard,
                    {
                      backgroundColor: theme.primaryLight,
                      borderColor: theme.primaryMuted,
                    },
                  ]}
                >
                  <View style={styles.whenUpgradeHead}>
                    <MaterialCommunityIcons
                      name={
                        upgradeWindow.urgency === 'best_plan'
                          ? 'crown-outline'
                          : 'calendar-clock-outline'
                      }
                      size={18}
                      color={theme.primaryAccent}
                    />
                    <Text
                      style={[
                        styles.whenUpgradeKicker,
                        { color: theme.primaryAccent },
                      ]}
                    >
                      WHEN TO UPGRADE • {upgradeWindow.badge.toUpperCase()}
                    </Text>
                  </View>
                  <Text style={[styles.whenUpgradeTitle, { color: theme.text }]}>
                    {upgradeWindow.title}
                  </Text>
                  <Text
                    style={[styles.whenUpgradeBody, { color: theme.textSecondary }]}
                  >
                    {upgradeWindow.advice}
                  </Text>
                  {!(plan.id === 'annual' && subscriptionSnapshot.status === 'active') ? (
                    <Pressable
                      onPress={() => handleSelectTab('upgrade')}
                      style={[styles.whenUpgradeBtn, { backgroundColor: theme.primary }]}
                    >
                      <Text style={styles.whenUpgradeBtnText}>
                        Compare Upgrade Plans (Save up to 38%)
                      </Text>
                      <MaterialCommunityIcons
                        name="arrow-right"
                        size={16}
                        color="#FFFFFF"
                      />
                    </Pressable>
                  ) : null}
                </View>

                {/* Blinkist/Headspace Vertical Milestone Timeline */}
                <Text style={[styles.sectionKicker, { color: theme.textMuted }]}>
                  SUBSCRIPTION MILESTONES
                </Text>
                <View
                  style={[
                    styles.timelineContainer,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  {milestones.map((item, index) => {
                    const isLast = index === milestones.length - 1;
                    const nodeColor =
                      item.state === 'done'
                        ? theme.success
                        : item.state === 'current'
                          ? theme.primaryAccent
                          : item.state === 'alert'
                            ? theme.danger
                            : theme.textMuted;

                    return (
                      <View key={item.id} style={styles.milestoneRow}>
                        {/* Vertical Rail + Node */}
                        <View style={styles.railCol}>
                          <View
                            style={[
                              styles.railTop,
                              {
                                backgroundColor:
                                  index === 0 ? 'transparent' : theme.border,
                              },
                            ]}
                          />
                          <View
                            style={[
                              styles.railNode,
                              item.state === 'done' && {
                                backgroundColor: theme.success,
                                borderColor: theme.success,
                              },
                              item.state === 'current' && {
                                backgroundColor: theme.primaryLight,
                                borderColor: theme.primaryAccent,
                                borderWidth: 2.5,
                              },
                              item.state === 'upcoming' && {
                                backgroundColor: theme.surface,
                                borderColor: theme.border,
                                borderWidth: 2,
                              },
                              item.state === 'alert' && {
                                backgroundColor: theme.danger,
                                borderColor: theme.danger,
                              },
                            ]}
                          >
                            {item.state === 'done' ? (
                              <MaterialCommunityIcons
                                name="check"
                                size={12}
                                color="#FFFFFF"
                              />
                            ) : item.state === 'alert' ? (
                              <MaterialCommunityIcons
                                name="exclamation"
                                size={13}
                                color="#FFFFFF"
                              />
                            ) : item.state === 'current' ? (
                              <View
                                style={[
                                  styles.railNodeInnerDot,
                                  { backgroundColor: theme.primaryAccent },
                                ]}
                              />
                            ) : null}
                          </View>
                          <View
                            style={[
                              styles.railBottom,
                              {
                                backgroundColor: isLast ? 'transparent' : theme.border,
                              },
                            ]}
                          />
                        </View>

                        {/* Milestone Content */}
                        <View
                          style={[
                            styles.milestoneContent,
                            !isLast && {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: theme.hairline,
                            },
                          ]}
                        >
                          <View style={styles.milestoneTopLine}>
                            <Text style={[styles.milestoneTag, { color: nodeColor }]}>
                              {item.tag}
                            </Text>
                            <Text
                              style={[
                                styles.milestoneDate,
                                tabularNumsStyle,
                                { color: theme.textMuted },
                              ]}
                            >
                              {item.dateLabel}
                            </Text>
                          </View>

                          <View style={styles.milestoneTitleRow}>
                            <Text
                              style={[
                                styles.milestoneTitle,
                                { color: theme.text, flex: 1 },
                              ]}
                            >
                              {item.title}
                            </Text>
                            {item.amountLabel ? (
                              <View
                                style={[
                                  styles.amountChip,
                                  { backgroundColor: theme.surfaceAlt },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.amountChipText,
                                    tabularNumsStyle,
                                    { color: theme.text },
                                  ]}
                                >
                                  {item.amountLabel}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <Text
                            style={[
                              styles.milestoneSub,
                              { color: theme.textSecondary },
                            ]}
                          >
                            {item.subtitle}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>

                {/* Pre-Renewal Reminder Toggle */}
                <View
                  style={[
                    styles.reminderCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <Text style={[styles.reminderTitle, { color: theme.text }]}>
                      Remind me before renewal
                    </Text>
                    <Text style={[styles.reminderSub, { color: theme.textMuted }]}>
                      Get an early heads-up before any AutoPay charge so you can upgrade or cancel
                    </Text>
                  </View>
                  <Switch
                    value={reconciledState.reminderEnabled}
                    onValueChange={(val) => void handleToggleReminder(val)}
                    trackColor={{ false: theme.border, true: theme.primaryMuted }}
                    thumbColor={
                      reconciledState.reminderEnabled ? theme.primaryAccent : '#FFFFFF'
                    }
                  />
                </View>
              </>
            ) : activeTab === 'upgrade' ? (
              <>
                <View
                  style={[
                    styles.infoStrip,
                    {
                      backgroundColor: theme.primaryLight,
                      borderColor: theme.primaryMuted,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="shield-check-outline"
                    size={17}
                    color={theme.primaryAccent}
                  />
                  <Text
                    style={[styles.infoStripText, { color: theme.primaryAccent }]}
                  >
                    {subscriptionSnapshot.status === 'trial'
                      ? 'Upgrade before your trial ends to skip the ₹79/mo debit and lock ₹49/mo Annual savings.'
                      : 'Unused balance from your current paid cycle is automatically deducted today when upgrading.'}
                  </Text>
                </View>

                {/* Plan Selection Cards */}
                <View style={styles.plansStack}>
                  {PLAN_DISPLAY_ORDER.map((planKey) => {
                    const option = SUBSCRIPTION_PLANS[planKey];
                    const selected = !authorizeTrialOnly && selectedPlanId === planKey;
                    const isCurrent =
                      subscriptionSnapshot.status !== 'expired' &&
                      reconciledState.planId === planKey;

                    return (
                      <Pressable
                        key={planKey}
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => { });
                          setAuthorizeTrialOnly(false);
                          setSelectedPlanId(planKey);
                        }}
                        style={[
                          styles.planCard,
                          {
                            backgroundColor: selected
                              ? theme.primaryLight
                              : theme.background,
                            borderColor: selected ? theme.primaryAccent : theme.hairline,
                            borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                          },
                        ]}
                      >
                        <View style={styles.planCardHeader}>
                          <View style={{ flex: 1 }}>
                            <View style={styles.planBadgeRow}>
                              <Text style={[styles.planCardName, { color: theme.text }]}>
                                {option.name}
                              </Text>
                              {isCurrent ? (
                                <View
                                  style={[
                                    styles.planTagChip,
                                    { backgroundColor: theme.successLight },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.planTagChipText,
                                      { color: theme.success },
                                    ]}
                                  >
                                    CURRENT
                                  </Text>
                                </View>
                              ) : option.badge ? (
                                <View
                                  style={[
                                    styles.planTagChip,
                                    { backgroundColor: theme.primary },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.planTagChipText,
                                      { color: '#FFFFFF' },
                                    ]}
                                  >
                                    {option.badge}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            <Text
                              style={[
                                styles.planCardEffective,
                                tabularNumsStyle,
                                { color: theme.textSecondary },
                              ]}
                            >
                              ₹{option.effectiveMonthlyPrice}/mo effective •{' '}
                              {option.billingLabel}
                            </Text>
                          </View>

                          <View style={styles.planPriceRight}>
                            <Text
                              style={[
                                styles.planPriceBig,
                                tabularNumsStyle,
                                { color: theme.text },
                              ]}
                            >
                              ₹{option.price}
                            </Text>
                            <MaterialCommunityIcons
                              name={
                                selected
                                  ? 'radiobox-marked'
                                  : 'radiobox-blank'
                              }
                              size={20}
                              color={
                                selected ? theme.primaryAccent : theme.textMuted
                              }
                            />
                          </View>
                        </View>

                        <View style={styles.featureList}>
                          {option.features.map((feat) => (
                            <View key={feat} style={styles.featureLine}>
                              <MaterialCommunityIcons
                                name="check-circle-outline"
                                size={14}
                                color={selected ? theme.primaryAccent : theme.success}
                              />
                              <Text
                                style={[
                                  styles.featureLineText,
                                  { color: theme.textSecondary },
                                ]}
                              >
                                {feat}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Payment & AutoPay Preferences */}
                <BillingPreferencesEditor
                  theme={theme}
                  billingMode={billingMode}
                  preferredMethod={preferredMethod}
                  autopayAppId={reconciledState.autopayAppId}
                  onUpdate={(prefs) => void handleUpdatePrefs(prefs)}
                />

                {subscriptionSnapshot.status === 'trial' &&
                  billingMode === 'autopay' &&
                  mandateStatus === 'pending' ? (
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => { });
                      setAuthorizeTrialOnly((prev) => !prev);
                    }}
                    style={[
                      styles.trialMandateRow,
                      {
                        backgroundColor: authorizeTrialOnly
                          ? theme.primaryLight
                          : theme.background,
                        borderColor: authorizeTrialOnly
                          ? theme.primaryAccent
                          : theme.hairline,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={
                        authorizeTrialOnly
                          ? 'checkbox-marked'
                          : 'checkbox-blank-outline'
                      }
                      size={20}
                      color={
                        authorizeTrialOnly ? theme.primaryAccent : theme.textMuted
                      }
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.trialMandateTitle, { color: theme.text }]}>
                        Authorize ₹0 Trial AutoPay Now
                      </Text>
                      <Text
                        style={[styles.trialMandateSub, { color: theme.textMuted }]}
                      >
                        Verify UPI / Card mandate today with ₹0 debit (continues ₹79/mo after trial)
                      </Text>
                    </View>
                  </Pressable>
                ) : null}

                {/* Zero-Math Proration & Checkout Summary */}
                <View
                  style={[
                    styles.checkoutCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  <Text style={[styles.sectionKicker, { color: theme.textMuted, marginTop: 0 }]}>
                    RAZORPAY CHECKOUT SUMMARY
                  </Text>

                  <View style={styles.checkoutRow}>
                    <Text style={[styles.checkoutLabel, { color: theme.textSecondary }]}>
                      {isTrialAuthorizeAction
                        ? '1-Day Trial AutoPay (Monthly ₹79 after trial)'
                        : `${upgradePreview.targetPlan.name} (${upgradePreview.targetPlan.durationDays} days)`}
                    </Text>
                    <Text
                      style={[
                        styles.checkoutValue,
                        tabularNumsStyle,
                        { color: theme.text },
                      ]}
                    >
                      ₹{isTrialAuthorizeAction ? 0 : upgradePreview.basePrice}
                    </Text>
                  </View>

                  {!isTrialAuthorizeAction &&
                    billingMode === 'manual' &&
                    upgradePreview.prorationCredit > 0 ? (
                    <View style={styles.checkoutRow}>
                      <Text style={[styles.checkoutLabel, { color: theme.success }]}>
                        Unused active plan credit
                      </Text>
                      <Text
                        style={[
                          styles.checkoutValue,
                          tabularNumsStyle,
                          { color: theme.success },
                        ]}
                      >
                        -₹{upgradePreview.prorationCredit}
                      </Text>
                    </View>
                  ) : null}

                  <View
                    style={[
                      styles.checkoutDivider,
                      { backgroundColor: theme.hairline },
                    ]}
                  />

                  <View style={styles.checkoutRow}>
                    <Text style={[styles.checkoutTotalLabel, { color: theme.text }]}>
                      Payable today
                    </Text>
                    <Text
                      style={[
                        styles.checkoutTotalValue,
                        tabularNumsStyle,
                        { color: theme.primaryAccent },
                      ]}
                    >
                      ₹
                      {isTrialAuthorizeAction
                        ? 0
                        : billingMode === 'manual'
                          ? upgradePreview.payableToday
                          : upgradePreview.basePrice}
                    </Text>
                  </View>

                  <Text style={[styles.checkoutMeta, { color: theme.textMuted }]}>
                    {billingMode === 'autopay' ? 'AutoPay Mandate' : 'One-Time Payment'} •{' '}
                    {paymentMethodMeta.label}
                    {preferredMethod === 'upi' || preferredMethod === 'any'
                      ? ` (${autopayApp.label})`
                      : ''}{' '}
                    • Razorpay Secure
                  </Text>
                </View>

                {!razorpayNativeAvailable ? (
                  <View
                    style={[
                      styles.infoStrip,
                      {
                        backgroundColor: theme.warningLight,
                        borderColor: 'transparent',
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="cellphone-cog"
                      size={17}
                      color={theme.warning}
                    />
                    <Text style={[styles.infoStripText, { color: theme.warning }]}>
                      Razorpay native checkout opens in the Android/iOS app build (not Expo Go or Web). Your payment preferences above still save automatically.
                    </Text>
                  </View>
                ) : null}

                {checkoutError ? (
                  <View
                    style={[
                      styles.infoStrip,
                      {
                        backgroundColor: theme.dangerLight,
                        borderColor: 'transparent',
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="alert-circle-outline"
                      size={17}
                      color={theme.danger}
                    />
                    <Text style={[styles.infoStripText, { color: theme.danger }]}>
                      {checkoutError}
                    </Text>
                  </View>
                ) : null}

                <Pressable
                  onPress={() => void handleConfirmUpgrade()}
                  disabled={
                    submittingUpgrade ||
                    (!isTrialAuthorizeAction && upgradePreview.isCurrentPlan)
                  }
                  style={({ pressed }) => [
                    styles.upgradeSubmitBtn,
                    {
                      backgroundColor:
                        !isTrialAuthorizeAction && upgradePreview.isCurrentPlan
                          ? theme.surfaceAlt
                          : theme.primary,
                    },
                    pressed &&
                    (isTrialAuthorizeAction || !upgradePreview.isCurrentPlan) && {
                      opacity: 0.9,
                    },
                  ]}
                >
                  {submittingUpgrade ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text
                      style={[
                        styles.upgradeSubmitText,
                        !isTrialAuthorizeAction &&
                        upgradePreview.isCurrentPlan && {
                          color: theme.textMuted,
                        },
                      ]}
                    >
                      {isTrialAuthorizeAction
                        ? 'Authorize ₹0 Trial AutoPay • Razorpay'
                        : upgradePreview.isCurrentPlan
                          ? 'Current Active Plan'
                          : billingMode === 'autopay'
                            ? `Start ${upgradePreview.targetPlan.shortName} AutoPay • ₹${upgradePreview.basePrice}`
                            : `Pay ₹${upgradePreview.payableToday} Once • ${upgradePreview.targetPlan.shortName}`}
                    </Text>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                {/* Mandate Status Overview */}
                <Text style={[styles.sectionKicker, { color: theme.textMuted, marginTop: 2 }]}>
                  RAZORPAY MANDATE STATUS
                </Text>
                <View
                  style={[
                    styles.billingCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  <View style={styles.mandateStatusRow}>
                    <Text style={[styles.billingCardTitle, { color: theme.text }]}>
                      {formatMandateLabel(mandateStatus, billingMode)}
                    </Text>
                    <View
                      style={[
                        styles.mandatePill,
                        {
                          backgroundColor:
                            mandateStatus === 'active' || mandateStatus === 'authenticated'
                              ? theme.successLight
                              : mandateStatus === 'halted'
                                ? theme.dangerLight
                                : theme.primaryLight,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.mandatePillText,
                          {
                            color:
                              mandateStatus === 'active' || mandateStatus === 'authenticated'
                                ? theme.success
                                : mandateStatus === 'halted'
                                  ? theme.danger
                                  : theme.primaryAccent,
                          },
                        ]}
                      >
                        {mandateStatus.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={[
                      styles.billingCardSub,
                      { color: theme.textSecondary, marginTop: 4 },
                    ]}
                  >
                    {reconciledState.gatewaySubscriptionId
                      ? `Mandate Ref: ${reconciledState.gatewaySubscriptionId} • Cap ₹${reconciledState.maxAmount || plan.price || 79}/cycle`
                      : billingMode === 'autopay'
                        ? 'Authorize your ₹0 mandate in Upgrade Plans to activate automatic UPI/Card renewals.'
                        : 'Manual payment mode active — no automatic debits are scheduled.'}
                  </Text>
                  {mandateStatus === 'pending' && billingMode === 'autopay' ? (
                    <Pressable
                      onPress={() => {
                        setAuthorizeTrialOnly(subscriptionSnapshot.status === 'trial');
                        handleSelectTab('upgrade');
                      }}
                      style={[
                        styles.resumeBtn,
                        { backgroundColor: theme.primary, marginTop: 10 },
                      ]}
                    >
                      <Text style={styles.resumeBtnText}>
                        Authorize AutoPay via Razorpay
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {/* User Payment & AutoPay Preferences */}
                <BillingPreferencesEditor
                  theme={theme}
                  billingMode={billingMode}
                  preferredMethod={preferredMethod}
                  autopayAppId={reconciledState.autopayAppId}
                  onUpdate={(prefs) => void handleUpdatePrefs(prefs)}
                />

                {/* Billing & Mandate History */}
                <Text style={[styles.sectionKicker, { color: theme.textMuted }]}>
                  BILLING & MANDATE HISTORY
                </Text>
                <View
                  style={[
                    styles.billingCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  {reconciledState.invoices.length === 0 ? (
                    <Text style={[styles.billingCardSub, { color: theme.textMuted }]}>
                      No billing activity recorded yet.
                    </Text>
                  ) : (
                    reconciledState.invoices.map((inv, idx) => {
                      const isLast = idx === reconciledState.invoices.length - 1;
                      return (
                        <View
                          key={inv.id}
                          style={[
                            styles.invoiceRow,
                            !isLast && {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: theme.hairline,
                            },
                          ]}
                        >
                          <View style={{ flex: 1, marginRight: 10 }}>
                            <Text style={[styles.invoiceTitle, { color: theme.text }]}>
                              {inv.title}
                            </Text>
                            <Text style={[styles.invoiceMeta, { color: theme.textMuted }]}>
                              {formatShortDate(inv.date)} • {inv.paymentMethod}
                              {inv.creditApplied ? ` • Credit ₹${inv.creditApplied}` : ''}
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
                            <View
                              style={[
                                styles.invoiceBadge,
                                {
                                  backgroundColor:
                                    inv.status === 'TRIAL'
                                      ? theme.primaryLight
                                      : theme.successLight,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.invoiceBadgeText,
                                  {
                                    color:
                                      inv.status === 'TRIAL'
                                        ? theme.primaryAccent
                                        : theme.success,
                                  },
                                ]}
                              >
                                {inv.status}
                              </Text>
                            </View>
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>

                {/* Honest AutoPay Control */}
                <Text style={[styles.sectionKicker, { color: theme.textMuted }]}>
                  AUTOPAY CONTROL
                </Text>
                <View
                  style={[
                    styles.billingCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  {subscriptionSnapshot.status === 'expired' ? (
                    <>
                      <Text style={[styles.billingCardTitle, { color: theme.text }]}>
                        Plan expired on {subscriptionSnapshot.endDateLabel}
                      </Text>
                      <Text
                        style={[
                          styles.billingCardSub,
                          { color: theme.textSecondary, marginTop: 3 },
                        ]}
                      >
                        Choose Monthly, Quarterly, or Annual to resume voice alerts immediately.
                      </Text>
                      <Pressable
                        onPress={() => handleSelectTab('upgrade')}
                        style={[
                          styles.resumeBtn,
                          { backgroundColor: theme.primary, marginTop: 12 },
                        ]}
                      >
                        <Text style={styles.resumeBtnText}>View Upgrade Plans</Text>
                      </Pressable>
                    </>
                  ) : !reconciledState.autoRenew ? (
                    <>
                      <Text style={[styles.billingCardTitle, { color: theme.text }]}>
                        AutoPay is paused
                      </Text>
                      <Text
                        style={[
                          styles.billingCardSub,
                          { color: theme.textSecondary, marginTop: 3 },
                        ]}
                      >
                        You keep full access until {subscriptionSnapshot.endDateLabel}. No further auto-debits will run.
                      </Text>
                      <Pressable
                        onPress={() => void handleResumeAutopay()}
                        style={[
                          styles.resumeBtn,
                          { backgroundColor: theme.primary, marginTop: 12 },
                        ]}
                      >
                        <Text style={styles.resumeBtnText}>Resume AutoPay</Text>
                      </Pressable>
                    </>
                  ) : confirmingCancel ? (
                    <>
                      <Text style={[styles.billingCardTitle, { color: theme.danger }]}>
                        Cancel AutoPay renewal?
                      </Text>
                      <Text
                        style={[
                          styles.billingCardSub,
                          { color: theme.textSecondary, marginTop: 4 },
                        ]}
                      >
                        You will keep full Soundbox access until{' '}
                        {subscriptionSnapshot.endDateLabel}. No{' '}
                        {plan.id === 'trial' ? '₹79' : `₹${plan.price}`} charge will be debited after that.
                      </Text>
                      <View style={styles.cancelConfirmBtns}>
                        <Pressable
                          onPress={() => handleSelectTab('upgrade')}
                          style={[
                            styles.keepPlanBtn,
                            { backgroundColor: theme.primaryLight },
                          ]}
                        >
                          <Text
                            style={[
                              styles.keepPlanBtnText,
                              { color: theme.primaryAccent },
                            ]}
                          >
                            Switch to ₹49/mo
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => void handleCancelAutopay()}
                          style={[
                            styles.confirmCancelBtn,
                            { backgroundColor: theme.dangerLight },
                          ]}
                        >
                          <Text
                            style={[
                              styles.confirmCancelBtnText,
                              { color: theme.danger },
                            ]}
                          >
                            Confirm Cancel
                          </Text>
                        </Pressable>
                      </View>
                      <Pressable
                        onPress={() => setConfirmingCancel(false)}
                        style={{ alignSelf: 'center', marginTop: 10 }}
                      >
                        <Text
                          style={[
                            styles.keepCurrentLink,
                            { color: theme.textSecondary },
                          ]}
                        >
                          Keep Current Plan
                        </Text>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Text style={[styles.billingCardTitle, { color: theme.text }]}>
                        Cancel anytime in one tap
                      </Text>
                      <Text
                        style={[
                          styles.billingCardSub,
                          { color: theme.textSecondary, marginTop: 3 },
                        ]}
                      >
                        Stop future {autopayApp.label} auto-debits while keeping access until{' '}
                        {subscriptionSnapshot.endDateLabel}.
                      </Text>
                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => { });
                          setConfirmingCancel(true);
                        }}
                        style={[
                          styles.cancelInitBtn,
                          { backgroundColor: theme.dangerLight, marginTop: 12 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.cancelInitBtnText,
                            { color: theme.danger },
                          ]}
                        >
                          Pause / Cancel AutoPay
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function formatMandateLabel(
  mandateStatus: string,
  billingMode: SubscriptionBillingMode
): string {
  if (billingMode === 'manual') return 'Manual One-Time Payment Mode';
  switch (mandateStatus) {
    case 'authenticated':
      return 'Trial AutoPay Authorized';
    case 'active':
      return 'Razorpay AutoPay Active';
    case 'paused':
      return 'AutoPay Paused';
    case 'cancelled':
      return 'AutoPay Cancelled';
    case 'halted':
      return 'AutoPay Action Needed';
    default:
      return 'AutoPay Pending Setup';
  }
}

function BillingPreferencesEditor({
  theme,
  billingMode,
  preferredMethod,
  autopayAppId,
  onUpdate,
}: {
  theme: ThemePalette;
  billingMode: SubscriptionBillingMode;
  preferredMethod: PaymentMethodPreference;
  autopayAppId: UpiAutopayAppId;
  onUpdate: (prefs: {
    billingMode?: SubscriptionBillingMode;
    preferredMethod?: PaymentMethodPreference;
    autopayAppId?: UpiAutopayAppId;
  }) => void;
}) {
  return (
    <View
      style={[
        styles.billingCard,
        {
          backgroundColor: theme.background,
          borderColor: theme.hairline,
        },
      ]}
    >
      <Text style={[styles.sectionKicker, { color: theme.textMuted, marginTop: 0 }]}>
        PAYMENT & AUTOPAY PREFERENCE
      </Text>

      <View style={styles.prefModeRow}>
        {(
          [
            {
              mode: 'autopay' as SubscriptionBillingMode,
              title: 'AutoPay Mandate',
              sub: 'Automatic renewal',
            },
            {
              mode: 'manual' as SubscriptionBillingMode,
              title: 'Manual Pay',
              sub: 'No auto-debit',
            },
          ]
        ).map((item) => {
          const active = billingMode === item.mode;
          return (
            <Pressable
              key={item.mode}
              onPress={() => onUpdate({ billingMode: item.mode })}
              style={[
                styles.prefModePill,
                {
                  backgroundColor: active ? theme.primaryLight : theme.surface,
                  borderColor: active ? theme.primaryAccent : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.prefModeTitle,
                  { color: active ? theme.primaryAccent : theme.text },
                ]}
              >
                {item.title}
              </Text>
              <Text style={[styles.prefModeSub, { color: theme.textMuted }]}>
                {item.sub}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.prefSubLabel, { color: theme.textMuted }]}>
        Preferred Payment Method (Razorpay accepts all methods)
      </Text>
      <View style={styles.autopayChipsWrap}>
        {PAYMENT_METHOD_OPTIONS.map((m) => {
          const active = preferredMethod === m.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => onUpdate({ preferredMethod: m.id })}
              style={[
                styles.autopayChip,
                {
                  backgroundColor: active ? theme.primaryLight : theme.surface,
                  borderColor: active ? theme.primaryAccent : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.autopayChipText,
                  { color: active ? theme.primaryAccent : theme.text },
                ]}
              >
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {preferredMethod === 'any' || preferredMethod === 'upi' ? (
        <>
          <Text style={[styles.prefSubLabel, { color: theme.textMuted, marginTop: 10 }]}>
            Preferred UPI App
          </Text>
          <View style={styles.autopayChipsWrap}>
            {AUTOPAY_APP_ORDER.map((appId) => {
              const appMeta = AUTOPAY_APPS[appId];
              const active = autopayAppId === appId;
              return (
                <Pressable
                  key={appId}
                  onPress={() => onUpdate({ autopayAppId: appId })}
                  style={[
                    styles.autopayChip,
                    {
                      backgroundColor: active ? theme.primaryLight : theme.surface,
                      borderColor: active ? theme.primaryAccent : theme.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.autopayDot,
                      { backgroundColor: appMeta.accentColor },
                    ]}
                  />
                  <Text
                    style={[
                      styles.autopayChipText,
                      { color: active ? theme.primaryAccent : theme.text },
                    ]}
                  >
                    {appMeta.label}
                  </Text>
                  {active ? (
                    <MaterialCommunityIcons
                      name="check-circle"
                      size={15}
                      color={theme.primaryAccent}
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

function getSubscriptionToneColors(
  theme: ThemePalette,
  tone: SubscriptionTimelineSnapshot['statusTone']
) {
  switch (tone) {
    case 'success':
      return { bg: theme.successLight, fg: theme.success };
    case 'warning':
      return { bg: theme.warningLight, fg: theme.warning };
    case 'danger':
      return { bg: theme.dangerLight, fg: theme.danger };
    default:
      return { bg: theme.primaryLight, fg: theme.primaryAccent };
  }
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.54)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: '90%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    opacity: 0.65,
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 19,
    fontFamily: FontFamily.extraBold,
  },
  sheetSubtitle: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsWrap: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    gap: 4,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  tabBtnActive: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  tabBtnText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  scrollContent: {
    paddingBottom: 14,
  },
  heroCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 15,
    marginBottom: 12,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillText: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.4,
  },
  ratePillText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  heroCountdown: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
  },
  heroNextLine: {
    fontSize: 12.5,
    fontFamily: FontFamily.medium,
    marginTop: 3,
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 12,
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  dateFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    gap: 8,
  },
  dateMicroLabel: {
    fontSize: 9.5,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.5,
  },
  dateMicroVal: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    marginTop: 2,
  },
  whenUpgradeCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  whenUpgradeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  whenUpgradeKicker: {
    fontSize: 10.5,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.5,
  },
  whenUpgradeTitle: {
    fontSize: 15,
    fontFamily: FontFamily.extraBold,
  },
  whenUpgradeBody: {
    fontSize: 12.5,
    fontFamily: FontFamily.regular,
    lineHeight: 18,
    marginTop: 4,
  },
  whenUpgradeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 12,
  },
  whenUpgradeBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  sectionKicker: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.7,
    marginTop: 6,
    marginBottom: 8,
  },
  timelineContainer: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginBottom: 12,
  },
  milestoneRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  railCol: {
    width: 26,
    alignItems: 'center',
    marginRight: 10,
  },
  railTop: {
    width: 2,
    height: 16,
  },
  railNode: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railNodeInnerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  railBottom: {
    width: 2,
    flex: 1,
  },
  milestoneContent: {
    flex: 1,
    paddingVertical: 13,
  },
  milestoneTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 2,
  },
  milestoneTag: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.5,
  },
  milestoneDate: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
  },
  milestoneTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  milestoneTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  amountChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  amountChipText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  milestoneSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    lineHeight: 17,
    marginTop: 3,
  },
  reminderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  reminderTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  reminderSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    lineHeight: 16,
    marginTop: 2,
  },
  infoStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  infoStripText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    lineHeight: 17,
  },
  plansStack: {
    gap: 10,
    marginBottom: 14,
  },
  planCard: {
    borderRadius: 18,
    padding: 14,
  },
  planCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  planBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  planCardName: {
    fontSize: 15.5,
    fontFamily: FontFamily.extraBold,
  },
  planTagChip: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  planTagChipText: {
    fontSize: 9.5,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.4,
  },
  planCardEffective: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 3,
  },
  planPriceRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  planPriceBig: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
  },
  featureList: {
    marginTop: 10,
    gap: 5,
  },
  featureLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  featureLineText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
  checkoutCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    marginBottom: 12,
  },
  checkoutRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  checkoutLabel: {
    fontSize: 12.5,
    fontFamily: FontFamily.medium,
  },
  checkoutValue: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  checkoutDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  checkoutTotalLabel: {
    fontSize: 14,
    fontFamily: FontFamily.extraBold,
  },
  checkoutTotalValue: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
  },
  checkoutMeta: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    marginTop: 4,
  },
  upgradeSubmitBtn: {
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upgradeSubmitText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: FontFamily.extraBold,
  },
  billingCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    marginBottom: 12,
  },
  billingCardTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  billingCardSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    lineHeight: 17,
  },
  autopayChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  autopayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
  },
  autopayDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  autopayChipText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  invoiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  invoiceTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  invoiceMeta: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  invoiceAmt: {
    fontSize: 14,
    fontFamily: FontFamily.extraBold,
  },
  invoiceBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    marginTop: 3,
  },
  invoiceBadgeText: {
    fontSize: 9.5,
    fontFamily: FontFamily.extraBold,
  },
  resumeBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  resumeBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
  cancelInitBtn: {
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  cancelInitBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  cancelConfirmBtns: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  keepPlanBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  keepPlanBtnText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  confirmCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  confirmCancelBtnText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  keepCurrentLink: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  mandateStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mandatePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  mandatePillText: {
    fontSize: 9.5,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.4,
  },
  prefModeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  prefModePill: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  prefModeTitle: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  prefModeSub: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    marginTop: 1,
  },
  prefSubLabel: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
    marginBottom: 2,
  },
  trialMandateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  trialMandateTitle: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
  trialMandateSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
});
