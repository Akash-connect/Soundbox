import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  ThemePalette,
  cardShadowStyle,
  getAppBrand,
  tabularNumsStyle,
} from '@/src/constants/theme';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import { inferQrProviderFromVpa } from '@/src/utils/upiParser';
import {
  QrScannerView,
  pickAndDecodeQrFromGallery,
} from './QrScannerModal';
import { VoiceLanguageCode } from '@/src/types/soundbox';

type EntryMode = 'register' | 'login';
type LoginRole = 'admin' | 'cashier';
type AdminSubMode = 'signin' | 'forgot-request' | 'forgot-reset';
type RegStep = 1 | 2 | 3 | 4;
type ScannerTarget = 'reg-upi' | 'forgot-vpa' | null;
type FocusKey =
  | 'name'
  | 'mobile'
  | 'password'
  | 'upi'
  | 'step4Pwd'
  | 'loginMobile'
  | 'loginPassword'
  | 'forgotPhone'
  | 'forgotVerify'
  | 'forgotNewPwd'
  | 'pairing'
  | null;

const ONBOARDING_DRAFT_KEY = 'soundbox_onboarding_draft_v1';

const REG_STEPS: { step: RegStep; label: string }[] = [
  { step: 1, label: 'Account' },
  { step: 2, label: 'Voice' },
  { step: 3, label: 'UPI ID' },
  { step: 4, label: 'Access' },
];

const QUICK_VPA_HANDLES = ['@ybl', '@okicici', '@okaxis', '@oksbi', '@paytm'];

function isValidIndianMobile(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits);
}

function isValidVpaFormat(vpa: string): boolean {
  return /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(vpa.trim());
}

function getPasswordMeta(password: string) {
  const hasMinLen = password.trim().length >= 6;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumOrSym = /[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  let level: 0 | 1 | 2 | 3 = 0;
  let label = '';
  if (password.length > 0) {
    if (!hasMinLen) {
      level = 1;
      label = 'Too short';
    } else if (password.length >= 8 && hasLetter && hasNumOrSym) {
      level = 3;
      label = 'Strong';
    } else {
      level = 2;
      label = 'Good';
    }
  }
  return { hasMinLen, hasLetter, hasNumOrSym, level, label };
}

function ClearFieldBtn({
  visible,
  onClear,
  color,
}: {
  visible: boolean;
  onClear: () => void;
  color: string;
}) {
  if (!visible) return null;
  return (
    <Pressable onPress={onClear} hitSlop={10} accessibilityLabel="Clear input">
      <MaterialCommunityIcons name="close-circle" size={17} color={color} />
    </Pressable>
  );
}

function PasswordRulePills({
  password,
  theme,
}: {
  password: string;
  theme: ThemePalette;
}) {
  const meta = getPasswordMeta(password);
  return (
    <View style={styles.rulePillsRow}>
      <View
        style={[
          styles.rulePill,
          {
            backgroundColor: meta.hasMinLen ? theme.successLight : theme.surfaceAlt,
          },
        ]}
      >
        <MaterialCommunityIcons
          name={meta.hasMinLen ? 'check' : 'circle-small'}
          size={14}
          color={meta.hasMinLen ? theme.success : theme.textMuted}
        />
        <Text
          style={[
            styles.rulePillText,
            { color: meta.hasMinLen ? theme.success : theme.textMuted },
          ]}
        >
          6+ characters
        </Text>
      </View>

      {meta.level > 0 ? (
        <View
          style={[
            styles.rulePill,
            {
              backgroundColor:
                meta.level === 3
                  ? theme.successLight
                  : meta.level === 2
                    ? theme.primaryLight
                    : theme.warningLight,
            },
          ]}
        >
          <Text
            style={[
              styles.rulePillText,
              {
                color:
                  meta.level === 3
                    ? theme.success
                    : meta.level === 2
                      ? theme.primaryAccent
                      : theme.warning,
              },
            ]}
          >
            Strength: {meta.label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function SubmitButtonContent({
  submitting,
  slowHint,
  label,
  icon,
}: {
  submitting: boolean;
  slowHint: string | null;
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
}) {
  if (submitting) {
    return (
      <>
        <ActivityIndicator color="#FFFFFF" size="small" />
        {slowHint ? (
          <Text style={styles.primaryBtnSubText} numberOfLines={1}>
            {slowHint}
          </Text>
        ) : null}
      </>
    );
  }
  return (
    <>
      <Text style={styles.primaryBtnText} numberOfLines={1}>
        {label}
      </Text>
      <MaterialCommunityIcons name={icon} size={18} color="#FFFFFF" />
    </>
  );
}

export function OnboardingOverlay() {
  const {
    hydrated,
    isSignedIn,
    theme,
    settings,
    androidListenerStatus,
    batteryOptimizedOff,
    isSpeaking,
    mediaVolumePercent,
    volumeDndBlocked,
    updateSettings,
    checkMobileAvailable,
    registerAdminAccount,
    loginAdmin,
    requestAdminPasswordReset,
    resetAdminPassword,
    pairWithMerchantCode,
    testSampleAnnouncement,
    refreshAndroidDiagnostics,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    requestBatteryWhitelist,
    showToast,
  } = useSoundbox();

  const insets = useSafeAreaInsets();
  const [entryMode, setEntryMode] = useState<EntryMode>('register');
  const [loginRole, setLoginRole] = useState<LoginRole>('admin');
  const [adminSubMode, setAdminSubMode] = useState<AdminSubMode>('signin');
  const [regStep, setRegStep] = useState<RegStep>(1);
  const [focusedField, setFocusedField] = useState<FocusKey>(null);

  // Registration Step 1
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showRegPwd, setShowRegPwd] = useState(false);
  const [touched1, setTouched1] = useState<{
    name?: boolean;
    mobile?: boolean;
    password?: boolean;
  }>({});
  const [step1Submitted, setStep1Submitted] = useState(false);
  const [step1ServerError, setStep1ServerError] = useState<string | null>(null);

  // Registration Step 2
  const [selectedLang, setSelectedLang] = useState<VoiceLanguageCode>(
    settings.language || 'en-IN'
  );

  // Registration Step 3
  const [upiId, setUpiId] = useState('');
  const [rawQrUri, setRawQrUri] = useState<string | undefined>(undefined);
  const [merchantCode, setMerchantCode] = useState('');
  const [step3Submitted, setStep3Submitted] = useState(false);
  const [pickingGallery, setPickingGallery] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<ScannerTarget>(null);

  // Admin Sign In
  const [loginMobile, setLoginMobile] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);
  const [loginSubmitted, setLoginSubmitted] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Admin Forgot Password
  const [forgotPhone, setForgotPhone] = useState('');
  const [resetMode, setResetMode] = useState<'vpa' | 'otp'>('vpa');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotOtpPreview, setForgotOtpPreview] = useState<string | null>(null);
  const [forgotVpa, setForgotVpa] = useState('');
  const [forgotNewPwd, setForgotNewPwd] = useState('');
  const [showForgotPwd, setShowForgotPwd] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);

  // Cashier Login
  const [pairingCode, setPairingCode] = useState('');

  // Shared Submit + Cold-Start Feedback
  const [submitting, setSubmitting] = useState(false);
  const [slowServerHint, setSlowServerHint] = useState<string | null>(null);

  // Scroll + Input Refs
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const mobileInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pwdInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const loginPwdInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const forgotPwdInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pairingInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const lastAutoSubmittedCodeRef = useRef<string>('');
  const prevSignedInRef = useRef<boolean | null>(null);
  const draftLoadedRef = useRef(false);
  const [draftReady, setDraftReady] = useState(false);

  const languageRows = useMemo(() => {
    const rows: (typeof VOICE_LANGUAGES)[number][][] = [];
    for (let i = 0; i < VOICE_LANGUAGES.length; i += 2) {
      rows.push(VOICE_LANGUAGES.slice(i, i + 2));
    }
    return rows;
  }, []);

  // Subtle ambient pulse on header emblem
  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.value = withRepeat(
      withSequence(withTiming(1.12, { duration: 1300 }), withTiming(1, { duration: 1300 })),
      -1,
      false
    );
  }, [pulse]);

  const pulseRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: 2 - pulse.value,
  }));

  const shouldShowModal =
    hydrated &&
    Boolean(isSignedIn || settings.hasSeenPreOnboarding || settings.hasCompletedOnboarding) &&
    (!isSignedIn || !settings.hasCompletedOnboarding);

  const resetAllFormState = () => {
    setEntryMode('register');
    setLoginRole('admin');
    setAdminSubMode('signin');
    setRegStep(1);
    setFocusedField(null);
    setName('');
    setMobile('');
    setPassword('');
    setShowRegPwd(false);
    setTouched1({});
    setStep1Submitted(false);
    setStep1ServerError(null);
    setSelectedLang(settings.language || 'en-IN');
    setUpiId('');
    setRawQrUri(undefined);
    setMerchantCode('');
    setStep3Submitted(false);
    setScannerTarget(null);
    setLoginMobile('');
    setLoginPassword('');
    setShowLoginPwd(false);
    setLoginSubmitted(false);
    setLoginError(null);
    setForgotPhone('');
    setForgotOtp('');
    setForgotOtpPreview(null);
    setForgotVpa('');
    setForgotNewPwd('');
    setShowForgotPwd(false);
    setForgotError(null);
    setPairingCode('');
    lastAutoSubmittedCodeRef.current = '';
  };

  // Draft hydration on cold launch vs full wipe on explicit Sign Out
  useEffect(() => {
    if (!hydrated) return;
    if (isSignedIn) {
      prevSignedInRef.current = true;
      draftLoadedRef.current = true;
      setDraftReady(true);
      void AsyncStorage.removeItem(ONBOARDING_DRAFT_KEY).catch(() => {});
      return;
    }

    if (prevSignedInRef.current === true) {
      prevSignedInRef.current = false;
      draftLoadedRef.current = true;
      setDraftReady(true);
      void AsyncStorage.removeItem(ONBOARDING_DRAFT_KEY).catch(() => {});
      resetAllFormState();
      return;
    }

    prevSignedInRef.current = false;
    if (!draftLoadedRef.current) {
      draftLoadedRef.current = true;
      (async () => {
        try {
          const raw = await AsyncStorage.getItem(ONBOARDING_DRAFT_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (typeof parsed.name === 'string') setName(parsed.name);
            if (typeof parsed.mobile === 'string') setMobile(parsed.mobile);
            if (typeof parsed.selectedLang === 'string') {
              setSelectedLang(parsed.selectedLang as VoiceLanguageCode);
            }
            if (typeof parsed.upiId === 'string') setUpiId(parsed.upiId);
            if (typeof parsed.rawQrUri === 'string') setRawQrUri(parsed.rawQrUri);
            if (typeof parsed.merchantCode === 'string') setMerchantCode(parsed.merchantCode);
            if ([1, 2, 3, 4].includes(parsed.regStep)) {
              setRegStep(parsed.regStep as RegStep);
            }
          }
        } catch {
          // Ignore corrupted draft
        } finally {
          setDraftReady(true);
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, isSignedIn]);

  // Persist non-sensitive draft across Android Settings trips (e.g. App Info / Notification Access)
  useEffect(() => {
    if (!hydrated || isSignedIn || !draftReady) return;
    const hasData = Boolean(name.trim() || mobile.trim() || upiId.trim() || regStep > 1);
    if (!hasData) return;
    void AsyncStorage.setItem(
      ONBOARDING_DRAFT_KEY,
      JSON.stringify({
        regStep,
        name,
        mobile,
        selectedLang,
        upiId,
        rawQrUri,
        merchantCode,
      })
    ).catch(() => {});
  }, [hydrated, isSignedIn, draftReady, regStep, name, mobile, selectedLang, upiId, rawQrUri, merchantCode]);

  // Progressive server wait hints for Render cold starts
  useEffect(() => {
    if (!submitting) {
      setSlowServerHint(null);
      return;
    }
    const t1 = setTimeout(() => setSlowServerHint('Waking up cloud server...'), 2800);
    const t2 = setTimeout(() => setSlowServerHint('Almost ready, syncing shop...'), 8500);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [submitting]);

  // Instant Android permission badge update on app resume
  useEffect(() => {
    if (!shouldShowModal || Platform.OS !== 'android') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshAndroidDiagnostics();
      }
    });
    return () => sub.remove();
  }, [shouldShowModal, refreshAndroidDiagnostics]);

  // Auto-submit pairing code when 6th digit is filled
  useEffect(() => {
    if (entryMode !== 'login' || loginRole !== 'cashier' || submitting) return;
    if (pairingCode.length === 6 && lastAutoSubmittedCodeRef.current !== pairingCode) {
      lastAutoSubmittedCodeRef.current = pairingCode;
      void submitCashierPairing(pairingCode);
    } else if (pairingCode.length < 6) {
      lastAutoSubmittedCodeRef.current = '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairingCode, entryMode, loginRole]);

  // Reset scroll offset smoothly on view transitions
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [entryMode, regStep, loginRole, adminSubMode]);

  const handleBackNavigation = useCallback(() => {
    if (scannerTarget) {
      setScannerTarget(null);
      return true;
    }
    if (entryMode === 'login' && loginRole === 'admin' && adminSubMode !== 'signin') {
      setAdminSubMode('signin');
      setForgotError(null);
      return true;
    }
    if (entryMode === 'register' && regStep > 1) {
      setRegStep((prev) => (prev > 1 ? ((prev - 1) as RegStep) : 1));
      return true;
    }
    if (!isSignedIn) {
      void Haptics.selectionAsync().catch(() => {});
      void updateSettings({
        hasSeenPreOnboarding: false,
        hasCompletedOnboarding: false,
      });
      return true;
    }
    return true;
  }, [scannerTarget, entryMode, loginRole, adminSubMode, regStep, isSignedIn, updateSettings]);

  // Hardware Back handling on Android overlay
  useEffect(() => {
    if (!shouldShowModal || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBackNavigation);
    return () => sub.remove();
  }, [shouldShowModal, handleBackNavigation]);

  const scrollLowerFieldIntoView = () => {
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: 120, animated: true });
    }, 120);
  };

  if (!shouldShowModal) {
    return null;
  }

  const cleanName = name.trim();
  const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
  const pwdMeta = getPasswordMeta(password);
  const needsPasswordReentry = regStep === 4 && !pwdMeta.hasMinLen;

  const showNameErr = (step1Submitted || touched1.name) && cleanName.length < 2;
  const showMobileErr =
    (step1Submitted || touched1.mobile || cleanMobile.length === 10) &&
    !isValidIndianMobile(cleanMobile);
  const showPwdErr = (step1Submitted || touched1.password) && !pwdMeta.hasMinLen;

  const cleanUpi = upiId.trim();
  const showUpiErr = step3Submitted && !isValidVpaFormat(cleanUpi);
  const upiValid = isValidVpaFormat(cleanUpi);
  const inferredProvider = cleanUpi.includes('@') ? inferQrProviderFromVpa(cleanUpi) : null;
  const providerBrand = inferredProvider ? getAppBrand(inferredProvider.label) : null;
  const showQuickHandleChips = cleanUpi.length >= 2 && !cleanUpi.includes('@');

  const cleanLoginMobile = loginMobile.replace(/\D/g, '').slice(-10);
  const showLoginMobileErr =
    (loginSubmitted || cleanLoginMobile.length === 10) &&
    !isValidIndianMobile(cleanLoginMobile);
  const showLoginPwdErr = loginSubmitted && loginPassword.trim().length < 6;

  const cleanForgotPhone = forgotPhone.replace(/\D/g, '').slice(-10);
  const cleanForgotNewPwdMeta = getPasswordMeta(forgotNewPwd);

  const notificationPermGranted =
    Platform.OS !== 'android' || androidListenerStatus === 'authorized';
  const lowVolumeWarning = mediaVolumePercent < 30 || volumeDndBlocked;

  const handleStep1Continue = async () => {
    setStep1Submitted(true);
    setStep1ServerError(null);
    if (cleanName.length < 2 || !isValidIndianMobile(cleanMobile) || !pwdMeta.hasMinLen) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    setSubmitting(true);
    try {
      await checkMobileAvailable(cleanMobile);
      void Haptics.selectionAsync().catch(() => {});
      setRegStep(2);
    } catch (err: any) {
      if (err?.status === 409) {
        setStep1ServerError(
          err.message || 'This mobile number is already registered as Admin.'
        );
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } else {
        showToast('Network slow right now — mobile will verify at activation.', 'info');
        setRegStep(2);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePickLang = async (code: VoiceLanguageCode) => {
    setSelectedLang(code);
    void Haptics.selectionAsync().catch(() => {});
    await updateSettings({ language: code });
    setTimeout(() => testSampleAnnouncement(), 80);
  };

  const handleGalleryUpiPick = async () => {
    if (pickingGallery) return;
    setPickingGallery(true);
    try {
      const res = await pickAndDecodeQrFromGallery();
      if (res.cancelled) return;
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      if (res.upi) {
        setUpiId(res.upi.vpa);
        setRawQrUri(res.upi.rawQrUri);
        setMerchantCode(res.upi.merchantCode || '');
        setStep3Submitted(false);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        showToast(`UPI ID imported: ${res.upi.vpa}`, 'success');
      }
    } finally {
      setPickingGallery(false);
    }
  };

  const handleStep3Continue = () => {
    setStep3Submitted(true);
    if (!upiValid) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    void Haptics.selectionAsync().catch(() => {});
    setRegStep(4);
  };

  const handleCompleteRegistration = async () => {
    if (cleanName.length < 2 || !isValidIndianMobile(cleanMobile)) {
      setRegStep(1);
      return;
    }
    if (!pwdMeta.hasMinLen) {
      showToast('Enter your password (min 6 characters) to finish.', 'error');
      return;
    }
    if (!upiValid) {
      setRegStep(3);
      return;
    }

    setSubmitting(true);
    try {
      const created = await registerAdminAccount({
        name: cleanName,
        phone: cleanMobile,
        password,
        language: selectedLang,
        vpa: cleanUpi,
        rawQrUri,
        merchantCode: merchantCode.trim() || undefined,
      });
      await AsyncStorage.removeItem(ONBOARDING_DRAFT_KEY).catch(() => {});
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(`Welcome, ${created.businessName}! Soundbox is live.`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Could not complete registration. Try again.';
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      showToast(msg, 'error');
      if (msg.toLowerCase().includes('mobile')) {
        setStep1ServerError(msg);
        setRegStep(1);
      } else if (msg.toLowerCase().includes('upi')) {
        setRegStep(3);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminLogin = async () => {
    setLoginSubmitted(true);
    setLoginError(null);
    if (!isValidIndianMobile(cleanLoginMobile) || loginPassword.trim().length < 6) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    setSubmitting(true);
    try {
      const loggedIn = await loginAdmin(cleanLoginMobile, loginPassword);
      await AsyncStorage.removeItem(ONBOARDING_DRAFT_KEY).catch(() => {});
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(`Signed in as ${loggedIn.businessName}`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Mobile number or password did not match.';
      setLoginError(msg);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  const openForgotPasswordFlow = () => {
    setForgotPhone(cleanLoginMobile);
    setForgotOtp('');
    setForgotOtpPreview(null);
    setForgotVpa('');
    setForgotNewPwd('');
    setForgotError(null);
    setAdminSubMode('forgot-request');
  };

  const handleRequestForgotReset = async () => {
    setForgotError(null);
    if (!isValidIndianMobile(cleanForgotPhone)) {
      setForgotError('Enter your registered 10-digit mobile number.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await requestAdminPasswordReset(cleanForgotPhone);
      setResetMode(res.mode);
      setForgotOtpPreview(res.devOtpPreview || null);
      setAdminSubMode('forgot-reset');
      void Haptics.selectionAsync().catch(() => {});
    } catch (err: any) {
      setForgotError(err?.message || 'Could not locate an Admin account for this number.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitForgotReset = async () => {
    setForgotError(null);
    if (resetMode === 'otp' && forgotOtp.trim().length < 6) {
      setForgotError('Enter the 6-digit verification OTP.');
      return;
    }
    if (resetMode === 'vpa' && !isValidVpaFormat(forgotVpa)) {
      setForgotError('Scan or enter your registered Shop UPI ID (e.g. store@ybl).');
      return;
    }
    if (!cleanForgotNewPwdMeta.hasMinLen) {
      setForgotError('New password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const resetAccount = await resetAdminPassword({
        phone: cleanForgotPhone,
        newPassword: forgotNewPwd,
        ...(resetMode === 'otp' ? { otp: forgotOtp.trim() } : { vpa: forgotVpa.trim() }),
      });
      await AsyncStorage.removeItem(ONBOARDING_DRAFT_KEY).catch(() => {});
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(`Password reset! Signed in to ${resetAccount.businessName}`, 'success');
    } catch (err: any) {
      setForgotError(err?.message || 'Verification failed. Check details and try again.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  };

  async function submitCashierPairing(codeToTry: string) {
    const cleanCode = codeToTry.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setLoginError('Enter all 6 digits of your shop pairing code.');
      return;
    }
    setLoginError(null);
    setSubmitting(true);
    try {
      const paired = await pairWithMerchantCode(cleanCode);
      await AsyncStorage.removeItem(ONBOARDING_DRAFT_KEY).catch(() => {});
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(`Connected as Cashier • ${paired.businessName}`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Pairing code not found. Check with your Admin.';
      setLoginError(msg);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  }

  const handlePastePairingCode = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      const digits = (clip || '').replace(/\D/g, '').slice(0, 6);
      if (digits.length === 0) {
        showToast('No numbers found in clipboard', 'info');
        return;
      }
      setPairingCode(digits);
      setLoginError(null);
      void Haptics.selectionAsync().catch(() => {});
    } catch {
      showToast('Could not read clipboard', 'info');
    }
  };

  const switchToAdminLogin = (prefillPhone?: string) => {
    if (prefillPhone) setLoginMobile(prefillPhone);
    setLoginRole('admin');
    setAdminSubMode('signin');
    setLoginError(null);
    setLoginSubmitted(false);
    setEntryMode('login');
  };

  const selectedLangObj = VOICE_LANGUAGES.find((l) => l.code === selectedLang);

  return (
    <View
      style={[
        styles.overlayRoot,
        { backgroundColor: scannerTarget ? '#0B0F14' : theme.primary },
      ]}
    >
      {scannerTarget ? (
        <QrScannerView
          active
          onClose={() => setScannerTarget(null)}
          onScannedUpi={(result) => {
            if (scannerTarget === 'forgot-vpa') {
              setForgotVpa(result.vpa);
              setForgotError(null);
              showToast(`Shop UPI scanned: ${result.vpa}`, 'success');
            } else {
              setUpiId(result.vpa);
              setRawQrUri(result.rawQrUri);
              setMerchantCode(result.merchantCode || '');
              setStep3Submitted(false);
              showToast(`UPI ID scanned: ${result.vpa}`, 'success');
            }
          }}
        />
      ) : (
        <View style={[styles.root, { backgroundColor: theme.primary }]}>
          {/* Signature Brand Top Header */}
          <View
            style={[
              styles.heroBanner,
              {
                backgroundColor: theme.primary,
                paddingTop: Math.max(insets.top + 12, 22),
              },
            ]}
          >
            <View pointerEvents="none" style={styles.heroDecorCircleA} />
            <View pointerEvents="none" style={styles.heroDecorCircleB} />

            <View style={styles.brandRow}>
              {!isSignedIn ? (
                <Pressable
                  onPress={handleBackNavigation}
                  style={({ pressed }) => [
                    styles.headerBackBtn,
                    pressed && { opacity: 0.72 },
                  ]}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Go back to Pre-Onboarding"
                >
                  <MaterialCommunityIcons name="arrow-left" size={20} color="#FFFFFF" />
                </Pressable>
              ) : null}
              <View style={styles.emblemStack}>
                <Animated.View style={[styles.emblemPulseRing, pulseRingStyle]} />
                <View style={styles.emblemCore}>
                  <Image
                    source={require('../../assets/images/icon.png')}
                    style={styles.emblemImage}
                    resizeMode="cover"
                  />
                </View>
              </View>
              <View style={styles.brandTextCol}>
                <Text style={styles.heroBrandTitle} numberOfLines={1}>
                  BOL PAISA
                </Text>
                <Text style={styles.heroBrandSub} numberOfLines={1}>
                  {entryMode === 'register'
                    ? 'Merchant Setup • Instant Voice Alerts'
                    : 'Secure Shop & Counter Sign In'}
                </Text>
              </View>
              <View style={styles.secureBadge}>
                <MaterialCommunityIcons name="shield-check" size={13} color="#FFFFFF" />
                <Text style={styles.secureBadgeText}>UPI Ready</Text>
              </View>
            </View>
          </View>

          {/* Rounded Surface Sheet */}
          <View style={[styles.sheetBody, { backgroundColor: theme.background }]}>
            <KeyboardAvoidingView
              style={styles.flexFill}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <ScrollView
                ref={scrollRef}
                style={styles.flexFill}
                contentContainerStyle={[
                  styles.scrollContent,
                  { paddingBottom: Math.max(insets.bottom + 32, 36) },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {/* Segmented Mode Switcher */}
                <View
                  style={[
                    styles.modeSwitchTrack,
                    cardShadowStyle,
                    { backgroundColor: theme.surface, borderColor: theme.hairline },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setEntryMode('register');
                      setLoginError(null);
                      setForgotError(null);
                    }}
                    style={[
                      styles.modeSwitchBtn,
                      entryMode === 'register' && { backgroundColor: theme.primary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeSwitchText,
                        {
                          color:
                            entryMode === 'register' ? '#FFFFFF' : theme.textSecondary,
                        },
                      ]}
                    >
                      Register Shop
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setEntryMode('login');
                      setAdminSubMode('signin');
                      setStep1ServerError(null);
                    }}
                    style={[
                      styles.modeSwitchBtn,
                      entryMode === 'login' && { backgroundColor: theme.primary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeSwitchText,
                        {
                          color: entryMode === 'login' ? '#FFFFFF' : theme.textSecondary,
                        },
                      ]}
                    >
                      Login
                    </Text>
                  </Pressable>
                </View>

                {/* ==================== REGISTRATION FLOW ==================== */}
                {entryMode === 'register' ? (
                  <Animated.View entering={FadeIn.duration(180)}>
                    {/* 4-Step Node Stepper */}
                    <View style={styles.stepperWrap}>
                      {REG_STEPS.map((item, idx) => {
                        const isDone = item.step < regStep;
                        const isCurrent = item.step === regStep;
                        return (
                          <React.Fragment key={item.step}>
                            <Pressable
                              disabled={!isDone}
                              onPress={() => {
                                if (isDone) setRegStep(item.step);
                              }}
                              style={styles.stepNodeWrap}
                            >
                              <View
                                style={[
                                  styles.stepCircle,
                                  {
                                    backgroundColor: isDone
                                      ? theme.success
                                      : isCurrent
                                        ? theme.primary
                                        : theme.surface,
                                    borderColor: isDone
                                      ? theme.success
                                      : isCurrent
                                        ? theme.primary
                                        : theme.border,
                                  },
                                ]}
                              >
                                {isDone ? (
                                  <MaterialCommunityIcons name="check" size={14} color="#FFFFFF" />
                                ) : (
                                  <Text
                                    style={[
                                      styles.stepNum,
                                      { color: isCurrent ? '#FFFFFF' : theme.textMuted },
                                    ]}
                                  >
                                    {item.step}
                                  </Text>
                                )}
                              </View>
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.stepLabel,
                                  {
                                    color: isCurrent
                                      ? theme.primaryAccent
                                      : isDone
                                        ? theme.text
                                        : theme.textMuted,
                                  },
                                ]}
                              >
                                {item.label}
                              </Text>
                            </Pressable>
                            {idx < REG_STEPS.length - 1 ? (
                              <View style={styles.stepConnectorCol}>
                                <View
                                  style={[
                                    styles.stepConnector,
                                    {
                                      backgroundColor:
                                        item.step < regStep ? theme.success : theme.border,
                                    },
                                  ]}
                                />
                              </View>
                            ) : null}
                          </React.Fragment>
                        );
                      })}
                    </View>

                    {/* ---------- STEP 1: Name, Mobile Number, Password ---------- */}
                    {regStep === 1 ? (
                      <Animated.View key="reg-step-1" entering={FadeIn.duration(180)}>
                        <Text style={[styles.heading, { color: theme.text }]}>
                          Create Admin Account
                        </Text>
                        <Text style={[styles.subheading, { color: theme.textSecondary }]}>
                          Enter your business name, mobile number, and password.
                        </Text>

                        <View
                          style={[
                            styles.card,
                            cardShadowStyle,
                            { backgroundColor: theme.surface, borderColor: theme.hairline },
                          ]}
                        >
                          <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                            NAME / SHOP NAME
                          </Text>
                          <View
                            style={[
                              styles.inputBox,
                              {
                                backgroundColor: theme.background,
                                borderColor: showNameErr
                                  ? theme.danger
                                  : focusedField === 'name'
                                    ? theme.primaryAccent
                                    : cleanName.length >= 2
                                      ? theme.success
                                      : theme.border,
                                borderWidth: focusedField === 'name' ? 1.5 : 1,
                              },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="storefront-outline"
                              size={19}
                              color={
                                focusedField === 'name'
                                  ? theme.primaryAccent
                                  : theme.textMuted
                              }
                            />
                            <TextInput
                              value={name}
                              onFocus={() => setFocusedField('name')}
                              onBlur={() => {
                                setFocusedField(null);
                                setTouched1((p) => ({ ...p, name: true }));
                              }}
                              onChangeText={(t) => {
                                setName(t);
                                setStep1ServerError(null);
                              }}
                              autoCapitalize="words"
                              autoComplete="name"
                              textContentType="name"
                              placeholder="e.g. Sharma General Store"
                              placeholderTextColor={theme.textMuted}
                              style={[styles.inputField, { color: theme.text }]}
                              returnKeyType="next"
                              onSubmitEditing={() => mobileInputRef.current?.focus()}
                            />
                            <ClearFieldBtn
                              visible={name.length > 0 && focusedField === 'name'}
                              onClear={() => setName('')}
                              color={theme.textMuted}
                            />
                            {cleanName.length >= 2 && focusedField !== 'name' ? (
                              <MaterialCommunityIcons
                                name="check-circle"
                                size={18}
                                color={theme.success}
                              />
                            ) : null}
                          </View>
                          {showNameErr ? (
                            <Text style={[styles.errorText, { color: theme.danger }]}>
                              Enter at least 2 characters
                            </Text>
                          ) : null}

                          <Text
                            style={[
                              styles.fieldLabel,
                              { color: theme.textMuted, marginTop: 16 },
                            ]}
                          >
                            MOBILE NUMBER
                          </Text>
                          <View
                            style={[
                              styles.inputBox,
                              {
                                backgroundColor: theme.background,
                                borderColor:
                                  showMobileErr || step1ServerError
                                    ? theme.danger
                                    : focusedField === 'mobile'
                                      ? theme.primaryAccent
                                      : isValidIndianMobile(cleanMobile)
                                        ? theme.success
                                        : theme.border,
                                borderWidth: focusedField === 'mobile' ? 1.5 : 1,
                              },
                            ]}
                          >
                            <View
                              style={[
                                styles.countryChip,
                                { backgroundColor: theme.surfaceAlt },
                              ]}
                            >
                              <Text style={[styles.countryCode, { color: theme.text }]}>
                                🇮🇳 +91
                              </Text>
                            </View>
                            <TextInput
                              ref={mobileInputRef}
                              value={mobile}
                              onFocus={() => setFocusedField('mobile')}
                              onBlur={() => {
                                setFocusedField(null);
                                setTouched1((p) => ({ ...p, mobile: true }));
                              }}
                              onChangeText={(t) => {
                                setMobile(t.replace(/\D/g, '').slice(0, 10));
                                setStep1ServerError(null);
                              }}
                              keyboardType="phone-pad"
                              autoComplete="tel"
                              textContentType="telephoneNumber"
                              maxLength={10}
                              placeholder="10-digit number"
                              placeholderTextColor={theme.textMuted}
                              style={[
                                styles.inputField,
                                tabularNumsStyle,
                                { color: theme.text },
                              ]}
                              returnKeyType="next"
                              onSubmitEditing={() => pwdInputRef.current?.focus()}
                            />
                            <ClearFieldBtn
                              visible={mobile.length > 0 && focusedField === 'mobile'}
                              onClear={() => {
                                setMobile('');
                                setStep1ServerError(null);
                              }}
                              color={theme.textMuted}
                            />
                            {isValidIndianMobile(cleanMobile) &&
                            !step1ServerError &&
                            focusedField !== 'mobile' ? (
                              <MaterialCommunityIcons
                                name="check-circle"
                                size={18}
                                color={theme.success}
                              />
                            ) : null}
                          </View>
                          {showMobileErr ? (
                            <Text style={[styles.errorText, { color: theme.danger }]}>
                              Enter a valid 10-digit mobile number (starts with 6–9)
                            </Text>
                          ) : null}

                          <Text
                            style={[
                              styles.fieldLabel,
                              { color: theme.textMuted, marginTop: 16 },
                            ]}
                          >
                            CREATE PASSWORD
                          </Text>
                          <View
                            style={[
                              styles.inputBox,
                              {
                                backgroundColor: theme.background,
                                borderColor: showPwdErr
                                  ? theme.danger
                                  : focusedField === 'password'
                                    ? theme.primaryAccent
                                    : pwdMeta.hasMinLen
                                      ? theme.success
                                      : theme.border,
                                borderWidth: focusedField === 'password' ? 1.5 : 1,
                              },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="lock-outline"
                              size={19}
                              color={
                                focusedField === 'password'
                                  ? theme.primaryAccent
                                  : theme.textMuted
                              }
                            />
                            <TextInput
                              ref={pwdInputRef}
                              value={password}
                              onFocus={() => {
                                setFocusedField('password');
                                scrollLowerFieldIntoView();
                              }}
                              onBlur={() => {
                                setFocusedField(null);
                                setTouched1((p) => ({ ...p, password: true }));
                              }}
                              onChangeText={setPassword}
                              secureTextEntry={!showRegPwd}
                              autoComplete="new-password"
                              textContentType="newPassword"
                              maxLength={64}
                              placeholder="Minimum 6 characters"
                              placeholderTextColor={theme.textMuted}
                              style={[styles.inputField, { color: theme.text }]}
                              autoCapitalize="none"
                              returnKeyType="done"
                              onSubmitEditing={() => void handleStep1Continue()}
                            />
                            <Pressable
                              onPress={() => setShowRegPwd((prev) => !prev)}
                              hitSlop={10}
                            >
                              <MaterialCommunityIcons
                                name={showRegPwd ? 'eye-off-outline' : 'eye-outline'}
                                size={19}
                                color={theme.textMuted}
                              />
                            </Pressable>
                          </View>

                          <PasswordRulePills password={password} theme={theme} />

                          {showPwdErr ? (
                            <Text style={[styles.errorText, { color: theme.danger }]}>
                              Password must be at least 6 characters
                            </Text>
                          ) : null}

                          {step1ServerError ? (
                            <View
                              style={[
                                styles.inlineAlert,
                                { backgroundColor: theme.dangerLight },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="alert-circle-outline"
                                size={18}
                                color={theme.danger}
                              />
                              <View style={styles.flexMin}>
                                <Text
                                  style={[styles.inlineAlertText, { color: theme.danger }]}
                                >
                                  {step1ServerError}
                                </Text>
                                <Pressable
                                  onPress={() => switchToAdminLogin(cleanMobile)}
                                  style={{ marginTop: 5 }}
                                >
                                  <Text
                                    style={[
                                      styles.inlineLinkText,
                                      { color: theme.primaryAccent },
                                    ]}
                                  >
                                    Login as Admin instead →
                                  </Text>
                                </Pressable>
                              </View>
                            </View>
                          ) : null}
                        </View>

                        {Platform.OS === 'android' ? (
                          <View
                            style={[
                              styles.card,
                              cardShadowStyle,
                              {
                                backgroundColor: batteryOptimizedOff
                                  ? theme.successLight
                                  : theme.surface,
                                borderColor: batteryOptimizedOff
                                  ? theme.success
                                  : theme.hairline,
                                marginBottom: 14,
                              },
                            ]}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                              <MaterialCommunityIcons
                                name={batteryOptimizedOff ? 'shield-check' : 'battery-alert-variant-outline'}
                                size={20}
                                color={batteryOptimizedOff ? theme.success : theme.primaryAccent}
                              />
                              <View style={{ flex: 1 }}>
                                <Text style={[styles.permTitle, { color: theme.text }]}>
                                  {batteryOptimizedOff
                                    ? 'Background Ring Ready'
                                    : 'Keep Cashier Rings Reliable'}
                                </Text>
                                <Text style={[styles.permDesc, { color: theme.textSecondary }]}>
                                  {batteryOptimizedOff
                                    ? 'Battery restriction is off so alerts ring even when the app is closed.'
                                    : 'Xiaomi, Vivo, Oppo & Realme phones may stop killed-app alerts. Allow unrestricted battery & Autostart.'}
                                </Text>
                              </View>
                            </View>
                            {!batteryOptimizedOff ? (
                              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                <Pressable
                                  onPress={() => void requestBatteryWhitelist()}
                                  style={[
                                    styles.secondaryActionBtn,
                                    { flex: 1, backgroundColor: theme.primaryLight, borderColor: theme.primary },
                                  ]}
                                >
                                  <Text style={[styles.secondaryActionText, { color: theme.primaryAccent }]}>
                                    Allow Battery
                                  </Text>
                                </Pressable>
                                <Pressable
                                  onPress={() => void openAppInfoSettings()}
                                  style={[
                                    styles.secondaryActionBtn,
                                    { flex: 1, backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                                  ]}
                                >
                                  <Text style={[styles.secondaryActionText, { color: theme.text }]}>
                                    Autostart / Info
                                  </Text>
                                </Pressable>
                              </View>
                            ) : null}
                          </View>
                        ) : null}

                        <Pressable
                          disabled={submitting}
                          onPress={() => void handleStep1Continue()}
                          style={({ pressed }) => [
                            styles.primaryBtn,
                            { backgroundColor: theme.primary },
                            pressed && { opacity: 0.9 },
                          ]}
                        >
                          <SubmitButtonContent
                            submitting={submitting}
                            slowHint={slowServerHint}
                            label="Continue"
                            icon="arrow-right"
                          />
                        </Pressable>

                        <Pressable
                          onPress={() => switchToAdminLogin()}
                          style={styles.footerPrompt}
                        >
                          <Text
                            style={[styles.footerPromptText, { color: theme.textSecondary }]}
                          >
                            Already have an account or pairing code?{' '}
                            <Text
                              style={{ color: theme.primaryAccent, fontFamily: FontFamily.bold }}
                            >
                              Sign In
                            </Text>
                          </Text>
                        </Pressable>
                      </Animated.View>
                    ) : null}

                    {/* ---------- STEP 2: Voice Language ---------- */}
                    {regStep === 2 ? (
                      <Animated.View key="reg-step-2" entering={FadeIn.duration(180)}>
                        <Text style={[styles.heading, { color: theme.text }]}>
                          Choose Voice Language
                        </Text>
                        <Text style={[styles.subheading, { color: theme.textSecondary }]}>
                          Tap a language to hear how payments sound on your counter.
                        </Text>

                        {/* Live Sample Phrase Banner with Speaking Status */}
                        <View
                          style={[
                            styles.voicePreviewBar,
                            {
                              backgroundColor: theme.primaryLight,
                              borderColor: isSpeaking ? theme.primaryAccent : theme.primaryMuted,
                            },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name={isSpeaking ? 'volume-high' : 'waveform'}
                            size={18}
                            color={theme.primaryAccent}
                          />
                          <Text
                            style={[styles.voicePreviewText, { color: theme.primaryAccent }]}
                            numberOfLines={1}
                          >
                            “{selectedLangObj?.samplePreview || 'Received 500 rupees on PhonePe'}”
                          </Text>
                          {isSpeaking ? (
                            <View
                              style={[
                                styles.speakingPill,
                                { backgroundColor: theme.primary },
                              ]}
                            >
                              <Text style={styles.speakingPillText}>Speaking</Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.langGrid}>
                          {languageRows.map((pair, rowIndex) => (
                            <View key={rowIndex} style={styles.langRow}>
                              {pair.map((lang) => {
                                const active = selectedLang === lang.code;
                                return (
                                  <Pressable
                                    key={lang.code}
                                    onPress={() => void handlePickLang(lang.code)}
                                    style={[
                                      styles.langCard,
                                      cardShadowStyle,
                                      {
                                        backgroundColor: active
                                          ? theme.primary
                                          : theme.surface,
                                        borderColor: active ? theme.primary : theme.hairline,
                                      },
                                    ]}
                                  >
                                    <View style={styles.langTop}>
                                      <Text
                                        numberOfLines={1}
                                        style={[
                                          styles.langNative,
                                          { color: active ? '#FFFFFF' : theme.text },
                                        ]}
                                      >
                                        {lang.nativeLabel}
                                      </Text>
                                      {active ? (
                                        <MaterialCommunityIcons
                                          name="check-circle"
                                          size={17}
                                          color="#FFFFFF"
                                        />
                                      ) : (
                                        <MaterialCommunityIcons
                                          name="volume-medium"
                                          size={16}
                                          color={theme.textMuted}
                                        />
                                      )}
                                    </View>
                                    <Text
                                      numberOfLines={1}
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
                              {pair.length === 1 ? <View style={styles.langCardSpacer} /> : null}
                            </View>
                          ))}
                        </View>

                        <View style={styles.navRow}>
                          <Pressable
                            onPress={() => setRegStep(1)}
                            style={[
                              styles.backBtn,
                              { backgroundColor: theme.surface, borderColor: theme.border },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="arrow-left"
                              size={18}
                              color={theme.textSecondary}
                            />
                          </Pressable>
                          <Pressable
                            onPress={() => setRegStep(3)}
                            style={[
                              styles.primaryBtn,
                              { flex: 1, backgroundColor: theme.primary },
                            ]}
                          >
                            <Text style={styles.primaryBtnText} numberOfLines={1}>
                              Continue ({selectedLangObj?.nativeLabel || 'Language'})
                            </Text>
                            <MaterialCommunityIcons
                              name="arrow-right"
                              size={18}
                              color="#FFFFFF"
                            />
                          </Pressable>
                        </View>
                      </Animated.View>
                    ) : null}

                    {/* ---------- STEP 3: UPI ID ---------- */}
                    {regStep === 3 ? (
                      <Animated.View key="reg-step-3" entering={FadeIn.duration(180)}>
                        <Text style={[styles.heading, { color: theme.text }]}>
                          Link Your Shop UPI
                        </Text>
                        <Text style={[styles.subheading, { color: theme.textSecondary }]}>
                          Scan your counter QR, import a saved QR image, or enter your UPI ID.
                        </Text>

                        {/* Camera Scan CTA */}
                        <Pressable
                          onPress={() => setScannerTarget('reg-upi')}
                          style={({ pressed }) => [
                            styles.scanBanner,
                            cardShadowStyle,
                            {
                              backgroundColor: theme.primaryLight,
                              borderColor: theme.primaryMuted,
                            },
                            pressed && { opacity: 0.88 },
                          ]}
                        >
                          <View
                            style={[styles.scanIconWrap, { backgroundColor: theme.primary }]}
                          >
                            <MaterialCommunityIcons
                              name="qrcode-scan"
                              size={22}
                              color="#FFFFFF"
                            />
                          </View>
                          <View style={styles.flexMin}>
                            <View style={styles.scanTitleRow}>
                              <Text
                                style={[styles.scanTitle, { color: theme.primaryAccent }]}
                              >
                                Scan Shop QR Sticker
                              </Text>
                              <View
                                style={[
                                  styles.fastestPill,
                                  { backgroundColor: theme.primary },
                                ]}
                              >
                                <Text style={styles.fastestPillText}>FASTEST</Text>
                              </View>
                            </View>
                            <Text
                              style={[styles.scanSub, { color: theme.textSecondary }]}
                            >
                              Supports PhonePe, GPay, Paytm, BharatPe &amp; Bank QRs
                            </Text>
                          </View>
                          <MaterialCommunityIcons
                            name="chevron-right"
                            size={20}
                            color={theme.primaryAccent}
                          />
                        </Pressable>

                        {/* Gallery QR Screenshot Upload */}
                        {Platform.OS !== 'web' ? (
                          <Pressable
                            disabled={pickingGallery}
                            onPress={() => void handleGalleryUpiPick()}
                            style={({ pressed }) => [
                              styles.galleryUploadRow,
                              {
                                backgroundColor: theme.surface,
                                borderColor: theme.hairline,
                              },
                              pressed && { opacity: 0.85 },
                            ]}
                          >
                            {pickingGallery ? (
                              <ActivityIndicator size="small" color={theme.primaryAccent} />
                            ) : (
                              <MaterialCommunityIcons
                                name="image-multiple-outline"
                                size={18}
                                color={theme.primaryAccent}
                              />
                            )}
                            <Text
                              style={[
                                styles.galleryUploadText,
                                { color: theme.primaryAccent },
                              ]}
                            >
                              {pickingGallery
                                ? 'Reading QR image...'
                                : 'Upload QR Screenshot from Gallery'}
                            </Text>
                          </Pressable>
                        ) : null}

                        <View style={styles.orDivider}>
                          <View style={[styles.orLine, { backgroundColor: theme.hairline }]} />
                          <Text style={[styles.orText, { color: theme.textMuted }]}>
                            OR ENTER UPI ID
                          </Text>
                          <View style={[styles.orLine, { backgroundColor: theme.hairline }]} />
                        </View>

                        <View
                          style={[
                            styles.card,
                            cardShadowStyle,
                            { backgroundColor: theme.surface, borderColor: theme.hairline },
                          ]}
                        >
                          <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                            YOUR UPI ID (VPA)
                          </Text>
                          <View
                            style={[
                              styles.inputBox,
                              {
                                backgroundColor: theme.background,
                                borderColor: showUpiErr
                                  ? theme.danger
                                  : focusedField === 'upi'
                                    ? theme.primaryAccent
                                    : upiValid
                                      ? theme.success
                                      : theme.border,
                                borderWidth: focusedField === 'upi' ? 1.5 : 1,
                              },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="at"
                              size={18}
                              color={
                                focusedField === 'upi'
                                  ? theme.primaryAccent
                                  : theme.textMuted
                              }
                            />
                            <TextInput
                              value={upiId}
                              onFocus={() => setFocusedField('upi')}
                              onBlur={() => setFocusedField(null)}
                              onChangeText={(val) => {
                                setUpiId(val);
                                setRawQrUri(undefined);
                                setStep3Submitted(false);
                              }}
                              autoCapitalize="none"
                              autoCorrect={false}
                              keyboardType="email-address"
                              placeholder="yourshop@ybl / @okaxis / @paytm"
                              placeholderTextColor={theme.textMuted}
                              style={[styles.inputField, { color: theme.text }]}
                              returnKeyType="done"
                              onSubmitEditing={handleStep3Continue}
                            />
                            <ClearFieldBtn
                              visible={upiId.length > 0 && focusedField === 'upi'}
                              onClear={() => {
                                setUpiId('');
                                setRawQrUri(undefined);
                                setStep3Submitted(false);
                              }}
                              color={theme.textMuted}
                            />
                            {upiValid && focusedField !== 'upi' ? (
                              <MaterialCommunityIcons
                                name="check-circle"
                                size={18}
                                color={theme.success}
                              />
                            ) : null}
                          </View>

                          {showQuickHandleChips ? (
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              style={{ marginTop: 10 }}
                            >
                              <View style={styles.handleChipsRow}>
                                {QUICK_VPA_HANDLES.map((suffix) => (
                                  <Pressable
                                    key={suffix}
                                    onPress={() => {
                                      void Haptics.selectionAsync().catch(() => {});
                                      setUpiId(`${cleanUpi}${suffix}`);
                                    }}
                                    style={[
                                      styles.handleChip,
                                      { backgroundColor: theme.primaryLight },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.handleChipText,
                                        { color: theme.primaryAccent },
                                      ]}
                                    >
                                      {suffix}
                                    </Text>
                                  </Pressable>
                                ))}
                              </View>
                            </ScrollView>
                          ) : null}

                          {showUpiErr ? (
                            <Text style={[styles.errorText, { color: theme.danger }]}>
                              Enter a valid UPI ID (e.g. store@ybl or merchant@okaxis)
                            </Text>
                          ) : inferredProvider && providerBrand && upiValid ? (
                            <View
                              style={[
                                styles.detectedBadge,
                                { backgroundColor: providerBrand.bg },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="check-decagram"
                                size={15}
                                color={providerBrand.color}
                              />
                              <Text
                                style={[
                                  styles.detectedBadgeText,
                                  { color: providerBrand.color },
                                ]}
                              >
                                {inferredProvider.label} QR Verified
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.navRow}>
                          <Pressable
                            onPress={() => setRegStep(2)}
                            style={[
                              styles.backBtn,
                              { backgroundColor: theme.surface, borderColor: theme.border },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="arrow-left"
                              size={18}
                              color={theme.textSecondary}
                            />
                          </Pressable>
                          <Pressable
                            onPress={handleStep3Continue}
                            style={[
                              styles.primaryBtn,
                              { flex: 1, backgroundColor: theme.primary },
                            ]}
                          >
                            <Text style={styles.primaryBtnText}>Continue</Text>
                            <MaterialCommunityIcons
                              name="arrow-right"
                              size={18}
                              color="#FFFFFF"
                            />
                          </Pressable>
                        </View>
                      </Animated.View>
                    ) : null}

                    {/* ---------- STEP 4: Permissions & Audio Test ---------- */}
                    {regStep === 4 ? (
                      <Animated.View key="reg-step-4" entering={FadeIn.duration(180)}>
                        <Text style={[styles.heading, { color: theme.text }]}>
                          Enable Voice Permissions
                        </Text>
                        <Text style={[styles.subheading, { color: theme.textSecondary }]}>
                          Allow notification access so BOL PAISA announces incoming payments instantly.
                        </Text>

                        {/* Privacy Trust Strip */}
                        <View
                          style={[
                            styles.trustStrip,
                            { backgroundColor: theme.successLight },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="shield-lock-outline"
                            size={17}
                            color={theme.success}
                          />
                          <Text style={[styles.trustStripText, { color: theme.success }]}>
                            100% Private: Personal chats, OTPs &amp; bank debits are never read or stored.
                          </Text>
                        </View>

                        {/* Notification Access Card */}
                        <View
                          style={[
                            styles.card,
                            cardShadowStyle,
                            {
                              backgroundColor: theme.surface,
                              borderColor: theme.hairline,
                              marginBottom: 12,
                            },
                          ]}
                        >
                          <View style={styles.permHeader}>
                            <View
                              style={[
                                styles.permIconWrap,
                                {
                                  backgroundColor: notificationPermGranted
                                    ? theme.successLight
                                    : theme.primaryLight,
                                },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name={
                                  notificationPermGranted
                                    ? 'bell-check-outline'
                                    : 'bell-ring-outline'
                                }
                                size={21}
                                color={
                                  notificationPermGranted
                                    ? theme.success
                                    : theme.primaryAccent
                                }
                              />
                            </View>
                            <View style={styles.flexMin}>
                              <Text style={[styles.permTitle, { color: theme.text }]}>
                                Notification Access
                              </Text>
                              <Text style={[styles.permDesc, { color: theme.textSecondary }]}>
                                Required on Admin phone to announce UPI credits
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.statusPill,
                                {
                                  backgroundColor: notificationPermGranted
                                    ? theme.successLight
                                    : theme.warningLight,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.statusPillText,
                                  {
                                    color: notificationPermGranted
                                      ? theme.success
                                      : theme.warning,
                                  },
                                ]}
                              >
                                {notificationPermGranted ? 'Granted' : 'Required'}
                              </Text>
                            </View>
                          </View>

                          {!notificationPermGranted ? (
                            <View style={{ marginTop: 12, gap: 8 }}>
                              <Text style={[styles.permTipText, { color: theme.textMuted }]}>
                                Tip: Find BOL PAISA in the list and switch ON Allow notification access.
                              </Text>
                              <Pressable
                                onPress={() => void openAndroidNotificationSettings()}
                                style={[
                                  styles.secondaryActionBtn,
                                  { backgroundColor: theme.primaryLight },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.secondaryActionText,
                                    { color: theme.primaryAccent },
                                  ]}
                                >
                                  Allow Notification Access
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => void openAppInfoSettings()}
                                style={[
                                  styles.secondaryActionBtn,
                                  { backgroundColor: theme.background },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.secondaryActionText,
                                    { color: theme.textSecondary },
                                  ]}
                                >
                                  APK Restricted Settings? App Info → ⋮
                                </Text>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>

                        {/* Background Battery Card */}
                        {Platform.OS === 'android' ? (
                          <View
                            style={[
                              styles.card,
                              cardShadowStyle,
                              {
                                backgroundColor: theme.surface,
                                borderColor: theme.hairline,
                                marginBottom: 14,
                              },
                            ]}
                          >
                            <View style={styles.permHeader}>
                              <View
                                style={[
                                  styles.permIconWrap,
                                  {
                                    backgroundColor: batteryOptimizedOff
                                      ? theme.successLight
                                      : theme.primaryLight,
                                  },
                                ]}
                              >
                                <MaterialCommunityIcons
                                  name="battery-check-outline"
                                  size={21}
                                  color={
                                    batteryOptimizedOff
                                      ? theme.success
                                      : theme.primaryAccent
                                  }
                                />
                              </View>
                              <View style={styles.flexMin}>
                                <Text style={[styles.permTitle, { color: theme.text }]}>
                                  Background Sync
                                </Text>
                                <Text style={[styles.permDesc, { color: theme.textSecondary }]}>
                                  Rings even when screen is locked
                                </Text>
                              </View>
                              <View
                                style={[
                                  styles.statusPill,
                                  {
                                    backgroundColor: batteryOptimizedOff
                                      ? theme.successLight
                                      : theme.surfaceAlt,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.statusPillText,
                                    {
                                      color: batteryOptimizedOff
                                        ? theme.success
                                        : theme.textMuted,
                                    },
                                  ]}
                                >
                                  {batteryOptimizedOff ? 'Allowed' : 'Recommended'}
                                </Text>
                              </View>
                            </View>

                            {!batteryOptimizedOff ? (
                              <Pressable
                                onPress={() => void requestBatteryWhitelist()}
                                style={[
                                  styles.secondaryActionBtn,
                                  { marginTop: 12, backgroundColor: theme.primaryLight },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.secondaryActionText,
                                    { color: theme.primaryAccent },
                                  ]}
                                >
                                  Keep Active in Background
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        ) : null}

                        {/* Inline password prompt only if OEM killed app during Android Settings return */}
                        {needsPasswordReentry ? (
                          <View
                            style={[
                              styles.card,
                              cardShadowStyle,
                              {
                                backgroundColor: theme.surface,
                                borderColor: theme.primaryMuted,
                                marginBottom: 14,
                              },
                            ]}
                          >
                            <Text style={[styles.fieldLabel, { color: theme.primaryAccent }]}>
                              CONFIRM ADMIN PASSWORD
                            </Text>
                            <View
                              style={[
                                styles.inputBox,
                                {
                                  backgroundColor: theme.background,
                                  borderColor:
                                    focusedField === 'step4Pwd'
                                      ? theme.primaryAccent
                                      : theme.border,
                                  borderWidth: focusedField === 'step4Pwd' ? 1.5 : 1,
                                },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="lock-outline"
                                size={18}
                                color={theme.textMuted}
                              />
                              <TextInput
                                value={password}
                                onFocus={() => {
                                  setFocusedField('step4Pwd');
                                  scrollLowerFieldIntoView();
                                }}
                                onBlur={() => setFocusedField(null)}
                                onChangeText={setPassword}
                                secureTextEntry={!showRegPwd}
                                placeholder="Re-enter 6+ character password"
                                placeholderTextColor={theme.textMuted}
                                style={[styles.inputField, { color: theme.text }]}
                                autoCapitalize="none"
                              />
                              <Pressable onPress={() => setShowRegPwd((p) => !p)} hitSlop={10}>
                                <MaterialCommunityIcons
                                  name={showRegPwd ? 'eye-off-outline' : 'eye-outline'}
                                  size={18}
                                  color={theme.textMuted}
                                />
                              </Pressable>
                            </View>
                          </View>
                        ) : null}

                        {/* Summary & Live Sound Test Card */}
                        <View
                          style={[
                            styles.summaryBox,
                            { backgroundColor: theme.surfaceAlt, borderColor: theme.hairline },
                          ]}
                        >
                          <View style={styles.summaryTopRow}>
                            <View style={styles.flexMin}>
                              <Text style={[styles.summaryTitle, { color: theme.textMuted }]}>
                                READY TO ACTIVATE
                              </Text>
                              <Text
                                style={[styles.summaryLine, { color: theme.text }]}
                                numberOfLines={1}
                              >
                                {cleanName} • +91 {cleanMobile}
                              </Text>
                              <Text
                                style={[styles.summarySub, { color: theme.primaryAccent }]}
                                numberOfLines={1}
                              >
                                {cleanUpi} • {selectedLangObj?.nativeLabel}
                              </Text>
                            </View>
                            <Pressable
                              onPress={() => {
                                void Haptics.selectionAsync().catch(() => {});
                                testSampleAnnouncement();
                              }}
                              style={[
                                styles.testVoicePill,
                                {
                                  backgroundColor: isSpeaking
                                    ? theme.primary
                                    : theme.primaryLight,
                                },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="volume-high"
                                size={15}
                                color={isSpeaking ? '#FFFFFF' : theme.primaryAccent}
                              />
                              <Text
                                style={[
                                  styles.testVoiceText,
                                  { color: isSpeaking ? '#FFFFFF' : theme.primaryAccent },
                                ]}
                              >
                                {isSpeaking ? 'Playing...' : 'Test Sound'}
                              </Text>
                            </Pressable>
                          </View>

                          {lowVolumeWarning ? (
                            <View style={styles.volumeWarnRow}>
                              <MaterialCommunityIcons
                                name="volume-low"
                                size={15}
                                color={theme.warning}
                              />
                              <Text
                                style={[styles.volumeWarnText, { color: theme.warning }]}
                              >
                                {volumeDndBlocked
                                  ? 'Do Not Disturb is active — allow Soundbox alerts.'
                                  : `Media volume is ${mediaVolumePercent}% — Soundbox auto-boost handles alerts.`}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.navRow}>
                          <Pressable
                            onPress={() => setRegStep(3)}
                            style={[
                              styles.backBtn,
                              { backgroundColor: theme.surface, borderColor: theme.border },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="arrow-left"
                              size={18}
                              color={theme.textSecondary}
                            />
                          </Pressable>
                          <Pressable
                            disabled={submitting}
                            onPress={() => void handleCompleteRegistration()}
                            style={[
                              styles.primaryBtn,
                              { flex: 1, backgroundColor: theme.primary },
                            ]}
                          >
                            <SubmitButtonContent
                              submitting={submitting}
                              slowHint={slowServerHint}
                              label="Start Soundbox"
                              icon="check"
                            />
                          </Pressable>
                        </View>
                      </Animated.View>
                    ) : null}
                  </Animated.View>
                ) : (
                  /* ==================== LOGIN FLOW (ADMIN & CASHIER) ==================== */
                  <Animated.View entering={FadeIn.duration(180)}>
                    <Text style={[styles.heading, { color: theme.text }]}>
                      Welcome Back
                    </Text>
                    <Text style={[styles.subheading, { color: theme.textSecondary }]}>
                      Select your role to connect to your Soundbox shop account.
                    </Text>

                    {/* Role Selector Cards */}
                    <View style={styles.roleRow}>
                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setLoginRole('admin');
                          setLoginError(null);
                        }}
                        style={[
                          styles.roleCard,
                          cardShadowStyle,
                          {
                            backgroundColor:
                              loginRole === 'admin' ? theme.primaryLight : theme.surface,
                            borderColor:
                              loginRole === 'admin' ? theme.primary : theme.hairline,
                          },
                        ]}
                      >
                        <View style={styles.roleCardTop}>
                          <View
                            style={[
                              styles.roleIcon,
                              {
                                backgroundColor:
                                  loginRole === 'admin'
                                    ? theme.primary
                                    : theme.surfaceAlt,
                              },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="shield-account-outline"
                              size={20}
                              color={
                                loginRole === 'admin' ? '#FFFFFF' : theme.textSecondary
                              }
                            />
                          </View>
                          {loginRole === 'admin' ? (
                            <MaterialCommunityIcons
                              name="check-circle"
                              size={18}
                              color={theme.primaryAccent}
                            />
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.roleTitle,
                            {
                              color:
                                loginRole === 'admin'
                                  ? theme.primaryAccent
                                  : theme.text,
                            },
                          ]}
                        >
                          Admin
                        </Text>
                        <Text style={[styles.roleSub, { color: theme.textMuted }]}>
                          Mobile &amp; Password
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setLoginRole('cashier');
                          setLoginError(null);
                          setForgotError(null);
                        }}
                        style={[
                          styles.roleCard,
                          cardShadowStyle,
                          {
                            backgroundColor:
                              loginRole === 'cashier' ? theme.primaryLight : theme.surface,
                            borderColor:
                              loginRole === 'cashier' ? theme.primary : theme.hairline,
                          },
                        ]}
                      >
                        <View style={styles.roleCardTop}>
                          <View
                            style={[
                              styles.roleIcon,
                              {
                                backgroundColor:
                                  loginRole === 'cashier'
                                    ? theme.primary
                                    : theme.surfaceAlt,
                              },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name="cellphone-link"
                              size={20}
                              color={
                                loginRole === 'cashier' ? '#FFFFFF' : theme.textSecondary
                              }
                            />
                          </View>
                          {loginRole === 'cashier' ? (
                            <MaterialCommunityIcons
                              name="check-circle"
                              size={18}
                              color={theme.primaryAccent}
                            />
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.roleTitle,
                            {
                              color:
                                loginRole === 'cashier'
                                  ? theme.primaryAccent
                                  : theme.text,
                            },
                          ]}
                        >
                          Cashier
                        </Text>
                        <Text style={[styles.roleSub, { color: theme.textMuted }]}>
                          6-Digit Pairing Code
                        </Text>
                      </Pressable>
                    </View>

                    {loginRole === 'admin' ? (
                      adminSubMode === 'signin' ? (
                        /* ---------- ADMIN SIGN IN ---------- */
                        <Animated.View key="admin-signin" entering={FadeIn.duration(180)}>
                          <View
                            style={[
                              styles.card,
                              cardShadowStyle,
                              { backgroundColor: theme.surface, borderColor: theme.hairline },
                            ]}
                          >
                            <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                              REGISTERED MOBILE NUMBER
                            </Text>
                            <View
                              style={[
                                styles.inputBox,
                                {
                                  backgroundColor: theme.background,
                                  borderColor: showLoginMobileErr
                                    ? theme.danger
                                    : focusedField === 'loginMobile'
                                      ? theme.primaryAccent
                                      : isValidIndianMobile(cleanLoginMobile)
                                        ? theme.success
                                        : theme.border,
                                  borderWidth: focusedField === 'loginMobile' ? 1.5 : 1,
                                },
                              ]}
                            >
                              <View
                                style={[
                                  styles.countryChip,
                                  { backgroundColor: theme.surfaceAlt },
                                ]}
                              >
                                <Text style={[styles.countryCode, { color: theme.text }]}>
                                  🇮🇳 +91
                                </Text>
                              </View>
                              <TextInput
                                value={loginMobile}
                                onFocus={() => setFocusedField('loginMobile')}
                                onBlur={() => setFocusedField(null)}
                                onChangeText={(t) => {
                                  setLoginMobile(t.replace(/\D/g, '').slice(0, 10));
                                  setLoginError(null);
                                }}
                                keyboardType="phone-pad"
                                autoComplete="tel"
                                textContentType="telephoneNumber"
                                maxLength={10}
                                placeholder="10-digit mobile number"
                                placeholderTextColor={theme.textMuted}
                                style={[
                                  styles.inputField,
                                  tabularNumsStyle,
                                  { color: theme.text },
                                ]}
                                returnKeyType="next"
                                onSubmitEditing={() => loginPwdInputRef.current?.focus()}
                              />
                              <ClearFieldBtn
                                visible={
                                  loginMobile.length > 0 && focusedField === 'loginMobile'
                                }
                                onClear={() => {
                                  setLoginMobile('');
                                  setLoginError(null);
                                }}
                                color={theme.textMuted}
                              />
                            </View>
                            {showLoginMobileErr ? (
                              <Text style={[styles.errorText, { color: theme.danger }]}>
                                Enter a valid 10-digit mobile number
                              </Text>
                            ) : null}

                            <View style={[styles.labelActionRow, { marginTop: 16 }]}>
                              <Text
                                style={[
                                  styles.fieldLabel,
                                  { color: theme.textMuted, marginBottom: 0 },
                                ]}
                              >
                                PASSWORD
                              </Text>
                              <Pressable onPress={openForgotPasswordFlow} hitSlop={8}>
                                <Text
                                  style={[
                                    styles.forgotLinkText,
                                    { color: theme.primaryAccent },
                                  ]}
                                >
                                  Forgot Password?
                                </Text>
                              </Pressable>
                            </View>
                            <View
                              style={[
                                styles.inputBox,
                                {
                                  marginTop: 7,
                                  backgroundColor: theme.background,
                                  borderColor: showLoginPwdErr
                                    ? theme.danger
                                    : focusedField === 'loginPassword'
                                      ? theme.primaryAccent
                                      : theme.border,
                                  borderWidth: focusedField === 'loginPassword' ? 1.5 : 1,
                                },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="lock-outline"
                                size={19}
                                color={
                                  focusedField === 'loginPassword'
                                    ? theme.primaryAccent
                                    : theme.textMuted
                                }
                              />
                              <TextInput
                                ref={loginPwdInputRef}
                                value={loginPassword}
                                onFocus={() => {
                                  setFocusedField('loginPassword');
                                  scrollLowerFieldIntoView();
                                }}
                                onBlur={() => setFocusedField(null)}
                                onChangeText={(t) => {
                                  setLoginPassword(t);
                                  setLoginError(null);
                                }}
                                secureTextEntry={!showLoginPwd}
                                autoComplete="current-password"
                                textContentType="password"
                                maxLength={64}
                                placeholder="Enter your password"
                                placeholderTextColor={theme.textMuted}
                                style={[styles.inputField, { color: theme.text }]}
                                autoCapitalize="none"
                                returnKeyType="done"
                                onSubmitEditing={() => void handleAdminLogin()}
                              />
                              <Pressable
                                onPress={() => setShowLoginPwd((prev) => !prev)}
                                hitSlop={10}
                              >
                                <MaterialCommunityIcons
                                  name={showLoginPwd ? 'eye-off-outline' : 'eye-outline'}
                                  size={19}
                                  color={theme.textMuted}
                                />
                              </Pressable>
                            </View>
                            {showLoginPwdErr ? (
                              <Text style={[styles.errorText, { color: theme.danger }]}>
                                Enter your 6+ character password
                              </Text>
                            ) : null}

                            {loginError ? (
                              <View
                                style={[
                                  styles.inlineAlert,
                                  { backgroundColor: theme.dangerLight },
                                ]}
                              >
                                <MaterialCommunityIcons
                                  name="alert-circle-outline"
                                  size={17}
                                  color={theme.danger}
                                />
                                <Text
                                  style={[styles.inlineAlertText, { color: theme.danger }]}
                                >
                                  {loginError}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <Pressable
                            disabled={submitting}
                            onPress={() => void handleAdminLogin()}
                            style={({ pressed }) => [
                              styles.primaryBtn,
                              { backgroundColor: theme.primary },
                              pressed && { opacity: 0.9 },
                            ]}
                          >
                            <SubmitButtonContent
                              submitting={submitting}
                              slowHint={slowServerHint}
                              label="Login as Admin"
                              icon="arrow-right"
                            />
                          </Pressable>

                          <Pressable
                            onPress={() => {
                              setEntryMode('register');
                              setRegStep(1);
                              setLoginError(null);
                            }}
                            style={styles.footerPrompt}
                          >
                            <Text
                              style={[styles.footerPromptText, { color: theme.textSecondary }]}
                            >
                              New merchant?{' '}
                              <Text
                                style={{
                                  color: theme.primaryAccent,
                                  fontFamily: FontFamily.bold,
                                }}
                              >
                                Register Shop
                              </Text>
                            </Text>
                          </Pressable>
                        </Animated.View>
                      ) : adminSubMode === 'forgot-request' ? (
                        /* ---------- FORGOT PASSWORD STEP 1 ---------- */
                        <Animated.View key="admin-forgot-1" entering={FadeIn.duration(180)}>
                          <View
                            style={[
                              styles.card,
                              cardShadowStyle,
                              { backgroundColor: theme.surface, borderColor: theme.hairline },
                            ]}
                          >
                            <Text style={[styles.resetCardTitle, { color: theme.text }]}>
                              Reset Admin Password
                            </Text>
                            <Text
                              style={[styles.resetCardSub, { color: theme.textSecondary }]}
                            >
                              Enter your registered 10-digit Admin mobile number.
                            </Text>

                            <Text
                              style={[
                                styles.fieldLabel,
                                { color: theme.textMuted, marginTop: 14 },
                              ]}
                            >
                              REGISTERED MOBILE NUMBER
                            </Text>
                            <View
                              style={[
                                styles.inputBox,
                                {
                                  backgroundColor: theme.background,
                                  borderColor:
                                    focusedField === 'forgotPhone'
                                      ? theme.primaryAccent
                                      : theme.border,
                                  borderWidth: focusedField === 'forgotPhone' ? 1.5 : 1,
                                },
                              ]}
                            >
                              <View
                                style={[
                                  styles.countryChip,
                                  { backgroundColor: theme.surfaceAlt },
                                ]}
                              >
                                <Text style={[styles.countryCode, { color: theme.text }]}>
                                  🇮🇳 +91
                                </Text>
                              </View>
                              <TextInput
                                value={forgotPhone}
                                onFocus={() => setFocusedField('forgotPhone')}
                                onBlur={() => setFocusedField(null)}
                                onChangeText={(t) => {
                                  setForgotPhone(t.replace(/\D/g, '').slice(0, 10));
                                  setForgotError(null);
                                }}
                                keyboardType="phone-pad"
                                maxLength={10}
                                placeholder="10-digit mobile number"
                                placeholderTextColor={theme.textMuted}
                                style={[
                                  styles.inputField,
                                  tabularNumsStyle,
                                  { color: theme.text },
                                ]}
                                returnKeyType="done"
                                onSubmitEditing={() => void handleRequestForgotReset()}
                              />
                            </View>

                            {forgotError ? (
                              <View
                                style={[
                                  styles.inlineAlert,
                                  { backgroundColor: theme.dangerLight },
                                ]}
                              >
                                <MaterialCommunityIcons
                                  name="alert-circle-outline"
                                  size={17}
                                  color={theme.danger}
                                />
                                <Text
                                  style={[styles.inlineAlertText, { color: theme.danger }]}
                                >
                                  {forgotError}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <Pressable
                            disabled={submitting}
                            onPress={() => void handleRequestForgotReset()}
                            style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
                          >
                            <SubmitButtonContent
                              submitting={submitting}
                              slowHint={slowServerHint}
                              label="Verify Account"
                              icon="arrow-right"
                            />
                          </Pressable>

                          <Pressable
                            onPress={() => {
                              setAdminSubMode('signin');
                              setForgotError(null);
                            }}
                            style={styles.footerPrompt}
                          >
                            <Text
                              style={[
                                styles.footerPromptText,
                                { color: theme.primaryAccent, fontFamily: FontFamily.bold },
                              ]}
                            >
                              ← Back to Admin Login
                            </Text>
                          </Pressable>
                        </Animated.View>
                      ) : (
                        /* ---------- FORGOT PASSWORD STEP 2 ---------- */
                        <Animated.View key="admin-forgot-2" entering={FadeIn.duration(180)}>
                          <View
                            style={[
                              styles.card,
                              cardShadowStyle,
                              { backgroundColor: theme.surface, borderColor: theme.hairline },
                            ]}
                          >
                            <View style={styles.labelActionRow}>
                              <Text style={[styles.resetCardTitle, { color: theme.text }]}>
                                +91 {cleanForgotPhone}
                              </Text>
                              <Pressable onPress={() => setAdminSubMode('forgot-request')}>
                                <Text
                                  style={[
                                    styles.forgotLinkText,
                                    { color: theme.primaryAccent },
                                  ]}
                                >
                                  Change
                                </Text>
                              </Pressable>
                            </View>
                            <Text
                              style={[styles.resetCardSub, { color: theme.textSecondary }]}
                            >
                              {resetMode === 'otp'
                                ? 'Enter the SMS verification code and choose a new password.'
                                : 'Verify ownership by scanning or entering your registered Shop UPI ID.'}
                            </Text>

                            {forgotOtpPreview ? (
                              <Text
                                style={[
                                  styles.helperText,
                                  { color: theme.primaryAccent, marginTop: 6 },
                                ]}
                              >
                                Dev OTP Preview: {forgotOtpPreview}
                              </Text>
                            ) : null}

                            {resetMode === 'otp' ? (
                              <>
                                <Text
                                  style={[
                                    styles.fieldLabel,
                                    { color: theme.textMuted, marginTop: 14 },
                                  ]}
                                >
                                  6-DIGIT OTP
                                </Text>
                                <View
                                  style={[
                                    styles.inputBox,
                                    {
                                      backgroundColor: theme.background,
                                      borderColor:
                                        focusedField === 'forgotVerify'
                                          ? theme.primaryAccent
                                          : theme.border,
                                      borderWidth: focusedField === 'forgotVerify' ? 1.5 : 1,
                                    },
                                  ]}
                                >
                                  <MaterialCommunityIcons
                                    name="message-processing-outline"
                                    size={18}
                                    color={theme.textMuted}
                                  />
                                  <TextInput
                                    value={forgotOtp}
                                    onFocus={() => setFocusedField('forgotVerify')}
                                    onBlur={() => setFocusedField(null)}
                                    onChangeText={(t) => {
                                      setForgotOtp(t.replace(/\D/g, '').slice(0, 6));
                                      setForgotError(null);
                                    }}
                                    keyboardType="number-pad"
                                    maxLength={6}
                                    placeholder="6-digit OTP"
                                    placeholderTextColor={theme.textMuted}
                                    style={[
                                      styles.inputField,
                                      tabularNumsStyle,
                                      { color: theme.text },
                                    ]}
                                    returnKeyType="next"
                                    onSubmitEditing={() => forgotPwdInputRef.current?.focus()}
                                  />
                                </View>
                              </>
                            ) : (
                              <>
                                <Text
                                  style={[
                                    styles.fieldLabel,
                                    { color: theme.textMuted, marginTop: 14 },
                                  ]}
                                >
                                  REGISTERED SHOP UPI ID (OR SCAN QR)
                                </Text>
                                <View
                                  style={[
                                    styles.inputBox,
                                    {
                                      backgroundColor: theme.background,
                                      borderColor:
                                        focusedField === 'forgotVerify'
                                          ? theme.primaryAccent
                                          : theme.border,
                                      borderWidth: focusedField === 'forgotVerify' ? 1.5 : 1,
                                    },
                                  ]}
                                >
                                  <MaterialCommunityIcons
                                    name="at"
                                    size={18}
                                    color={theme.textMuted}
                                  />
                                  <TextInput
                                    value={forgotVpa}
                                    onFocus={() => setFocusedField('forgotVerify')}
                                    onBlur={() => setFocusedField(null)}
                                    onChangeText={(t) => {
                                      setForgotVpa(t);
                                      setForgotError(null);
                                    }}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    keyboardType="email-address"
                                    placeholder="yourshop@ybl"
                                    placeholderTextColor={theme.textMuted}
                                    style={[styles.inputField, { color: theme.text }]}
                                    returnKeyType="next"
                                    onSubmitEditing={() => forgotPwdInputRef.current?.focus()}
                                  />
                                  <Pressable
                                    onPress={() => setScannerTarget('forgot-vpa')}
                                    hitSlop={10}
                                    style={[
                                      styles.inlineScanChip,
                                      { backgroundColor: theme.primaryLight },
                                    ]}
                                  >
                                    <MaterialCommunityIcons
                                      name="qrcode-scan"
                                      size={16}
                                      color={theme.primaryAccent}
                                    />
                                  </Pressable>
                                </View>
                              </>
                            )}

                            <Text
                              style={[
                                styles.fieldLabel,
                                { color: theme.textMuted, marginTop: 16 },
                              ]}
                            >
                              NEW PASSWORD
                            </Text>
                            <View
                              style={[
                                styles.inputBox,
                                {
                                  backgroundColor: theme.background,
                                  borderColor:
                                    focusedField === 'forgotNewPwd'
                                      ? theme.primaryAccent
                                      : theme.border,
                                  borderWidth: focusedField === 'forgotNewPwd' ? 1.5 : 1,
                                },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="lock-reset"
                                size={19}
                                color={theme.textMuted}
                              />
                              <TextInput
                                ref={forgotPwdInputRef}
                                value={forgotNewPwd}
                                onFocus={() => {
                                  setFocusedField('forgotNewPwd');
                                  scrollLowerFieldIntoView();
                                }}
                                onBlur={() => setFocusedField(null)}
                                onChangeText={(t) => {
                                  setForgotNewPwd(t);
                                  setForgotError(null);
                                }}
                                secureTextEntry={!showForgotPwd}
                                maxLength={64}
                                placeholder="Minimum 6 characters"
                                placeholderTextColor={theme.textMuted}
                                style={[styles.inputField, { color: theme.text }]}
                                autoCapitalize="none"
                                returnKeyType="done"
                                onSubmitEditing={() => void handleSubmitForgotReset()}
                              />
                              <Pressable
                                onPress={() => setShowForgotPwd((p) => !p)}
                                hitSlop={10}
                              >
                                <MaterialCommunityIcons
                                  name={showForgotPwd ? 'eye-off-outline' : 'eye-outline'}
                                  size={19}
                                  color={theme.textMuted}
                                />
                              </Pressable>
                            </View>

                            <PasswordRulePills password={forgotNewPwd} theme={theme} />

                            {forgotError ? (
                              <View
                                style={[
                                  styles.inlineAlert,
                                  { backgroundColor: theme.dangerLight },
                                ]}
                              >
                                <MaterialCommunityIcons
                                  name="alert-circle-outline"
                                  size={17}
                                  color={theme.danger}
                                />
                                <Text
                                  style={[styles.inlineAlertText, { color: theme.danger }]}
                                >
                                  {forgotError}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <Pressable
                            disabled={submitting}
                            onPress={() => void handleSubmitForgotReset()}
                            style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
                          >
                            <SubmitButtonContent
                              submitting={submitting}
                              slowHint={slowServerHint}
                              label="Reset Password & Sign In"
                              icon="check"
                            />
                          </Pressable>

                          <Pressable
                            onPress={() => {
                              setAdminSubMode('signin');
                              setForgotError(null);
                            }}
                            style={styles.footerPrompt}
                          >
                            <Text
                              style={[
                                styles.footerPromptText,
                                { color: theme.primaryAccent, fontFamily: FontFamily.bold },
                              ]}
                            >
                              ← Back to Admin Login
                            </Text>
                          </Pressable>
                        </Animated.View>
                      )
                    ) : (
                      /* ---------- CASHIER LOGIN (Segmented 6-Box Pairing Code) ---------- */
                      <Animated.View key="cashier-login" entering={FadeIn.duration(180)}>
                        <View
                          style={[
                            styles.card,
                            cardShadowStyle,
                            { backgroundColor: theme.surface, borderColor: theme.hairline },
                          ]}
                        >
                          <View style={styles.pairingHeaderRow}>
                            <Text
                              style={[
                                styles.fieldLabel,
                                { color: theme.textMuted, marginBottom: 0 },
                              ]}
                            >
                              6-DIGIT PAIRING CODE
                            </Text>
                            <Pressable
                              onPress={() => void handlePastePairingCode()}
                              style={[
                                styles.pasteChip,
                                { backgroundColor: theme.primaryLight },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="content-paste"
                                size={13}
                                color={theme.primaryAccent}
                              />
                              <Text
                                style={[
                                  styles.pasteChipText,
                                  { color: theme.primaryAccent },
                                ]}
                              >
                                Paste
                              </Text>
                            </Pressable>
                          </View>

                          {/* 6-Digit Visual Segmented Boxes + Overlaid Invisible Input */}
                          <View style={styles.otpContainer}>
                            <View pointerEvents="none" style={styles.otpBoxesRow}>
                              {[0, 1, 2, 3, 4, 5].map((index) => {
                                const digit = pairingCode[index] || '';
                                const isActiveCell =
                                  focusedField === 'pairing' &&
                                  (pairingCode.length === index ||
                                    (pairingCode.length === 6 && index === 5));
                                const filled = digit.length > 0;
                                return (
                                  <View
                                    key={index}
                                    style={[
                                      styles.otpBox,
                                      {
                                        backgroundColor: filled
                                          ? theme.primaryLight
                                          : theme.background,
                                        borderColor: loginError
                                          ? theme.danger
                                          : isActiveCell
                                            ? theme.primaryAccent
                                            : filled
                                              ? theme.primaryMuted
                                              : theme.border,
                                        borderWidth: isActiveCell ? 2 : 1,
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.otpDigit,
                                        tabularNumsStyle,
                                        {
                                          color: filled
                                            ? theme.primaryAccent
                                            : theme.textMuted,
                                        },
                                      ]}
                                    >
                                      {digit || (isActiveCell ? '|' : '•')}
                                    </Text>
                                  </View>
                                );
                              })}
                            </View>

                            <TextInput
                              ref={pairingInputRef}
                              value={pairingCode}
                              onFocus={() => {
                                setFocusedField('pairing');
                                scrollLowerFieldIntoView();
                              }}
                              onBlur={() => setFocusedField(null)}
                              onChangeText={(t) => {
                                setPairingCode(t.replace(/\D/g, '').slice(0, 6));
                                setLoginError(null);
                              }}
                              keyboardType="number-pad"
                              maxLength={6}
                              caretHidden
                              importantForAutofill="no"
                              autoComplete="off"
                              spellCheck={false}
                              autoCorrect={false}
                              disableFullscreenUI
                              selectionColor="transparent"
                              underlineColorAndroid="transparent"
                              style={styles.hiddenOtpInput}
                            />
                          </View>

                          <Text style={[styles.helperText, { color: theme.textMuted }]}>
                            Ask your shop Admin for the 6-digit code in Settings → Shop &amp; Cashier Devices. Connects automatically after entering 6 digits.
                          </Text>

                          {loginError ? (
                            <View
                              style={[
                                styles.inlineAlert,
                                { backgroundColor: theme.dangerLight },
                              ]}
                            >
                              <MaterialCommunityIcons
                                name="alert-circle-outline"
                                size={17}
                                color={theme.danger}
                              />
                              <Text
                                style={[styles.inlineAlertText, { color: theme.danger }]}
                              >
                                {loginError}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {Platform.OS === 'android' ? (
                          <View
                            style={[
                              styles.card,
                              cardShadowStyle,
                              {
                                backgroundColor: batteryOptimizedOff
                                  ? theme.successLight
                                  : theme.surface,
                                borderColor: batteryOptimizedOff
                                  ? theme.success
                                  : theme.hairline,
                                marginBottom: 14,
                              },
                            ]}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                              <MaterialCommunityIcons
                                name={batteryOptimizedOff ? 'shield-check' : 'battery-alert-variant-outline'}
                                size={20}
                                color={batteryOptimizedOff ? theme.success : theme.primaryAccent}
                              />
                              <View style={{ flex: 1 }}>
                                <Text style={[styles.permTitle, { color: theme.text }]}>
                                  {batteryOptimizedOff
                                    ? 'Background Ring Ready'
                                    : 'Keep Cashier Rings Reliable'}
                                </Text>
                                <Text style={[styles.permDesc, { color: theme.textSecondary }]}>
                                  {batteryOptimizedOff
                                    ? 'Battery restriction is off so alerts ring even when the app is closed.'
                                    : 'Xiaomi, Vivo, Oppo & Realme phones may stop killed-app alerts. Allow unrestricted battery & Autostart.'}
                                </Text>
                              </View>
                            </View>
                            {!batteryOptimizedOff ? (
                              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                <Pressable
                                  onPress={() => void requestBatteryWhitelist()}
                                  style={[
                                    styles.secondaryActionBtn,
                                    { flex: 1, backgroundColor: theme.primaryLight, borderColor: theme.primary },
                                  ]}
                                >
                                  <Text style={[styles.secondaryActionText, { color: theme.primaryAccent }]}>
                                    Allow Battery
                                  </Text>
                                </Pressable>
                                <Pressable
                                  onPress={() => void openAppInfoSettings()}
                                  style={[
                                    styles.secondaryActionBtn,
                                    { flex: 1, backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                                  ]}
                                >
                                  <Text style={[styles.secondaryActionText, { color: theme.text }]}>
                                    Autostart / Info
                                  </Text>
                                </Pressable>
                              </View>
                            ) : null}
                          </View>
                        ) : null}

                        <Pressable
                          disabled={submitting}
                          onPress={() => void submitCashierPairing(pairingCode)}
                          style={({ pressed }) => [
                            styles.primaryBtn,
                            { backgroundColor: theme.primary },
                            pressed && { opacity: 0.9 },
                          ]}
                        >
                          <SubmitButtonContent
                            submitting={submitting}
                            slowHint={slowServerHint}
                            label="Connect as Cashier"
                            icon="check"
                          />
                        </Pressable>
                      </Animated.View>
                    )}
                  </Animated.View>
                )}
              </ScrollView>
            </KeyboardAvoidingView>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 900,
    elevation: 12,
  },
  flexFill: {
    flex: 1,
  },
  flexMin: {
    flex: 1,
    minWidth: 0,
  },
  root: {
    flex: 1,
  },
  heroBanner: {
    paddingHorizontal: 20,
    paddingBottom: 18,
    overflow: 'hidden',
  },
  sheetBody: {
    flex: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  heroDecorCircleA: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: 'rgba(255,255,255,0.06)',
    right: -45,
    top: -40,
  },
  heroDecorCircleB: {
    position: 'absolute',
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: 'rgba(255,255,255,0.05)',
    left: -30,
    bottom: -45,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandTextCol: {
    flex: 1,
    minWidth: 0,
  },
  headerBackBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emblemStack: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emblemPulseRing: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  emblemCore: {
    width: 38,
    height: 38,
    borderRadius: 13,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemImage: {
    width: '100%',
    height: '100%',
  },
  heroBrandTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
    letterSpacing: -0.2,
  },
  heroBrandSub: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    marginTop: 1,
  },
  secureBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  secureBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
  },
  scrollContent: {
    paddingTop: 18,
    paddingHorizontal: 18,
  },
  modeSwitchTrack: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 4,
    borderWidth: 1,
    marginBottom: 18,
    gap: 4,
  },
  modeSwitchBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  modeSwitchText: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  stepperWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 18,
    paddingHorizontal: 2,
  },
  stepNodeWrap: {
    alignItems: 'center',
    minWidth: 52,
    gap: 5,
  },
  stepCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNum: {
    fontSize: 11.5,
    fontFamily: FontFamily.extraBold,
  },
  stepLabel: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
  },
  stepConnectorCol: {
    flex: 1,
    height: 26,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  stepConnector: {
    height: 2,
    borderRadius: 99,
  },
  heading: {
    fontSize: 23,
    fontFamily: FontFamily.extraBold,
    letterSpacing: -0.3,
  },
  subheading: {
    fontSize: 13.5,
    fontFamily: FontFamily.regular,
    lineHeight: 19,
    marginTop: 4,
    marginBottom: 16,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    marginBottom: 18,
  },
  fieldLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.65,
    marginBottom: 7,
  },
  labelActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  forgotLinkText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  resetCardTitle: {
    fontSize: 16,
    fontFamily: FontFamily.extraBold,
  },
  resetCardSub: {
    fontSize: 12.5,
    fontFamily: FontFamily.regular,
    lineHeight: 18,
    marginTop: 4,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 50,
    gap: 9,
  },
  inputField: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontFamily: FontFamily.medium,
    paddingVertical: 11,
  },
  inlineScanChip: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countryChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
    flexShrink: 0,
  },
  countryCode: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  rulePillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  rulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  rulePillText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
  },
  errorText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    marginTop: 6,
  },
  helperText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 10,
    lineHeight: 17,
  },
  inlineAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 13,
    marginTop: 14,
  },
  inlineAlertText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
    lineHeight: 17,
  },
  inlineLinkText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  primaryBtn: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: 15,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontFamily: FontFamily.bold,
  },
  primaryBtnSubText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  navRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  backBtn: {
    borderRadius: 15,
    borderWidth: 1,
    minHeight: 52,
    width: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerPrompt: {
    alignItems: 'center',
    paddingVertical: 15,
  },
  footerPromptText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  voicePreviewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  voicePreviewText: {
    flex: 1,
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  speakingPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  speakingPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
  },
  langGrid: {
    gap: 10,
    marginBottom: 18,
  },
  langRow: {
    flexDirection: 'row',
    gap: 10,
  },
  langCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
  },
  langCardSpacer: {
    flex: 1,
  },
  langTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  langNative: {
    flex: 1,
    fontSize: 16,
    fontFamily: FontFamily.bold,
  },
  langSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 3,
  },
  scanBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 15,
    borderRadius: 18,
    borderWidth: 1,
  },
  scanIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  scanTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
  },
  scanTitle: {
    fontSize: 14.5,
    fontFamily: FontFamily.extraBold,
  },
  fastestPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  fastestPillText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.4,
  },
  scanSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  galleryUploadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 10,
  },
  galleryUploadText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  orDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 15,
  },
  orLine: {
    flex: 1,
    height: 1,
  },
  orText: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.7,
  },
  handleChipsRow: {
    flexDirection: 'row',
    gap: 7,
  },
  handleChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  handleChipText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  detectedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 10,
  },
  detectedBadgeText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  trustStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 13,
    marginBottom: 14,
  },
  trustStripText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    lineHeight: 16,
  },
  permHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  permIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permTitle: {
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
  },
  permDesc: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
    lineHeight: 16,
  },
  permTipText: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    lineHeight: 16,
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    flexShrink: 0,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  secondaryActionBtn: {
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  secondaryActionText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  summaryBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryTitle: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.7,
    marginBottom: 3,
  },
  summaryLine: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
  summarySub: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    marginTop: 2,
  },
  testVoicePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 999,
    flexShrink: 0,
  },
  testVoiceText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  volumeWarnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148,163,184,0.25)',
  },
  volumeWarnText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    lineHeight: 15,
  },
  roleRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  roleCard: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 14,
  },
  roleCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  roleIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleTitle: {
    fontSize: 15.5,
    fontFamily: FontFamily.extraBold,
  },
  roleSub: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 2,
  },
  pairingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  pasteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pasteChipText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
  },
  otpContainer: {
    position: 'relative',
    justifyContent: 'center',
  },
  otpBoxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  otpBox: {
    flex: 1,
    height: 54,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpDigit: {
    fontSize: 22,
    fontFamily: FontFamily.extraBold,
  },
  hiddenOtpInput: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    color: 'transparent',
    backgroundColor: 'transparent',
    opacity: 0.01,
    fontSize: 1,
  },
});
