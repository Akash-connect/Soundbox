import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  COUNTRY_CODES,
  CountryCodeOption,
  validateMobileNumber,
  validateOtpCode,
} from '@/src/utils/onboardingState';
import {
  MerchantSoundboxIllustration,
  ONBOARDING_PALETTE,
  onboardingStyles,
} from './onboardingTheme';

export function WelcomeStep({
  onGetStarted,
  onLoginExisting,
  onOpenCashierLogin,
}: {
  onGetStarted: () => void;
  onLoginExisting: () => void;
  onOpenCashierLogin: () => void;
}) {
  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <View style={styles.welcomeBrandBadge}>
          <View style={styles.logoTile}>
            <MaterialCommunityIcons name="volume-high" size={20} color="#FFFFFF" />
          </View>
          <View>
            <Text style={styles.logoName}>Soundbox Pay</Text>
            <Text style={styles.logoTag}>Merchant Audio Alerts</Text>
          </View>
        </View>

        <MerchantSoundboxIllustration />

        <Text style={[onboardingStyles.title, { fontSize: 30, lineHeight: 37 }]}>
          Never Miss a Payment.
        </Text>
        <Text style={onboardingStyles.subtitle}>
          Turn your Android phone into an instant, hands-free payment soundbox. Detect incoming UPI payment notifications and announce every credited rupee aloud across your counter in your preferred language.
        </Text>

        <View style={onboardingStyles.card}>
          <FeatureLine
            icon="volume-high"
            title="Instant multilingual voice alerts"
            desc="Clear amount announcements in English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali & Kannada."
          />
          <FeatureLine
            icon="shield-check-outline"
            title="Read-only notification privacy"
            desc="Reads payment confirmations locally without ever asking for UPI PINs or bank passwords."
            isLast
          />
        </View>
      </View>

      <View style={styles.ctaStack}>
        <Pressable
          onPress={onGetStarted}
          accessibilityRole="button"
          style={({ pressed }) => [
            onboardingStyles.primaryButton,
            pressed && { opacity: 0.9 },
          ]}
        >
          <Text style={onboardingStyles.primaryButtonText}>Get Started</Text>
          <MaterialCommunityIcons name="arrow-right" size={18} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={onLoginExisting}
          accessibilityRole="button"
          style={({ pressed }) => [
            onboardingStyles.secondaryButton,
            pressed && { opacity: 0.8 },
          ]}
        >
          <Text style={onboardingStyles.secondaryButtonText}>
            Existing Merchant Login
          </Text>
        </Pressable>

        <Pressable
          onPress={onOpenCashierLogin}
          style={{ alignSelf: 'center', paddingVertical: 8 }}
        >
          <Text style={styles.cashierLink}>
            Joining an existing shop counter? Enter 6-digit Cashier Code
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function FeatureLine({
  icon,
  title,
  desc,
  isLast = false,
}: {
  icon: any;
  title: string;
  desc: string;
  isLast?: boolean;
}) {
  return (
    <View style={[styles.featureRow, !isLast && styles.featureDivider]}>
      <View style={styles.featureIconWrap}>
        <MaterialCommunityIcons name={icon} size={18} color={ONBOARDING_PALETTE.emerald} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.featureTitle}>{title}</Text>
        <Text style={styles.featureDesc}>{desc}</Text>
      </View>
    </View>
  );
}

export function MobileRegistrationStep() {
  const {
    onboardingState,
    requestMerchantOtpLogin,
    advanceOnboardingStep,
    updateOnboardingDraft,
    showToast,
  } = useSoundbox();

  const [countryCode, setCountryCode] = useState(onboardingState.countryCode || '+91');
  const [phoneInput, setPhoneInput] = useState(
    onboardingState.phone.replace(/^\+\d{1,3}/, '') || ''
  );
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedCountry: CountryCodeOption =
    COUNTRY_CODES.find((c) => c.code === countryCode) || COUNTRY_CODES[0];

  const handleContinue = async () => {
    const check = validateMobileNumber(phoneInput, countryCode);
    if (!check.valid) {
      setErrorMsg(check.error || 'Enter a valid mobile number');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const resp = await requestMerchantOtpLogin(phoneInput.replace(/\D/g, ''), countryCode);
      await updateOnboardingDraft({
        countryCode,
        phone: resp.phone,
        isExistingUser: Boolean(resp.isExistingAccount),
      });
      if (resp.devOtpPreview) {
        showToast(`Dev SMS OTP: ${resp.devOtpPreview}`, 'info');
      }
      await advanceOnboardingStep('MOBILE_REGISTRATION', 'OTP_VERIFICATION', {
        countryCode,
        phone: resp.phone,
        isExistingUser: Boolean(resp.isExistingAccount),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to send OTP. Check your network and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>
          {onboardingState.authMode === 'login'
            ? 'Login with your mobile number'
            : 'Register your mobile number'}
        </Text>
        <Text style={onboardingStyles.subtitle}>
          We will send a 6-digit one-time verification code to link your merchant account and sync counter devices securely.
        </Text>

        {errorMsg ? (
          <View style={onboardingStyles.errorBanner}>
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={18}
              color={ONBOARDING_PALETTE.danger}
            />
            <Text style={onboardingStyles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        <View style={onboardingStyles.card}>
          <Text style={onboardingStyles.fieldLabel}>Mobile Number</Text>
          <View style={styles.phoneRow}>
            <Pressable
              onPress={() => setShowCountryPicker(true)}
              style={styles.countryBtn}
            >
              <Text style={styles.countryCodeText}>{selectedCountry.code}</Text>
              <MaterialCommunityIcons
                name="chevron-down"
                size={16}
                color={ONBOARDING_PALETTE.textSecondary}
              />
            </Pressable>

            <TextInput
              value={phoneInput}
              onChangeText={(val) => {
                setErrorMsg(null);
                setPhoneInput(val.replace(/\D/g, '').slice(0, selectedCountry.maxDigits));
              }}
              keyboardType="phone-pad"
              autoFocus
              maxLength={selectedCountry.maxDigits}
              placeholder={selectedCountry.code === '+91' ? '10-digit mobile number' : 'Mobile number'}
              placeholderTextColor={ONBOARDING_PALETTE.textMuted}
              style={[onboardingStyles.input, { flex: 1 }]}
            />
          </View>

          <Text style={styles.securityNote}>
            Your mobile number is used solely for account authentication and multi-device merchant recovery.
          </Text>
        </View>
      </View>

      <Pressable
        disabled={submitting}
        onPress={() => void handleContinue()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
          submitting && { opacity: 0.7 },
          pressed && { opacity: 0.9 },
        ]}
      >
        {submitting ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={onboardingStyles.primaryButtonText}>Continue</Text>
        )}
      </Pressable>

      <Modal
        visible={showCountryPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCountryPicker(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowCountryPicker(false)}
        >
          <View style={styles.countrySheet}>
            <Text style={styles.countrySheetTitle}>Select Country Code</Text>
            {COUNTRY_CODES.map((c) => {
              const active = c.code === countryCode;
              return (
                <Pressable
                  key={c.code}
                  onPress={() => {
                    setCountryCode(c.code);
                    setShowCountryPicker(false);
                  }}
                  style={[
                    styles.countryOption,
                    active && { backgroundColor: ONBOARDING_PALETTE.emeraldSoft },
                  ]}
                >
                  <Text style={styles.countryOptionLabel}>{c.label}</Text>
                  {active ? (
                    <MaterialCommunityIcons
                      name="check"
                      size={18}
                      color={ONBOARDING_PALETTE.emerald}
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

export function OtpVerificationStep() {
  const {
    onboardingState,
    requestMerchantOtpLogin,
    verifyMerchantOtpLogin,
    goBackOnboardingStep,
    showToast,
  } = useSoundbox();

  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [countdown, setCountdown] = useState(30);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRefs = useRef<Array<React.ComponentRef<typeof TextInput> | null>>([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 150);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const id = setInterval(() => {
      setCountdown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [countdown]);

  const handleDigitChange = (idx: number, raw: string) => {
    setErrorMsg(null);
    const clean = raw.replace(/\D/g, '');
    if (clean.length > 1) {
      // Handle full 6-digit SMS autofill / paste
      const next = [...digits];
      for (let i = 0; i < 6; i += 1) {
        next[i] = clean[i] || '';
      }
      setDigits(next);
      const focusIdx = Math.min(5, clean.length - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[idx] = clean;
    setDigits(next);
    if (clean && idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handleKeyPress = (idx: number, key: string) => {
    if (key === 'Backspace' && !digits[idx] && idx > 0) {
      const next = [...digits];
      next[idx - 1] = '';
      setDigits(next);
      inputRefs.current[idx - 1]?.focus();
    }
  };

  const handleVerify = async () => {
    const code = digits.join('');
    const check = validateOtpCode(code);
    if (!check.valid) {
      setErrorMsg(check.error || 'Enter the 6-digit OTP');
      return;
    }

    setErrorMsg(null);
    setVerifying(true);
    try {
      const res = await verifyMerchantOtpLogin({
        phone: onboardingState.phone,
        countryCode: onboardingState.countryCode,
        otp: check.clean,
      });
      if (res.isExistingUser) {
        showToast(`Welcome back, ${res.merchant.businessName || 'Merchant'}`, 'success');
      } else {
        showToast('Mobile number verified', 'success');
      }
    } catch (err: any) {
      const msg = err?.message || 'Verification failed. Please check the OTP and try again.';
      setErrorMsg(msg);
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (countdown > 0 || resending) return;
    setErrorMsg(null);
    setResending(true);
    try {
      const resp = await requestMerchantOtpLogin(
        onboardingState.phone,
        onboardingState.countryCode
      );
      setDigits(['', '', '', '', '', '']);
      setCountdown(30);
      inputRefs.current[0]?.focus();
      if (resp.devOtpPreview) {
        showToast(`Dev SMS OTP: ${resp.devOtpPreview}`, 'info');
      } else {
        showToast('New OTP sent', 'success');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to resend OTP');
    } finally {
      setResending(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>Verify OTP</Text>
        <Text style={onboardingStyles.subtitle}>
          Enter the 6-digit verification code sent to{' '}
          <Text style={{ fontFamily: FontFamily.bold, color: ONBOARDING_PALETTE.navy }}>
            {onboardingState.phone}
          </Text>
          .{' '}
          <Text onPress={() => void goBackOnboardingStep()} style={styles.editPhoneLink}>
            Change number
          </Text>
        </Text>

        {errorMsg ? (
          <View style={onboardingStyles.errorBanner}>
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={18}
              color={ONBOARDING_PALETTE.danger}
            />
            <Text style={onboardingStyles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        <View style={onboardingStyles.card}>
          <Text style={onboardingStyles.fieldLabel}>6-Digit Security Code</Text>
          <View style={styles.otpRow}>
            {digits.map((val, idx) => (
              <TextInput
                key={idx}
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                value={val}
                onChangeText={(txt) => handleDigitChange(idx, txt)}
                onKeyPress={({ nativeEvent }) => handleKeyPress(idx, nativeEvent.key)}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                maxLength={idx === 0 ? 6 : 1}
                style={[
                  styles.otpBox,
                  Boolean(val) && styles.otpBoxFilled,
                ]}
              />
            ))}
          </View>

          <View style={styles.resendRow}>
            <Text style={styles.resendHint}>Didn&apos;t receive the code?</Text>
            <Pressable disabled={countdown > 0 || resending} onPress={() => void handleResend()}>
              <Text
                style={[
                  styles.resendBtnText,
                  (countdown > 0 || resending) && { color: ONBOARDING_PALETTE.textMuted },
                ]}
              >
                {resending
                  ? 'Sending...'
                  : countdown > 0
                    ? `Resend in ${countdown}s`
                    : 'Resend OTP'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      <Pressable
        disabled={verifying}
        onPress={() => void handleVerify()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
          verifying && { opacity: 0.7 },
          pressed && { opacity: 0.9 },
        ]}
      >
        {verifying ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={onboardingStyles.primaryButtonText}>Verify OTP</Text>
        )}
      </Pressable>
    </View>
  );
}

export function CashierCodeModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { pairWithMerchantCode, showToast } = useSoundbox();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleJoin = async () => {
    const clean = code.replace(/\D/g, '').trim();
    if (clean.length !== 6) {
      setErrorMsg('Enter the 6-digit fixed pairing code from your shop admin phone.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const paired = await pairWithMerchantCode(clean);
      setCode('');
      onClose();
      showToast(`Connected as Cashier for ${paired.businessName || paired.vpa}`, 'success');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid pairing code');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.cashierModalCard} onPress={() => {}}>
          <View style={styles.cashierModalHeader}>
            <Text style={styles.countrySheetTitle}>Cashier Pairing Login</Text>
            <Pressable onPress={onClose}>
              <MaterialCommunityIcons name="close" size={22} color={ONBOARDING_PALETTE.textMuted} />
            </Pressable>
          </View>
          <Text style={styles.cashierDesc}>
            Enter the 6-digit pairing code shown under Settings → Shop &amp; Cashier Devices on the shop admin phone. This sets up this counter phone in read-only Cashier mode.
          </Text>

          {errorMsg ? (
            <View style={onboardingStyles.errorBanner}>
              <Text style={onboardingStyles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <TextInput
            value={code}
            onChangeText={(txt) => {
              setErrorMsg(null);
              setCode(txt.replace(/\D/g, '').slice(0, 6));
            }}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6-digit pairing code"
            placeholderTextColor={ONBOARDING_PALETTE.textMuted}
            style={[onboardingStyles.input, { marginBottom: 14 }]}
          />

          <Pressable
            disabled={submitting}
            onPress={() => void handleJoin()}
            style={onboardingStyles.primaryButton}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={onboardingStyles.primaryButtonText}>Sign In as Cashier</Text>
            )}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  welcomeBrandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  logoTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: ONBOARDING_PALETTE.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoName: {
    fontSize: 17,
    fontFamily: FontFamily.extraBold,
    color: ONBOARDING_PALETTE.navy,
  },
  logoTag: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: ONBOARDING_PALETTE.textMuted,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingBottom: 12,
    marginBottom: 12,
  },
  featureDivider: {
    borderBottomWidth: 1,
    borderBottomColor: ONBOARDING_PALETTE.border,
  },
  featureIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: ONBOARDING_PALETTE.emeraldSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  featureTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.text,
  },
  featureDesc: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
  ctaStack: {
    gap: 10,
    marginTop: 12,
  },
  cashierLink: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: ONBOARDING_PALETTE.textSecondary,
    textAlign: 'center',
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  countryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.border,
  },
  countryCodeText: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  securityNote: {
    marginTop: 12,
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textMuted,
    lineHeight: 17,
  },
  editPhoneLink: {
    color: ONBOARDING_PALETTE.emerald,
    fontFamily: FontFamily.bold,
  },
  otpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 16,
  },
  otpBox: {
    flex: 1,
    height: 52,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: ONBOARDING_PALETTE.border,
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    textAlign: 'center',
    fontSize: 20,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  otpBoxFilled: {
    borderColor: ONBOARDING_PALETTE.navy,
    backgroundColor: '#FFFFFF',
  },
  resendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  resendHint: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textMuted,
  },
  resendBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  countrySheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
  },
  countrySheetTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
    marginBottom: 10,
  },
  countryOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  countryOptionLabel: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
    color: ONBOARDING_PALETTE.text,
  },
  cashierModalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
  },
  cashierModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cashierDesc: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textSecondary,
    lineHeight: 19,
    marginBottom: 14,
  },
});
