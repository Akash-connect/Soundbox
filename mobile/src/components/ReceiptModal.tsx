import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PaymentTransaction } from '../types/soundbox';
import { useSoundbox } from '../context/SoundboxContext';
import {
  FontFamily,
  ThemePalette,
  formatINR,
  getAppBrand,
  tabularNumsStyle,
} from '../constants/theme';

interface ReceiptModalProps {
  transaction: PaymentTransaction | null;
  onClose: () => void;
  onReplay: (tx: PaymentTransaction) => void;
}

function formatFullDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

function formatSourceLabel(source: string): string {
  switch (source) {
    case 'android-listener':
      return 'On-Device UPI Listener';
    case 'razorpay-webhook':
      return 'Razorpay Webhook';
    case 'phonepe-webhook':
      return 'PhonePe PG Webhook';
    case 'fcm-push':
      return 'Cloud FCM Push';
    case 'simulator':
      return 'Test Payment';
    default:
      return source || 'UPI Webhook';
  }
}

export function ReceiptModal({
  transaction,
  onClose,
  onReplay,
}: ReceiptModalProps) {
  const { theme, showToast } = useSoundbox();
  if (!transaction) return null;
  const brand = getAppBrand(transaction.appName);

  const handleCopyUtr = async () => {
    await Clipboard.setStringAsync(transaction.utr);
    void Haptics.selectionAsync().catch(() => {});
    showToast(`Copied UTR ${transaction.utr}`, 'success');
  };

  return (
    <Modal
      visible={Boolean(transaction)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: theme.surface }]}
          onPress={() => {}}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          <View style={styles.hero}>
            <View
              style={[
                styles.checkCircle,
                { backgroundColor: theme.successLight },
              ]}
            >
              <MaterialCommunityIcons
                name="check"
                size={24}
                color={theme.success}
              />
            </View>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>
              Payment Received
            </Text>
            <Text style={[styles.amount, tabularNumsStyle, { color: theme.text }]}>
              {formatINR(transaction.amount)}
            </Text>
            <View style={[styles.appPill, { backgroundColor: brand.bg }]}>
              <Text style={[styles.appPillText, { color: brand.color }]}>
                via {transaction.appName}
              </Text>
            </View>
          </View>

          <View style={[styles.detailsCard, { backgroundColor: theme.background }]}>
            <DetailRow
              theme={theme}
              label="From"
              value={transaction.payerName || 'Customer'}
            />
            {transaction.payerVpa ? (
              <DetailRow
                theme={theme}
                label="UPI ID"
                value={transaction.payerVpa}
              />
            ) : null}
            <DetailRow
              theme={theme}
              label="Time"
              value={formatFullDate(transaction.createdAt)}
            />
            <DetailRow
              theme={theme}
              label="Detection"
              value={formatSourceLabel(transaction.source)}
            />
            <Pressable
              onPress={handleCopyUtr}
              accessibilityRole="button"
              accessibilityLabel="Copy UTR number"
              style={styles.utrRow}
            >
              <Text style={[styles.detailLabel, { color: theme.textMuted }]}>
                UTR / Ref
              </Text>
              <View style={styles.utrRight}>
                <Text
                  style={[
                    styles.detailValue,
                    tabularNumsStyle,
                    { color: theme.text },
                  ]}
                >
                  {transaction.utr}
                </Text>
                <MaterialCommunityIcons
                  name="content-copy"
                  size={14}
                  color={theme.primaryAccent}
                />
              </View>
            </Pressable>
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                  () => {}
                );
                onReplay(transaction);
              }}
              style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
            >
              <MaterialCommunityIcons name="volume-high" size={18} color="#FFF" />
              <Text style={styles.primaryBtnText}>Replay Voice Alert</Text>
            </Pressable>
            <Pressable
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: theme.surfaceAlt }]}
            >
              <Text style={[styles.closeBtnText, { color: theme.textSecondary }]}>
                Done
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function DetailRow({
  label,
  value,
  theme,
}: {
  label: string;
  value: string;
  theme: ThemePalette;
}) {
  return (
    <View style={[styles.detailRow, { borderBottomColor: theme.hairline }]}>
      <Text style={[styles.detailLabel, { color: theme.textMuted }]}>
        {label}
      </Text>
      <Text
        style={[styles.detailValue, { color: theme.text }]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 99,
    alignSelf: 'center',
    marginBottom: 18,
  },
  hero: {
    alignItems: 'center',
    marginBottom: 18,
  },
  checkCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  statusLabel: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  amount: {
    fontSize: 34,
    fontFamily: FontFamily.extraBold,
    marginTop: 4,
  },
  appPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 8,
  },
  appPillText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  detailsCard: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 18,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  utrRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 9,
  },
  utrRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailLabel: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  detailValue: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    maxWidth: '65%',
  },
  actions: {
    gap: 10,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  closeBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 14,
  },
  closeBtnText: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
});
