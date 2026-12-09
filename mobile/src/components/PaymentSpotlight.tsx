import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInUp,
  FadeOutUp,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PaymentTransaction } from '../types/soundbox';
import { useSoundbox } from '../context/SoundboxContext';
import { FontFamily, formatINR, tabularNumsStyle } from '../constants/theme';
import { resolveSenderDisplayName } from '../utils/upiParser';

interface PaymentSpotlightProps {
  transaction: PaymentTransaction | null;
  onDismiss: () => void;
  onReplay: (tx: PaymentTransaction) => void;
}

export function PaymentSpotlight({
  transaction,
  onDismiss,
  onReplay,
}: PaymentSpotlightProps) {
  const { theme } = useSoundbox();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (!transaction) return;
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.16, { duration: 460 }),
        withTiming(1, { duration: 460 })
      ),
      -1,
      false
    );
  }, [transaction, pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  if (!transaction) return null;

  return (
    <Animated.View
      entering={FadeInUp.duration(260)}
      exiting={FadeOutUp.duration(220)}
      style={[styles.banner, { backgroundColor: theme.success }]}
    >
      <Animated.View style={[styles.iconWrap, pulseStyle]}>
        <MaterialCommunityIcons name="volume-high" size={22} color="#FFFFFF" />
      </Animated.View>

      <View style={styles.body}>
        <Text style={styles.kicker}>
          JUST RECEIVED • {transaction.appName.toUpperCase()}
        </Text>
        <Text style={[styles.amount, tabularNumsStyle]}>
          {formatINR(transaction.amount)}
        </Text>
        <Text style={styles.payer} numberOfLines={1}>
          From {resolveSenderDisplayName(transaction)}
        </Text>
      </View>

      <Pressable
        onPress={() => onReplay(transaction)}
        accessibilityRole="button"
        accessibilityLabel="Replay voice announcement"
        style={styles.replayPill}
      >
        <MaterialCommunityIcons name="replay" size={16} color="#FFFFFF" />
      </Pressable>
      <Pressable
        onPress={onDismiss}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Dismiss payment alert"
        style={styles.closeBtn}
      >
        <MaterialCommunityIcons
          name="close"
          size={18}
          color="rgba(255,255,255,0.78)"
        />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 18,
    padding: 14,
    shadowColor: '#065F46',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  body: {
    flex: 1,
  },
  kicker: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    color: 'rgba(255,255,255,0.9)',
    letterSpacing: 0.6,
  },
  amount: {
    fontSize: 24,
    fontFamily: FontFamily.extraBold,
    color: '#FFFFFF',
    marginTop: 1,
  },
  payer: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.92)',
    fontFamily: FontFamily.medium,
  },
  replayPill: {
    width: 34,
    height: 34,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  closeBtn: {
    padding: 4,
  },
});
