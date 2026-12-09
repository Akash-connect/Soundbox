import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PaymentTransaction } from '../types/soundbox';
import { useSoundbox } from '../context/SoundboxContext';
import {
  FontFamily,
  formatINR,
  getAppBrand,
  tabularNumsStyle,
} from '../constants/theme';
import { resolveSenderDisplayName } from '../utils/upiParser';

interface TransactionRowProps {
  transaction: PaymentTransaction;
  onReplay: (tx: PaymentTransaction) => void;
  onPress?: (tx: PaymentTransaction) => void;
  showDivider?: boolean;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export function TransactionRow({
  transaction,
  onReplay,
  onPress,
  showDivider = false,
}: TransactionRowProps) {
  const { theme } = useSoundbox();
  const brand = getAppBrand(transaction.appName);
  const senderName = resolveSenderDisplayName(transaction);

  return (
    <Pressable
      onPress={() => (onPress ? onPress(transaction) : onReplay(transaction))}
      accessibilityRole="button"
      accessibilityLabel={`Payment of ${formatINR(transaction.amount)} from ${senderName} via ${transaction.appName}`}
      style={({ pressed }) => [
        styles.row,
        showDivider && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.hairline,
        },
        pressed && { backgroundColor: theme.surfaceAlt },
      ]}
    >
      <View style={[styles.avatar, { backgroundColor: brand.bg }]}>
        <Text style={[styles.avatarText, { color: brand.color }]}>
          {brand.short}
        </Text>
      </View>

      <View style={styles.info}>
        <View style={styles.topLine}>
          <Text style={[styles.payer, { color: theme.text }]} numberOfLines={1}>
            {senderName}
          </Text>
          <Text style={[styles.amount, tabularNumsStyle, { color: theme.success }]}>
            +{formatINR(transaction.amount)}
          </Text>
        </View>

        <View style={styles.bottomLine}>
          <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
            {transaction.appName} • {formatTime(transaction.createdAt)}
          </Text>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onReplay(transaction);
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Replay voice alert for ${formatINR(transaction.amount)}`}
            style={({ pressed }) => [
              styles.replayBtn,
              { backgroundColor: theme.primaryLight },
              pressed && { opacity: 0.6 },
            ]}
          >
            <MaterialCommunityIcons
              name="volume-high"
              size={14}
              color={theme.primaryAccent}
            />
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontFamily: FontFamily.extraBold,
    fontSize: 11,
  },
  info: {
    flex: 1,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  payer: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
    flex: 1,
    marginRight: 10,
  },
  amount: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  bottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  meta: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    flex: 1,
    marginRight: 8,
  },
  replayBtn: {
    width: 28,
    height: 28,
    borderRadius: 99,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
