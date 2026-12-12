import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FontFamily,
  LightColors,
  cardShadowStyle,
  tabularNumsStyle,
} from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { soundboxAudio } from '@/src/services/soundboxAudio';
import {
  RazorpayCancelledError,
  RazorpayUnavailableError,
} from '@/src/services/razorpayCheckout';
import {
  UpiAutopayAppId,
  VoiceLanguageCode,
} from '@/src/types/soundbox';
import { SUBSCRIPTION_PLANS } from '@/src/utils/subscription';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';

const FEATURE_HIGHLIGHTS: Array<{
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  line1: string;
  line2: string;
}> = [
    { icon: 'bell-badge-outline', line1: 'Instant', line2: 'UPI Alerts' },
    { icon: 'cellphone-check', line1: 'No Hardware', line2: 'Needed' },
    { icon: 'card-account-details-outline', line1: 'No KYC', line2: 'Required' },
    { icon: 'account-voice', line1: 'Alerts in Your', line2: 'Language' },
  ];

const UPI_APP_PACKAGES: Record<string, string> = {
  gpay: 'com.google.android.apps.nbu.paisa.user',
  phonepe: 'com.phonepe.app',
  paytm: 'net.one97.paytm',
  bhim: 'in.org.npci.upiapp',
};

const UpiAppIcon: React.FC<{
  id: string;
  size?: number;
  systemIconUri?: string;
}> = ({ id, size = 20, systemIconUri }) => {
  if (systemIconUri) {
    return (
      <Image
        source={{ uri: systemIconUri }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        resizeMode="cover"
      />
    );
  }
  switch (id) {
    case 'gpay':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx="12" cy="12" r="11" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="1" />
          <Path
            d="M17.64 12.2c0-.4-.04-.8-.1-1.18H12v2.24h3.16a2.7 2.7 0 0 1-1.17 1.77v1.47h1.9c1.11-1.02 1.75-2.53 1.75-4.3z"
            fill="#4285F4"
          />
          <Path
            d="M12 18c1.59 0 2.92-.53 3.89-1.43l-1.9-1.47c-.53.35-1.2.56-1.99.56-1.53 0-2.83-1.03-3.29-2.42H6.75v1.52A5.99 5.99 0 0 0 12 18z"
            fill="#34A853"
          />
          <Path
            d="M8.71 13.24a3.6 3.6 0 0 1 0-2.48V9.24H6.75a6 6 0 0 0 0 5.52l1.96-1.52z"
            fill="#FBBC05"
          />
          <Path
            d="M12 8.34c.86 0 1.64.3 2.25.88l1.69-1.69C14.91 6.57 13.59 6 12 6a5.99 5.99 0 0 0-5.25 3.24l1.96 1.52c.46-1.39 1.76-2.42 3.29-2.42z"
            fill="#EA4335"
          />
        </Svg>
      );
    case 'phonepe':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx="12" cy="12" r="11" fill="#5F259F" />
          <SvgText
            x="12"
            y="16"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="12"
            fontWeight="bold"
          >
            पे
          </SvgText>
        </Svg>
      );
    case 'paytm':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx="12" cy="12" r="11" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="1" />
          <SvgText
            x="7.6"
            y="14.5"
            textAnchor="middle"
            fill="#002970"
            fontSize="7.5"
            fontWeight="bold"
          >
            Pay
          </SvgText>
          <SvgText
            x="16.4"
            y="14.5"
            textAnchor="middle"
            fill="#00BAF2"
            fontSize="7.5"
            fontWeight="bold"
          >
            tm
          </SvgText>
        </Svg>
      );
    case 'bhim':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx="12" cy="12" r="11" fill="#FFFFFF" stroke="#E5E7EB" strokeWidth="1" />
          <G>
            <Path d="M8.5 6.5l5.5 5.5-5.5 5.5V6.5z" fill="#F97316" />
            <Path d="M11.5 6.5l5.5 5.5-5.5 5.5v-3l2.5-2.5-2.5-2.5v-3z" fill="#16A34A" />
          </G>
        </Svg>
      );
    default:
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx="12" cy="12" r="11" fill="#0E9F6E" />
          <SvgText
            x="12"
            y="16"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="12"
            fontWeight="bold"
          >
            ₹
          </SvgText>
        </Svg>
      );
  }
};

const SUPPORTED_UPI_CHIPS: Array<{
  id: string;
  label: string;
  badgeText: string;
  badgeColor: string;
}> = [
    { id: 'gpay', label: 'GPay', badgeText: 'G', badgeColor: '#1A73E8' },
    { id: 'phonepe', label: 'PhonePe', badgeText: 'पे', badgeColor: '#5F259F' },
    { id: 'paytm', label: 'Paytm', badgeText: 'P', badgeColor: '#00BAF2' },
    { id: 'bhim', label: 'BHIM', badgeText: 'B', badgeColor: '#F97316' },
  ];

const PAY_VIA_OPTIONS: Array<{
  id: UpiAutopayAppId;
  label: string;
  subtitle: string;
  accentColor: string;
  badgeText: string;
}> = [
    {
      id: 'paytm',
      label: 'Paytm',
      subtitle: 'Instant UPI AutoPay mandate',
      accentColor: '#00BAF2',
      badgeText: 'P',
    },
    {
      id: 'phonepe',
      label: 'PhonePe',
      subtitle: 'Recommended UPI AutoPay app',
      accentColor: '#5F259F',
      badgeText: 'पे',
    },
    {
      id: 'gpay',
      label: 'GPay',
      subtitle: 'Google Pay UPI AutoPay',
      accentColor: '#1A73E8',
      badgeText: 'G',
    },
    {
      id: 'upi',
      label: 'Any UPI App',
      subtitle: 'BHIM, Amazon Pay, Cred & others',
      accentColor: '#0E9F6E',
      badgeText: '₹',
    },
  ];

const PREONBOARDING_FAQS = [
  {
    q: 'How does the ₹0 Free Trial work?',
    a: 'You start at ₹0 today with zero setup charges. After your trial ends, plans continue at ₹79/month and can be cancelled anytime in one tap.',
  },
  {
    q: 'Do I need any physical soundbox hardware?',
    a: 'No hardware required. Your Android phone acts as an instant pocket soundbox and announces received UPI payments clearly at counter volume.',
  },
  {
    q: 'Is KYC or bank login password needed?',
    a: 'No KYC or bank credentials are asked. BOL PAISA listens only to incoming UPI payment notifications locally on your phone after you grant permission.',
  },
  {
    q: 'Can my shop cashiers also hear alerts?',
    a: 'Yes. Once your admin account is set up, you get a dedicated shop pairing code so cashiers at any counter hear payments in real time.',
  },
  {
    q: 'Which UPI apps and languages are supported?',
    a: 'Works with PhonePe, GPay, Paytm, BHIM, Amazon Pay and 30+ UPI apps across 8 Indian languages including Hindi, English, Marathi, Tamil, Telugu, Kannada, Bengali, and Gujarati.',
  },
];

export interface PreOnboardingScreenProps {
  mode?: 'trial' | 'paywall';
  onContinue?: () => void;
  onRequireSignIn?: () => void;
}

const PAYWALL_PLAN_ORDER: Array<'monthly' | 'quarterly' | 'annual'> = [
  'monthly',
  'quarterly',
  'annual',
];

export function PreOnboardingScreen({
  mode = 'trial',
  onContinue,
  onRequireSignIn,
}: PreOnboardingScreenProps = {}) {
  const insets = useSafeAreaInsets();
  const {
    isSignedIn,
    merchant,
    settings,
    isSpeaking,
    subscriptionSnapshot,
    updateSettings,
    startTrialSubscription,
    checkoutWithRazorpay,
    refreshFromServer,
    signOut,
    showToast,
  } = useSoundbox();

  const isPaywall = mode === 'paywall';
  const [selectedLang, setSelectedLang] = useState<VoiceLanguageCode>(
    settings.language || 'en-IN'
  );
  const [selectedPayAppId, setSelectedPayAppId] = useState<UpiAutopayAppId>(
    subscriptionSnapshot.autopayApp.id || 'paytm'
  );
  const [paywallPlanId, setPaywallPlanId] = useState<'monthly' | 'quarterly' | 'annual'>(
    'monthly'
  );
  const [submittingPaywall, setSubmittingPaywall] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [paywallError, setPaywallError] = useState<string | null>(null);
  const [systemAppIcons, setSystemAppIcons] = useState<Record<string, string>>({});

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const mod = NativeModules.UpiNotificationModule;
    if (!mod?.getInstalledAppIcons) return;
    let cancelled = false;
    mod
      .getInstalledAppIcons(Object.values(UPI_APP_PACKAGES))
      .then((icons: Record<string, string>) => {
        if (!cancelled && icons && typeof icons === 'object') {
          setSystemAppIcons(icons);
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, []);
  const [faqModalVisible, setFaqModalVisible] = useState(false);
  const [langModalVisible, setLangModalVisible] = useState(false);
  const [payViaModalVisible, setPayViaModalVisible] = useState(false);
  const [expandedFaqIdx, setExpandedFaqIdx] = useState<number>(0);

  useEffect(() => {
    setSelectedLang(settings.language || 'en-IN');
  }, [settings.language]);

  const selectedLangOption = useMemo(
    () =>
      VOICE_LANGUAGES.find((item) => item.code === selectedLang) || VOICE_LANGUAGES[0],
    [selectedLang]
  );

  const selectedPayOption = useMemo(
    () =>
      PAY_VIA_OPTIONS.find((item) => item.id === selectedPayAppId) || PAY_VIA_OPTIONS[0],
    [selectedPayAppId]
  );

  const handleSelectLanguage = (code: VoiceLanguageCode) => {
    setSelectedLang(code);
    setLangModalVisible(false);
    void Haptics.selectionAsync().catch(() => { });
    void updateSettings({ language: code });
  };

  const handlePlaySample = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });
    if (isSpeaking) {
      soundboxAudio.stopAll();
      return;
    }
    void updateSettings({ language: selectedLang });
    soundboxAudio.announceTransaction(
      {
        amount: 500,
        appName: 'UPI',
        payerName: 'Customer',
      },
      {
        ...settings,
        language: selectedLang,
        playChime: true,
        announceAppName: false,
        announcePayerName: false,
      },
      true
    );
  };

  const activePaywallPlan = SUBSCRIPTION_PLANS[paywallPlanId] || SUBSCRIPTION_PLANS.monthly;

  const handleStartTrial = async () => {
    soundboxAudio.stopAll();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => { });
    await startTrialSubscription(selectedPayAppId);
    await updateSettings({
      language: selectedLang,
      hasSeenPreOnboarding: true,
    });
    onContinue?.();
  };

  const handlePayAndResume = async () => {
    if (submittingPaywall || checkingPayment) return;
    soundboxAudio.stopAll();
    setPaywallError(null);

    if (!isSignedIn) {
      onRequireSignIn?.();
      return;
    }

    if (settings.deviceRole === 'cashier') {
      await handleCheckPaymentStatus();
      return;
    }

    setSubmittingPaywall(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => { });
    try {
      const res = await checkoutWithRazorpay({
        planId: paywallPlanId,
        billingMode: 'autopay',
        preferredMethod: 'any',
        autopayAppId: selectedPayAppId,
        startWithTrial: false,
        applyProration: false,
      });
      await updateSettings({
        language: selectedLang,
        hasSeenPreOnboarding: true,
        hasCompletedOnboarding: true,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => { });
      showToast(
        `${activePaywallPlan.name} activated (₹${res.amountPaid})! App resumed.`,
        'success'
      );
      onContinue?.();
    } catch (err: any) {
      if (err instanceof RazorpayCancelledError) {
        setPaywallError('Payment cancelled. Complete subscription payment to resume app access.');
        showToast('Payment cancelled — subscription still expired', 'info');
      } else if (err instanceof RazorpayUnavailableError) {
        setPaywallError(err.message);
        showToast('Build Android APK to open Razorpay Checkout', 'error');
      } else {
        const msg = err?.message || 'Payment could not be completed. Please try again.';
        setPaywallError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setSubmittingPaywall(false);
    }
  };

  const handleCheckPaymentStatus = async () => {
    if (checkingPayment || submittingPaywall) return;
    setCheckingPayment(true);
    setPaywallError(null);
    try {
      await refreshFromServer();
      showToast('Checked latest subscription status from server', 'info');
    } catch (err: any) {
      setPaywallError(err?.message || 'Could not reach server to verify payment.');
    } finally {
      setCheckingPayment(false);
    }
  };

  return (
    <View style={styles.root}>
      {/* Subtle Top Lavender Glow Accent matching LightColors */}
      <View pointerEvents="none" style={styles.topGlowLeft} />
      <View pointerEvents="none" style={styles.topGlowRight} />

      {/* Top Navigation Row */}
      <View
        style={[
          styles.topBar,
          { paddingTop: Math.max(insets.top + 8, Platform.OS === 'android' ? 16 : 12) },
        ]}
      >
        <View style={styles.brandMiniPill}>
          <View style={styles.brandMiniIcon}>
            <Image
              source={require('../../assets/images/icon.png')}
              style={styles.brandMiniImage}
              resizeMode="cover"
            />
          </View>
          <Text style={styles.brandMiniText}>BOL PAISA</Text>
        </View>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => { });
            setFaqModalVisible(true);
          }}
          style={({ pressed }) => [
            styles.faqBtn,
            pressed && { opacity: 0.78 },
          ]}
          hitSlop={8}
        >
          <MaterialCommunityIcons
            name="help-circle-outline"
            size={15}
            color={LightColors.primary}
          />
          <Text style={styles.faqBtnText}>FAQs</Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {/* Hero Kicker */}
        <Text style={styles.kickerText}>
          {isPaywall ? 'TRIAL ENDED • PAYMENT REQUIRED' : 'POCKET SOUNDBOX'}
        </Text>

        {/* Pricing Focal Block */}
        {isPaywall ? (
          <View style={styles.heroPricingWrap}>
            <Text style={styles.heroTrialHeadline}>
              Your 1-day free trial has ended
            </Text>

            <View style={styles.paywallPriceRow}>
              <Text style={[styles.heroZeroText, tabularNumsStyle]}>
                ₹{activePaywallPlan.price}
              </Text>
              <Text style={styles.paywallPeriodText}>
                {paywallPlanId === 'monthly'
                  ? '/ month'
                  : paywallPlanId === 'quarterly'
                    ? '/ 3 months'
                    : '/ year'}
              </Text>
            </View>

            <View
              style={[
                styles.heroTrustPill,
                { backgroundColor: LightColors.warningLight },
              ]}
            >
              <View
                style={[styles.heroTrustDot, { backgroundColor: LightColors.warning }]}
              />
              <Text style={[styles.heroSubCapsule, { color: LightColors.warning }]}>
                Subscribe &amp; pay to resume your app
              </Text>
            </View>

            <View style={styles.paywallPlanRow}>
              {PAYWALL_PLAN_ORDER.map((id) => {
                const planMeta = SUBSCRIPTION_PLANS[id];
                const active = paywallPlanId === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => {
                      setPaywallPlanId(id);
                      setPaywallError(null);
                      void Haptics.selectionAsync().catch(() => { });
                    }}
                    style={[
                      styles.paywallPlanPill,
                      active && styles.paywallPlanPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.paywallPlanName,
                        active && { color: LightColors.primary },
                      ]}
                    >
                      {planMeta.shortName}
                    </Text>
                    <Text
                      style={[
                        styles.paywallPlanPrice,
                        tabularNumsStyle,
                        active && { color: LightColors.primary },
                      ]}
                    >
                      ₹{planMeta.price}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <View style={styles.heroPricingWrap}>
            <Text style={styles.heroTrialHeadline}>
              Start your FREE trial for{' '}
              <Text style={styles.heroStrikePrice}>₹79</Text>
            </Text>

            <Text style={[styles.heroZeroText, tabularNumsStyle]}>₹0</Text>

            <View style={styles.heroTrustPill}>
              <View style={styles.heroTrustDot} />
              <Text style={styles.heroSubCapsule}>
                Free today • Cancel anytime
              </Text>
            </View>
          </View>
        )}

        {/* Interactive Language & Live Soundbox Sample Card (No Sample Video UI) */}
        <View style={[styles.sampleCard, cardShadowStyle]}>
          <Text style={styles.sampleCardTitle}>
            Experience BOL PAISA in your language
          </Text>

          {/* Preview Sentence Box */}
          <View style={styles.sampleQuoteBox}>
            <MaterialCommunityIcons
              name="format-quote-open"
              size={14}
              color={LightColors.primary}
              style={{ marginTop: 1 }}
            />
            <Text style={styles.sampleQuoteText} numberOfLines={2}>
              {selectedLangOption.samplePreview}
            </Text>
          </View>

          <View style={styles.sampleActionRow}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => { });
                setLangModalVisible(true);
              }}
              style={({ pressed }) => [
                styles.langSelectBtn,
                pressed && { backgroundColor: LightColors.surfaceAlt },
              ]}
            >
              <View style={styles.langSelectLabelCol}>
                <Text style={styles.langSelectNative} numberOfLines={1}>
                  {selectedLangOption.nativeLabel}
                </Text>
                <Text style={styles.langSelectSub} numberOfLines={1}>
                  {selectedLangOption.label}
                </Text>
              </View>
              <MaterialCommunityIcons
                name="chevron-down"
                size={18}
                color={LightColors.textSecondary}
              />
            </Pressable>

            <Pressable
              onPress={handlePlaySample}
              style={({ pressed }) => [
                styles.playSampleBtn,
                isSpeaking && styles.playSampleBtnActive,
                pressed && { opacity: 0.88 },
              ]}
            >
              <MaterialCommunityIcons
                name={isSpeaking ? 'stop-circle-outline' : 'play'}
                size={18}
                color={isSpeaking ? '#FFFFFF' : LightColors.primary}
              />
              <Text
                style={[
                  styles.playSampleBtnText,
                  isSpeaking && { color: '#FFFFFF' },
                ]}
              >
                {isSpeaking ? 'Playing...' : 'Play Sample'}
              </Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.autopayCaption}>
          {isPaywall
            ? `Unlocks voice alerts & live sync immediately after ₹${activePaywallPlan.price} payment`
            : 'Autopays ₹79 every month, cancel anytime'}
        </Text>

        {/* 4-Column Feature Row */}
        <View style={styles.featureGrid}>
          {FEATURE_HIGHLIGHTS.map((item) => (
            <View key={item.line1 + item.line2} style={styles.featureItem}>
              <View style={styles.featureIconCircle}>
                <MaterialCommunityIcons
                  name={item.icon}
                  size={20}
                  color={LightColors.primary}
                />
              </View>
              <Text style={styles.featureText}>
                {item.line1}
                {'\n'}
                {item.line2}
              </Text>
            </View>
          ))}
        </View>

        {/* Supports all UPI Apps */}
        <View style={styles.upiSupportSection}>
          <Text style={styles.upiSupportTitle}>Supports all UPI Apps</Text>
          <View style={styles.upiChipWrap}>
            {SUPPORTED_UPI_CHIPS.map((app) => (
              <View key={app.id} style={styles.upiChip}>
                <UpiAppIcon
                  id={app.id}
                  size={20}
                  systemIconUri={systemAppIcons[UPI_APP_PACKAGES[app.id]]}
                />
                <Text style={styles.upiChipLabel}>{app.label}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.moreAppsText}>+30 more</Text>
        </View>
      </ScrollView>

      {/* Sticky Bottom Action Bar */}
      <View
        style={[
          styles.bottomBar,
          { paddingBottom: Math.max(insets.bottom + 12, 16) },
        ]}
      >
        <View style={styles.payViaRow}>
          <View>
            <Text style={styles.payViaLabel}>AutoPay via</Text>
            <Text style={styles.payViaSub}>
              {isPaywall
                ? `${activePaywallPlan.billingLabel} • Instant unlock`
                : '₹0 today • ₹79/month after trial'}
            </Text>
          </View>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => { });
              setPayViaModalVisible(true);
            }}
            style={({ pressed }) => [
              styles.payViaSelector,
              pressed && { opacity: 0.8 },
            ]}
          >
            <UpiAppIcon
              id={selectedPayOption.id}
              size={22}
              systemIconUri={systemAppIcons[UPI_APP_PACKAGES[selectedPayOption.id]]}
            />
            <Text style={styles.payViaValue}>{selectedPayOption.label}</Text>
            <MaterialCommunityIcons
              name="chevron-down"
              size={16}
              color={LightColors.textSecondary}
            />
          </Pressable>
        </View>

        {isPaywall && paywallError ? (
          <View style={styles.paywallErrorBanner}>
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={16}
              color={LightColors.danger}
            />
            <Text style={styles.paywallErrorText}>{paywallError}</Text>
          </View>
        ) : null}

        {isPaywall && isSignedIn && settings.deviceRole === 'cashier' ? (
          <Text style={styles.cashierPayNote}>
            Only Shop Admin ({merchant.businessName || 'your store'}) can complete payment. Tap below after Admin pays.
          </Text>
        ) : null}

        <Pressable
          onPress={() => void (isPaywall ? handlePayAndResume() : handleStartTrial())}
          disabled={submittingPaywall || checkingPayment}
          style={({ pressed }) => [
            styles.primaryCtaBtn,
            (submittingPaywall || checkingPayment) && { opacity: 0.72 },
            pressed && { opacity: 0.9, transform: [{ scale: 0.992 }] },
          ]}
        >
          {submittingPaywall || checkingPayment ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Text style={styles.primaryCtaText}>
                {!isPaywall
                  ? 'START 1-DAY FREE TRIAL'
                  : !isSignedIn
                    ? `SIGN IN & PAY ₹${activePaywallPlan.price}`
                    : settings.deviceRole === 'cashier'
                      ? 'CHECK PAYMENT STATUS'
                      : `PAY ₹${activePaywallPlan.price} & RESUME APP`}
              </Text>
              <MaterialCommunityIcons name="arrow-right" size={19} color="#FFFFFF" />
            </>
          )}
        </Pressable>

        {isPaywall && isSignedIn ? (
          <View style={styles.paywallSecondaryRow}>
            {settings.deviceRole === 'cashier' ? (
              <Pressable onPress={() => void signOut()} hitSlop={8}>
                <Text style={styles.paywallSecondaryText}>
                  Sign in as Shop Admin
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void handleCheckPaymentStatus()}
                disabled={checkingPayment || submittingPaywall}
                hitSlop={8}
              >
                <Text style={styles.paywallSecondaryText}>
                  Already paid? Refresh Status
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </View>

      {/* Language Picker Bottom Sheet */}
      <Modal
        visible={langModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setLangModalVisible(false)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setLangModalVisible(false)}
        >
          <Pressable style={styles.sheetCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetTitle}>Select Voice Language</Text>
              <Pressable onPress={() => setLangModalVisible(false)} hitSlop={8}>
                <MaterialCommunityIcons
                  name="close"
                  size={22}
                  color={LightColors.textSecondary}
                />
              </Pressable>
            </View>

            <ScrollView
              style={{ maxHeight: 380 }}
              showsVerticalScrollIndicator={false}
            >
              {VOICE_LANGUAGES.map((lang) => {
                const active = lang.code === selectedLang;
                return (
                  <Pressable
                    key={lang.code}
                    onPress={() => handleSelectLanguage(lang.code)}
                    style={[
                      styles.langRowOption,
                      active && styles.langRowOptionActive,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.langRowNative,
                          active && { color: LightColors.primary },
                        ]}
                      >
                        {lang.nativeLabel}
                      </Text>
                      <Text style={styles.langRowSub}>{lang.label}</Text>
                    </View>
                    <MaterialCommunityIcons
                      name={active ? 'check-circle' : 'radiobox-blank'}
                      size={22}
                      color={active ? LightColors.primary : LightColors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Pay Via Bottom Sheet (AutoPay App Dropdown) */}
      <Modal
        visible={payViaModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPayViaModalVisible(false)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setPayViaModalVisible(false)}
        >
          <Pressable style={styles.sheetCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetTitle}>AutoPay via</Text>
              <Pressable onPress={() => setPayViaModalVisible(false)} hitSlop={8}>
                <MaterialCommunityIcons
                  name="close"
                  size={22}
                  color={LightColors.textSecondary}
                />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {PAY_VIA_OPTIONS.map((opt) => {
                const active = opt.id === selectedPayAppId;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => {
                      setSelectedPayAppId(opt.id);
                      setPayViaModalVisible(false);
                      void Haptics.selectionAsync().catch(() => { });
                    }}
                    style={[styles.langRowOption, active && styles.langRowOptionActive]}
                  >
                    <UpiAppIcon
                      id={opt.id}
                      size={28}
                      systemIconUri={systemAppIcons[UPI_APP_PACKAGES[opt.id]]}
                    />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text
                        style={[
                          styles.langRowNative,
                          active && { color: LightColors.primary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                      <Text style={styles.langRowSub}>{opt.subtitle}</Text>
                    </View>
                    <MaterialCommunityIcons
                      name={active ? 'check-circle' : 'radiobox-blank'}
                      size={22}
                      color={active ? LightColors.primary : LightColors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* FAQs Bottom Sheet */}
      <Modal
        visible={faqModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFaqModalVisible(false)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setFaqModalVisible(false)}
        >
          <Pressable style={styles.sheetCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetTitle}>Frequently Asked Questions</Text>
              <Pressable onPress={() => setFaqModalVisible(false)} hitSlop={8}>
                <MaterialCommunityIcons
                  name="close"
                  size={22}
                  color={LightColors.textSecondary}
                />
              </Pressable>
            </View>

            <ScrollView
              style={{ maxHeight: 420 }}
              showsVerticalScrollIndicator={false}
            >
              {PREONBOARDING_FAQS.map((item, idx) => {
                const isOpen = expandedFaqIdx === idx;
                return (
                  <Pressable
                    key={item.q}
                    onPress={() => setExpandedFaqIdx(isOpen ? -1 : idx)}
                    style={styles.faqItemCard}
                  >
                    <View style={styles.faqQuestionRow}>
                      <Text style={styles.faqQuestionText}>{item.q}</Text>
                      <MaterialCommunityIcons
                        name={isOpen ? 'chevron-up' : 'chevron-down'}
                        size={19}
                        color={LightColors.primary}
                      />
                    </View>
                    {isOpen ? (
                      <Text style={styles.faqAnswerText}>{item.a}</Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: LightColors.background,
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 920,
  },
  topGlowLeft: {
    position: 'absolute',
    top: -90,
    left: -70,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: '#EFE6FD',
    opacity: 0.9,
  },
  topGlowRight: {
    position: 'absolute',
    top: -60,
    right: -80,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#F3EAFF',
    opacity: 0.75,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  brandMiniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: LightColors.surface,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: LightColors.primaryMuted,
  },
  brandMiniIcon: {
    width: 24,
    height: 24,
    borderRadius: 7,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMiniImage: {
    width: '100%',
    height: '100%',
  },
  brandMiniText: {
    fontSize: 12,
    fontFamily: FontFamily.extraBold,
    color: LightColors.primary,
    letterSpacing: 0.5,
  },
  faqBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: LightColors.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: LightColors.primaryMuted,
  },
  faqBtnText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: LightColors.primary,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 28,
    alignItems: 'center',
  },
  kickerText: {
    fontSize: 11.5,
    fontFamily: FontFamily.extraBold,
    color: LightColors.primary,
    letterSpacing: 1.5,
    textAlign: 'center',
    marginBottom: 8,
  },
  heroPricingWrap: {
    alignItems: 'center',
    marginBottom: 24,
  },
  heroTrialHeadline: {
    fontSize: 22,
    fontFamily: FontFamily.extraBold,
    color: LightColors.text,
    textAlign: 'center',
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  heroPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 8,
  },
  heroStrikePrice: {
    fontSize: 22,
    fontFamily: FontFamily.semiBold,
    color: LightColors.textMuted,
    textDecorationLine: 'line-through',
  },
  heroZeroText: {
    fontSize: 52,
    lineHeight: 56,
    fontFamily: FontFamily.extraBold,
    color: LightColors.primary,
    letterSpacing: -1.5,
  },
  heroTrustPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: LightColors.surfaceAlt,
  },
  heroTrustDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: LightColors.text,
  },
  heroSubCapsule: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: LightColors.text,
  },
  sampleCard: {
    width: '100%',
    backgroundColor: LightColors.surface,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: LightColors.border,
    padding: 20,
    marginBottom: 12,
  },
  sampleCardTitle: {
    fontSize: 15.5,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
    textAlign: 'center',
    marginBottom: 12,
  },
  sampleQuoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#F8F7FC',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: LightColors.hairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  sampleQuoteText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: FontFamily.medium,
    color: LightColors.text,
  },
  sampleActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  langSelectBtn: {
    flex: 1.05,
    height: 48,
    borderRadius: 13,
    backgroundColor: '#F8F9FC',
    borderWidth: 1,
    borderColor: LightColors.border,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  langSelectLabelCol: {
    flex: 1,
    paddingRight: 4,
  },
  langSelectNative: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
  },
  langSelectSub: {
    fontSize: 10.5,
    fontFamily: FontFamily.medium,
    color: LightColors.textMuted,
  },
  playSampleBtn: {
    flex: 1,
    height: 48,
    borderRadius: 13,
    backgroundColor: LightColors.background,
    borderWidth: 1,
    borderColor: LightColors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  playSampleBtnActive: {
    backgroundColor: LightColors.primary,
    borderColor: LightColors.primary,
  },
  playSampleBtnText: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: LightColors.primary,
  },
  autopayCaption: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: LightColors.textSecondary,
    textAlign: 'center',
    marginBottom: 26,
  },
  featureGrid: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 26,
    paddingHorizontal: 4,
  },
  featureItem: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  featureIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: LightColors.surface,
    borderWidth: 1,
    borderColor: LightColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 7,
  },
  featureText: {
    fontSize: 11,
    lineHeight: 15,
    fontFamily: FontFamily.semiBold,
    color: LightColors.text,
    textAlign: 'center',
  },
  upiSupportSection: {
    width: '100%',
    alignItems: 'center',
  },
  upiSupportTitle: {
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
    marginBottom: 12,
  },
  upiChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 8,
  },
  upiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: LightColors.surface,
    borderWidth: 1,
    borderColor: LightColors.hairline,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  upiChipDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upiChipDotText: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    color: '#FFFFFF',
  },
  upiChipLabel: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
  },
  moreAppsText: {
    width: '100%',
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: LightColors.textMuted,
    textAlign: 'center',
  },
  bottomBar: {
    backgroundColor: LightColors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: LightColors.hairline,
    paddingHorizontal: 20,
    paddingTop: 14,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 8,
  },
  payViaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 11,
  },
  payViaLabel: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
  },
  payViaSub: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: LightColors.textMuted,
    marginTop: 1,
  },
  payViaSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#F7F8FC',
    borderWidth: 1,
    borderColor: LightColors.border,
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  payViaBadge: {
    width: 19,
    height: 19,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  payViaBadgeText: {
    fontSize: 10.5,
    fontFamily: FontFamily.extraBold,
    color: '#FFFFFF',
  },
  payViaValue: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
  },
  primaryCtaBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: LightColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryCtaText: {
    fontSize: 14.5,
    fontFamily: FontFamily.extraBold,
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  paywallPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 8,
  },
  paywallPeriodText: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: LightColors.textSecondary,
  },
  paywallPlanRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    width: '100%',
  },
  paywallPlanPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LightColors.border,
    backgroundColor: LightColors.surface,
  },
  paywallPlanPillActive: {
    borderColor: LightColors.primary,
    backgroundColor: LightColors.primaryLight,
  },
  paywallPlanName: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: LightColors.textSecondary,
  },
  paywallPlanPrice: {
    fontSize: 15,
    fontFamily: FontFamily.extraBold,
    color: LightColors.text,
    marginTop: 2,
  },
  paywallErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: LightColors.dangerLight,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    marginBottom: 10,
  },
  paywallErrorText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: LightColors.danger,
  },
  cashierPayNote: {
    fontSize: 11.5,
    fontFamily: FontFamily.semiBold,
    color: LightColors.warning,
    textAlign: 'center',
    marginBottom: 8,
  },
  paywallSecondaryRow: {
    alignItems: 'center',
    marginTop: 10,
  },
  paywallSecondaryText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: LightColors.primary,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: LightColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: LightColors.border,
    marginBottom: 14,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 17,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
  },
  langRowOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: LightColors.hairline,
    marginBottom: 8,
    backgroundColor: LightColors.surface,
  },
  langRowOptionActive: {
    backgroundColor: LightColors.primaryLight,
    borderColor: LightColors.primary,
  },
  langRowNative: {
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
  },
  langRowSub: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: LightColors.textSecondary,
    marginTop: 1,
  },
  paySheetBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paySheetBadgeText: {
    fontSize: 14,
    fontFamily: FontFamily.extraBold,
    color: '#FFFFFF',
  },
  faqItemCard: {
    backgroundColor: '#F8F9FC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: LightColors.hairline,
    padding: 14,
    marginBottom: 10,
  },
  faqQuestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  faqQuestionText: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: LightColors.text,
  },
  faqAnswerText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FontFamily.regular,
    color: LightColors.textSecondary,
    marginTop: 8,
  },
});
