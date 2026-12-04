import React from 'react';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { FontFamily } from '@/src/constants/theme';

export default function TabLayout() {
  const { theme } = useSoundbox();
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(8, insets.bottom);

  return (
    <Tabs
      screenListeners={{
        tabPress: () => {
          void Haptics.selectionAsync().catch(() => {});
        },
      }}
      screenOptions={{
        tabBarActiveTintColor: theme.primaryAccent,
        tabBarInactiveTintColor: theme.textMuted,
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.hairline,
          borderTopWidth: 1,
          height: 56 + bottomPad,
          paddingBottom: bottomPad,
          paddingTop: 6,
          elevation: 0,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontFamily: FontFamily.bold,
        },
        headerStyle: {
          backgroundColor: theme.surface,
        },
        headerShadowVisible: false,
        headerTintColor: theme.text,
        headerTitleStyle: {
          fontFamily: FontFamily.bold,
          fontSize: 17,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Soundbox',
          headerShown: false,
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons
              name="volume-high"
              size={size}
              color={typeof color === 'string' ? color : theme.primaryAccent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="qr"
        options={{
          title: 'My QR',
          headerTitle: 'Universal UPI QR',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons
              name="qrcode"
              size={size}
              color={typeof color === 'string' ? color : theme.primaryAccent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          headerTitle: 'Payment History',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons
              name="receipt-text-outline"
              size={size}
              color={typeof color === 'string' ? color : theme.primaryAccent}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerTitle: 'Settings',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons
              name="tune-variant"
              size={size}
              color={typeof color === 'string' ? color : theme.primaryAccent}
            />
          ),
        }}
      />
    </Tabs>
  );
}
