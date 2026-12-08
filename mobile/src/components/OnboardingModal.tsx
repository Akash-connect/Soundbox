import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSoundbox } from '../context/SoundboxContext';
import {
  OnboardingProgressHeader,
  onboardingStyles,
} from './onboarding/onboardingTheme';
import {
  CashierCodeModal,
  MobileRegistrationStep,
  OtpVerificationStep,
  WelcomeStep,
} from './onboarding/WelcomeAndAuthSteps';
import {
  BusinessProfileStep,
  LanguageSelectionStep,
} from './onboarding/ProfileAndLanguageSteps';
import {
  NotificationPermissionStep,
  PaymentAppsStep,
} from './onboarding/PermissionsAndAppsSteps';
import {
  AudioConfigurationStep,
  OnboardingCompletedStep,
  SoundTestStep,
} from './onboarding/AudioAndTestSteps';

export function OnboardingOverlay() {
  const {
    hydrated,
    settings,
    onboardingState,
    advanceOnboardingStep,
    goBackOnboardingStep,
    signOut,
  } = useSoundbox();

  const [showCashierModal, setShowCashierModal] = useState(false);

  const shouldShowModal = hydrated && !settings.hasCompletedOnboarding;

  const activeStep = onboardingState.currentStep;

  useEffect(() => {
    if (!shouldShowModal || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showCashierModal) {
        setShowCashierModal(false);
        return true;
      }
      if (activeStep !== 'WELCOME') {
        void goBackOnboardingStep();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [shouldShowModal, showCashierModal, activeStep, goBackOnboardingStep]);

  if (!shouldShowModal) {
    return null;
  }

  // After Step 9 finishes, render Step 10 summary screen ("Your Soundbox is Ready!")
  const effectiveStep =
    activeStep === 'COMPLETED' && !settings.hasCompletedOnboarding
      ? 'COMPLETED'
      : activeStep;

  return (
    <Modal visible animationType="fade" statusBarTranslucent>
      <SafeAreaView style={onboardingStyles.safeArea} edges={['top', 'bottom']}>
        {effectiveStep !== 'WELCOME' ? (
          <OnboardingProgressHeader
            currentStep={effectiveStep}
            showBack={effectiveStep !== 'COMPLETED'}
            onBack={() => void goBackOnboardingStep()}
            rightLabel={
              onboardingState.phoneVerified && effectiveStep !== 'COMPLETED'
                ? 'Sign Out'
                : undefined
            }
            onRightPress={
              onboardingState.phoneVerified && effectiveStep !== 'COMPLETED'
                ? () => void signOut()
                : undefined
            }
          />
        ) : null}

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={onboardingStyles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {effectiveStep === 'WELCOME' ? (
              <WelcomeStep
                onGetStarted={() =>
                  void advanceOnboardingStep('WELCOME', 'MOBILE_REGISTRATION', {
                    authMode: 'register',
                  })
                }
                onLoginExisting={() =>
                  void advanceOnboardingStep('WELCOME', 'MOBILE_REGISTRATION', {
                    authMode: 'login',
                  })
                }
                onOpenCashierLogin={() => setShowCashierModal(true)}
              />
            ) : null}

            {effectiveStep === 'MOBILE_REGISTRATION' ? <MobileRegistrationStep /> : null}
            {effectiveStep === 'OTP_VERIFICATION' ? <OtpVerificationStep /> : null}
            {effectiveStep === 'BUSINESS_PROFILE' ? <BusinessProfileStep /> : null}
            {effectiveStep === 'LANGUAGE_SELECTION' ? <LanguageSelectionStep /> : null}
            {effectiveStep === 'NOTIFICATION_PERMISSION' ? <NotificationPermissionStep /> : null}
            {effectiveStep === 'PAYMENT_APP_CONFIGURATION' ? <PaymentAppsStep /> : null}
            {effectiveStep === 'AUDIO_CONFIGURATION' ? <AudioConfigurationStep /> : null}
            {effectiveStep === 'SOUND_TEST' ? <SoundTestStep /> : null}
            {effectiveStep === 'COMPLETED' ? <OnboardingCompletedStep /> : null}
          </ScrollView>
        </KeyboardAvoidingView>

        <CashierCodeModal
          visible={showCashierModal}
          onClose={() => setShowCashierModal(false)}
        />
      </SafeAreaView>
    </Modal>
  );
}
