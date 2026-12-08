import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { OnboardingStep } from '@/src/types/soundbox';
import { ONBOARDING_STEP_ORDER, getOnboardingStepIndex } from '@/src/utils/onboardingState';
import { FontFamily as AppFonts } from '@/src/constants/theme';

export const ONBOARDING_PALETTE = {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceMuted: '#F1F5F9',
  border: '#E2E8F0',
  navy: '#0F172A',
  navySoft: '#1E293B',
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  emerald: '#059669',
  emeraldSoft: '#ECFDF5',
  emeraldBorder: '#A7F3D0',
  amber: '#B45309',
  amberSoft: '#FFFBEB',
  danger: '#DC2626',
  dangerSoft: '#FEF2F2',
};

export function OnboardingProgressHeader({
  currentStep,
  onBack,
  showBack = true,
  rightLabel,
  onRightPress,
}: {
  currentStep: OnboardingStep;
  onBack?: () => void;
  showBack?: boolean;
  rightLabel?: string;
  onRightPress?: () => void;
}) {
  const idx = getOnboardingStepIndex(currentStep);
  const totalSteps = ONBOARDING_STEP_ORDER.length - 1; // Steps 1..9 before COMPLETED
  const displayStep = Math.min(idx + 1, totalSteps);
  const progressPct = Math.round(((idx + 1) / ONBOARDING_STEP_ORDER.length) * 100);

  return (
    <View style={chromeStyles.headerWrap}>
      <View style={chromeStyles.headerTopRow}>
        {showBack && onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [
              chromeStyles.backBtn,
              pressed && { opacity: 0.7 },
            ]}
          >
            <MaterialCommunityIcons
              name="arrow-left"
              size={20}
              color={ONBOARDING_PALETTE.navy}
            />
          </Pressable>
        ) : (
          <View style={chromeStyles.brandRow}>
            <View style={chromeStyles.brandMark}>
              <MaterialCommunityIcons name="volume-high" size={16} color="#FFFFFF" />
            </View>
            <Text style={chromeStyles.brandText}>Soundbox Pay</Text>
          </View>
        )}

        <Text style={chromeStyles.stepCounter}>
          {currentStep === 'COMPLETED' ? 'Setup Complete' : `Step ${displayStep} of ${totalSteps}`}
        </Text>

        {rightLabel && onRightPress ? (
          <Pressable onPress={onRightPress} hitSlop={8}>
            <Text style={chromeStyles.rightLink}>{rightLabel}</Text>
          </Pressable>
        ) : (
          <View style={{ width: 38 }} />
        )}
      </View>

      <View style={chromeStyles.track}>
        <View style={[chromeStyles.fill, { width: `${progressPct}%` }]} />
      </View>
    </View>
  );
}

export function MerchantSoundboxIllustration() {
  return (
    <View style={chromeStyles.illustrationCard}>
      <Svg width="100%" height={156} viewBox="0 0 320 156">
        <Rect x="12" y="10" width="296" height="136" rx="20" fill="#EFF6FF" />
        {/* Shop Counter / Stand */}
        <Rect x="42" y="106" width="236" height="12" rx="6" fill="#CBD5E1" />
        {/* Smart Soundbox Speaker */}
        <Rect x="58" y="34" width="84" height="72" rx="14" fill="#0F172A" />
        <Circle cx="100" cy="64" r="18" fill="#1E293B" stroke="#334155" strokeWidth="2" />
        <Circle cx="100" cy="64" r="7" fill="#059669" />
        <Rect x="78" y="90" width="44" height="6" rx="3" fill="#10B981" />
        {/* Sound Waves */}
        <Path
          d="M154 48 C162 56, 162 72, 154 80"
          stroke="#059669"
          strokeWidth="3.5"
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d="M164 40 C176 53, 176 75, 164 88"
          stroke="#10B981"
          strokeWidth="3.5"
          strokeLinecap="round"
          fill="none"
        />
        {/* Live Payment Confirmation Pill */}
        <Rect x="184" y="38" width="104" height="58" rx="14" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.5" />
        <Circle cx="204" cy="58" r="10" fill="#ECFDF5" />
        <Path
          d="M199.5 58 L202.8 61.2 L209 55"
          stroke="#059669"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <Rect x="220" y="51" width="54" height="7" rx="3.5" fill="#0F172A" />
        <Rect x="220" y="63" width="38" height="6" rx="3" fill="#94A3B8" />
        <Rect x="196" y="77" width="80" height="8" rx="4" fill="#ECFDF5" />
      </Svg>
    </View>
  );
}

export const onboardingStyles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: ONBOARDING_PALETTE.bg,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 36,
    flexGrow: 1,
  },
  title: {
    fontSize: 26,
    fontFamily: AppFonts.extraBold,
    color: ONBOARDING_PALETTE.text,
    lineHeight: 33,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 15,
    fontFamily: AppFonts.regular,
    color: ONBOARDING_PALETTE.textSecondary,
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 20,
  },
  card: {
    backgroundColor: ONBOARDING_PALETTE.surface,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.border,
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: AppFonts.bold,
    color: ONBOARDING_PALETTE.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  input: {
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    fontFamily: AppFonts.medium,
    color: ONBOARDING_PALETTE.text,
  },
  primaryButton: {
    backgroundColor: ONBOARDING_PALETTE.navy,
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: AppFonts.bold,
  },
  secondaryButton: {
    backgroundColor: ONBOARDING_PALETTE.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.border,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  secondaryButtonText: {
    color: ONBOARDING_PALETTE.navy,
    fontSize: 15,
    fontFamily: AppFonts.bold,
  },
  errorBanner: {
    backgroundColor: ONBOARDING_PALETTE.dangerSoft,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    flex: 1,
    color: ONBOARDING_PALETTE.danger,
    fontSize: 13,
    fontFamily: AppFonts.medium,
  },
  successBanner: {
    backgroundColor: ONBOARDING_PALETTE.emeraldSoft,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.emeraldBorder,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  successText: {
    flex: 1,
    color: ONBOARDING_PALETTE.emerald,
    fontSize: 13,
    fontFamily: AppFonts.semiBold,
  },
  infoBanner: {
    backgroundColor: ONBOARDING_PALETTE.amberSoft,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  infoText: {
    flex: 1,
    color: ONBOARDING_PALETTE.amber,
    fontSize: 12,
    fontFamily: AppFonts.medium,
    lineHeight: 18,
  },
});

const chromeStyles = StyleSheet.create({
  headerWrap: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: ONBOARDING_PALETTE.bg,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: ONBOARDING_PALETTE.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandMark: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: ONBOARDING_PALETTE.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontSize: 15,
    fontFamily: AppFonts.extraBold,
    color: ONBOARDING_PALETTE.navy,
  },
  stepCounter: {
    fontSize: 12,
    fontFamily: AppFonts.bold,
    color: ONBOARDING_PALETTE.textMuted,
  },
  rightLink: {
    fontSize: 13,
    fontFamily: AppFonts.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  track: {
    height: 5,
    borderRadius: 99,
    backgroundColor: ONBOARDING_PALETTE.border,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: ONBOARDING_PALETTE.emerald,
  },
  illustrationCard: {
    marginBottom: 18,
  },
});
