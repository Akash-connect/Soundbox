import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '../context/SoundboxContext';
import { FontFamily } from '../constants/theme';

export function ToastBanner() {
  const { toast, theme } = useSoundbox();
  if (!toast) return null;

  const bg =
    toast.tone === 'error'
      ? theme.danger
      : toast.tone === 'success'
        ? theme.primary
        : '#1E293B';

  const icon =
    toast.tone === 'error'
      ? 'alert-circle-outline'
      : toast.tone === 'success'
        ? 'check-circle-outline'
        : 'information-outline';

  return (
    <View pointerEvents="none" style={styles.anchor}>
      <Animated.View
        key={toast.id}
        entering={FadeInDown.duration(180)}
        exiting={FadeOutDown.duration(180)}
        style={[styles.pill, { backgroundColor: bg }]}
      >
        <MaterialCommunityIcons name={icon} size={17} color="#FFFFFF" />
        <Text style={styles.text} numberOfLines={2}>
          {toast.message}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 84,
    alignItems: 'center',
    zIndex: 999,
    elevation: 24,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    maxWidth: '94%',
  },
  text: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
});
