import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { FontFamily } from '@/src/constants/theme';

export default function ModalScreen() {
  const { theme, isDark } = useSoundbox();
  const appVersion = Constants.expoConfig?.version || '1.0.0';

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.iconBox, { backgroundColor: theme.primaryLight }]}>
        <MaterialCommunityIcons
          name="volume-high"
          size={36}
          color={theme.primaryAccent}
        />
      </View>
      <Text style={[styles.title, { color: theme.text }]}>Soundbox Pay</Text>
      <Text style={[styles.version, { color: theme.textMuted }]}>
        Version {appVersion}
      </Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>
        Instant read-only UPI voice alerts and multi-device cashier sync built for merchants.
      </Text>
      <StatusBar style={Platform.OS === 'ios' ? 'light' : isDark ? 'light' : 'dark'} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  iconBox: {
    width: 68,
    height: 68,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontFamily: FontFamily.extraBold,
  },
  version: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    marginTop: 4,
    marginBottom: 14,
  },
  body: {
    fontSize: 14,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    lineHeight: 21,
  },
});
