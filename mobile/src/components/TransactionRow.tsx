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
import {
  UpiAppIcon,
  resolvePaymentAppIconId,
  resolveTransactionAppIconUri,
  useInstalledUpiAppIcons,
} from './UpiAppIcon';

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
  const systemAppIcons = useInstalledUpiAppIcons();
  const brand = getAppBrand(transaction.appName);
  const senderName = resolveSenderDisplayName(transaction);
  const iconUri = resolveTransactionAppIconUri(
    systemAppIcons,
    transaction.appName
  );
  const iconId = resolvePaymentAppIconId(transaction.appName);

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
      <View style={styles.avatarWrap}>
        {iconUri || iconId ? (
          <UpiAppIcon
            id={iconId || 'upi'}
            size={36}
            systemIconUri={iconUri}
          />
        ) : (
          <View
            style={[
              styles.avatarFallback,
              {
                backgroundColor: brand.bg,
                borderColor: theme.hairline,
              },
            ]}
          >
            <Text style={[styles.avatarText, { color: brand.color }]}>
              {brand.short}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.info}>
        <View style={styles.topLine}>
          <Text style={[styles.payer, { color: theme.text }]} numberOfLines={1}>
            {senderName}
          </Text>
          <Text
            style={[styles.amount, tabularNumsStyle, { color: theme.success }]}
          >
            +{formatINR(transaction.amount)}
          </Text>
        </View>

        <View style={styles.bottomLine}>
          <Text
            style={[styles.meta, { color: theme.textMuted }]}
            numberOfLines={1}
          >
            {transaction.appName} · {formatTime(transaction.createdAt)}
            {transaction.branchNote ? ` · ${transaction.branchNote}` : ''}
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
              {
                backgroundColor: pressed ? theme.primaryLight : 'transparent',
              },
            ]}
          >
            <MaterialCommunityIcons
              name="volume-high"
              size={15}
              color={theme.textMuted}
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
  avatarWrap: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarFallback: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: FontFamily.bold,
    fontSize: 10.5,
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
    fontSize: 14.5,
    lineHeight: 20,
    fontFamily: FontFamily.semiBold,
    flex: 1,
    marginRight: 10,
  },
  amount: {
    fontSize: 15.5,
    lineHeight: 20,
    fontFamily: FontFamily.bold,
  },
  bottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: FontFamily.regular,
    flex: 1,
    marginRight: 8,
  },
  replayBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
