import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import 'react-native-reanimated';
import { SoundboxProvider, useSoundbox } from '@/src/context/SoundboxContext';
import { OnboardingOverlay } from '@/src/components/OnboardingModal';
import { PreOnboardingScreen } from '@/src/components/PreOnboardingScreen';
import { ToastBanner } from '@/src/components/ToastBanner';
import { PaymentSpotlight } from '@/src/components/PaymentSpotlight';
import { SUBSCRIPTION_TRIAL_ENABLED } from '@/src/utils/subscription';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export { ErrorBoundary } from 'expo-router';

export const unstable_settings = {
  anchor: '(tabs)',
};

SplashScreen.preventAutoHideAsync();

function AppShell() {
  const {
    hydrated,
    isSignedIn,
    settings,
    theme,
    isDark,
    latestArrival,
    subscriptionSnapshot,
    dismissLatestArrival,
    replayTransactionVoice,
  } = useSoundbox();
  const insets = useSafeAreaInsets();
  const [forceAuthForExpired, setForceAuthForExpired] = useState(false);

  useEffect(() => {
    if (isSignedIn) {
      setForceAuthForExpired(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    if (!settings.hasSeenPreOnboarding) {
      setForceAuthForExpired(false);
    }
  }, [settings.hasSeenPreOnboarding]);

  const isTrialExpired =
    SUBSCRIPTION_TRIAL_ENABLED &&
    hydrated &&
    subscriptionSnapshot.status === 'expired';

  const preOnboardingOpen =
    SUBSCRIPTION_TRIAL_ENABLED &&
    hydrated &&
    ((isTrialExpired && (!forceAuthForExpired || isSignedIn)) ||
      (!isSignedIn &&
        !settings.hasCompletedOnboarding &&
        (!settings.hasSeenPreOnboarding || !settings.subscription)));
  const onboardingOpen =
    hydrated &&
    !preOnboardingOpen &&
    (!isSignedIn || !settings.hasCompletedOnboarding);

  const navTheme = isDark
    ? {
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          primary: theme.primaryAccent,
          background: theme.background,
          card: theme.surface,
          text: theme.text,
          border: theme.hairline,
        },
      }
    : {
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          primary: theme.primary,
          background: theme.background,
          card: theme.surface,
          text: theme.text,
          border: theme.hairline,
        },
      };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={preOnboardingOpen ? 'dark' : isDark || onboardingOpen ? 'light' : 'dark'} />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="modal"
          options={{ presentation: 'modal', title: 'About BOL PAISA' }}
        />
      </Stack>
      {preOnboardingOpen ? (
        <PreOnboardingScreen
          mode={isTrialExpired ? 'paywall' : 'trial'}
          onRequireSignIn={() => setForceAuthForExpired(true)}
        />
      ) : (
        <OnboardingOverlay visible={onboardingOpen} />
      )}
      {latestArrival ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: insets.top + 4,
            left: 0,
            right: 0,
            zIndex: 998,
          }}
        >
          <PaymentSpotlight
            transaction={latestArrival}
            onDismiss={dismissLatestArrival}
            onReplay={replayTransactionVoice}
          />
        </View>
      ) : null}
      <ToastBanner />
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <SoundboxProvider>
      <AppShell />
    </SoundboxProvider>
  );
}
