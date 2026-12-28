import React from 'react';
import { View } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { FontFamily } from '@/src/constants/theme';

function TabIconPill({
  focused,
  lightBg,
  children,
}: {
  focused: boolean;
  lightBg: string;
  children: React.ReactNode;
}) {
  return (
    <View
      style={{
        minWidth: 42,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: focused ? lightBg : 'transparent',
      }}
    >
      {children}
    </View>
  );
}

export default function TabLayout() {
  const { theme, isCashierTotalsHidden } = useSoundbox();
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
          height: 60 + bottomPad,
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
          tabBarIcon: ({ focused, color, size }) => (
            <TabIconPill focused={focused} lightBg={theme.primaryLight}>
              <MaterialCommunityIcons
                name="volume-high"
                size={size - 2}
                color={typeof color === 'string' ? color : theme.primaryAccent}
              />
            </TabIconPill>
          ),
        }}
      />
      <Tabs.Screen
        name="qr"
        options={{
          title: 'My QR',
          headerTitle: 'Universal UPI QR',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIconPill focused={focused} lightBg={theme.primaryLight}>
              <MaterialCommunityIcons
                name="qrcode"
                size={size - 2}
                color={typeof color === 'string' ? color : theme.primaryAccent}
              />
            </TabIconPill>
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          headerTitle: 'Payment History',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIconPill focused={focused} lightBg={theme.primaryLight}>
              <MaterialCommunityIcons
                name="receipt-text-outline"
                size={size - 2}
                color={typeof color === 'string' ? color : theme.primaryAccent}
              />
            </TabIconPill>
          ),
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Reports',
          headerTitle: 'Reports',
          ...(isCashierTotalsHidden
            ? {
                tabBarItemStyle: { display: 'none' },
                tabBarButton: () => null,
              }
            : {}),
          tabBarIcon: ({ focused, color, size }) => (
            <TabIconPill focused={focused} lightBg={theme.primaryLight}>
              <MaterialCommunityIcons
                name={focused ? 'chart-box' : 'chart-box-outline'}
                size={size - 2}
                color={typeof color === 'string' ? color : theme.primaryAccent}
              />
            </TabIconPill>
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerTitle: 'Settings',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIconPill focused={focused} lightBg={theme.primaryLight}>
              <MaterialCommunityIcons
                name={focused ? 'cog' : 'cog-outline'}
                size={size - 2}
                color={typeof color === 'string' ? color : theme.primaryAccent}
              />
            </TabIconPill>
          ),
        }}
      />
    </Tabs>
  );
}
