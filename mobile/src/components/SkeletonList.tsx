import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSoundbox } from '../context/SoundboxContext';
import { cardShadowStyle } from '../constants/theme';

export function SkeletonList({ count = 4 }: { count?: number }) {
  const { theme } = useSoundbox();
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.95, { duration: 700 }),
        withTiming(0.45, { duration: 700 })
      ),
      -1,
      false
    );
  }, [opacity]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <View
      style={[
        styles.card,
        cardShadowStyle,
        { backgroundColor: theme.surface },
      ]}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.row,
            pulseStyle,
            idx < count - 1 && {
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: theme.hairline,
            },
          ]}
        >
          <View style={[styles.avatar, { backgroundColor: theme.surfaceAlt }]} />
          <View style={{ flex: 1, gap: 7 }}>
            <View style={[styles.lineLg, { backgroundColor: theme.surfaceAlt }]} />
            <View style={[styles.lineSm, { backgroundColor: theme.surfaceAlt }]} />
          </View>
          <View style={[styles.amt, { backgroundColor: theme.surfaceAlt }]} />
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    marginRight: 12,
  },
  lineLg: {
    height: 13,
    width: '55%',
    borderRadius: 6,
  },
  lineSm: {
    height: 10,
    width: '38%',
    borderRadius: 5,
  },
  amt: {
    height: 16,
    width: 56,
    borderRadius: 6,
  },
});
