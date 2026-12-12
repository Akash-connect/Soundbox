import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  SectionList,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  cardShadowStyle,
  formatINR,
  tabularNumsStyle,
} from '@/src/constants/theme';
import { TransactionRow } from '@/src/components/TransactionRow';
import { ReceiptModal } from '@/src/components/ReceiptModal';
import { PaymentTransaction } from '@/src/types/soundbox';
import { resolveSenderDisplayName } from '@/src/utils/upiParser';

const DEFAULT_APP_FILTERS = [
  'PhonePe',
  'Google Pay',
  'Paytm',
  'BHIM',
  'Bank SMS',
  'UPI',
];

type DatePreset = 'TODAY' | 'YESTERDAY' | '7D' | 'ALL';

function getDateRange(preset: DatePreset): { from?: string; to?: string } {
  const now = new Date();
  if (preset === 'TODAY') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString() };
  }
  if (preset === 'YESTERDAY') {
    const start = new Date(now);
    start.setDate(start.getDate() - 1);
    start.setHours(0, 0, 0, 0);
    const end = new Date(now);
    end.setHours(0, 0, 0, 0);
    return { from: start.toISOString(), to: end.toISOString() };
  }
  if (preset === '7D') {
    const start = new Date(now);
    start.setDate(start.getDate() - 7);
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString() };
  }
  return {};
}

function getDayBucketLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  const dayStart = new Date(d);
  dayStart.setHours(0, 0, 0, 0);

  if (dayStart.getTime() === today.getTime()) return 'Today';
  if (dayStart.getTime() === yesterday.getTime()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export default function HistoryScreen() {
  const {
    theme,
    merchant,
    transactions,
    nextCursor,
    replayTransactionVoice,
    refreshFromServer,
    loadMoreTransactions,
    exportCsvReport,
    showToast,
  } = useSoundbox();

  const [search, setSearch] = useState('');
  const [selectedApp, setSelectedApp] = useState('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedTx, setSelectedTx] = useState<PaymentTransaction | null>(null);

  const handleLoadMore = async () => {
    if (loadingMore || !nextCursor) return;
    setLoadingMore(true);
    try {
      await loadMoreTransactions();
    } finally {
      setLoadingMore(false);
    }
  };

  const dateRange = useMemo(() => getDateRange(datePreset), [datePreset]);

  const dynamicAppFilters = useMemo(() => {
    const apps = new Set<string>(DEFAULT_APP_FILTERS);
    for (const tx of transactions) {
      if (tx.appName?.trim()) apps.add(tx.appName.trim());
    }
    return Array.from(apps);
  }, [transactions]);

  // Build 7-day trend chart & Today vs Yesterday delta
  const sevenDayStats = useMemo(() => {
    const days: { key: string; label: string; total: number }[] = [];
    const now = new Date();
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(now);
      d.setDate(d.getDate() - offset);
      d.setHours(0, 0, 0, 0);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { weekday: 'narrow' });
      days.push({ key, label, total: 0 });
    }

    const byKey = new Map(days.map((d) => [d.key, d]));
    for (const tx of transactions) {
      const key = tx.createdAt.slice(0, 10);
      const bucket = byKey.get(key);
      if (bucket) bucket.total += tx.amount;
    }

    const maxVal = Math.max(1, ...days.map((d) => d.total));
    const todayVal = days[days.length - 1]?.total || 0;
    const yesterdayVal = days[days.length - 2]?.total || 0;
    const deltaPct =
      yesterdayVal > 0
        ? Math.round(((todayVal - yesterdayVal) / yesterdayVal) * 100)
        : todayVal > 0
          ? 100
          : 0;

    return { days, maxVal, todayVal, yesterdayVal, deltaPct };
  }, [transactions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (selectedApp !== 'ALL' && tx.appName !== selectedApp) return false;
      if (dateRange.from && tx.createdAt < dateRange.from) return false;
      if (dateRange.to && tx.createdAt >= dateRange.to) return false;
      if (!q) return true;
      return (
        resolveSenderDisplayName(tx).toLowerCase().includes(q) ||
        (tx.payerVpa || '').toLowerCase().includes(q) ||
        String(tx.amount).includes(q) ||
        tx.appName.toLowerCase().includes(q)
      );
    });
  }, [transactions, search, selectedApp, dateRange]);

  const sections = useMemo(() => {
    const groups = new Map<string, { total: number; data: PaymentTransaction[] }>();
    for (const tx of filtered) {
      const label = getDayBucketLabel(tx.createdAt);
      const entry = groups.get(label) || { total: 0, data: [] };
      entry.total += tx.amount;
      entry.data.push(tx);
      groups.set(label, entry);
    }
    return Array.from(groups.entries()).map(([title, val]) => ({
      title,
      total: Math.round(val.total * 100) / 100,
      data: val.data,
    }));
  }, [filtered]);

  const filteredTotal = useMemo(
    () => filtered.reduce((sum, tx) => sum + tx.amount, 0),
    [filtered]
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshFromServer();
    setRefreshing(false);
  };

  const handleExportCsv = async () => {
    try {
      const csvText = await exportCsvReport({
        appName: selectedApp,
        from: dateRange.from,
        to: dateRange.to,
        search: search.trim() || undefined,
      });

      if (Platform.OS === 'web') {
        await Share.share({ message: csvText });
        return;
      }

      const filename = `soundbox-${merchant.merchantId}-${new Date().toISOString().slice(0, 10)}.csv`;
      const file = new File(Paths.cache, filename);
      file.write(csvText);

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'text/csv',
          dialogTitle: 'Export Payment History CSV',
        });
      } else {
        await Share.share({ message: csvText });
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not export CSV', 'error');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View
        style={[
          styles.topPanel,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.hairline,
          },
        ]}
      >
        <View style={styles.searchRow}>
          <View
            style={[styles.searchBox, { backgroundColor: theme.background }]}
          >
            <MaterialCommunityIcons
              name="magnify"
              size={18}
              color={theme.textMuted}
            />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search sender, app, or amount..."
              placeholderTextColor={theme.textMuted}
              style={[styles.searchInput, { color: theme.text }]}
            />
            {search ? (
              <Pressable
                onPress={() => setSearch('')}
                accessibilityLabel="Clear search"
                accessibilityRole="button"
              >
                <MaterialCommunityIcons
                  name="close-circle"
                  size={16}
                  color={theme.textMuted}
                />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            onPress={handleExportCsv}
            accessibilityRole="button"
            accessibilityLabel="Export payment history as CSV"
            style={[styles.exportBtn, { backgroundColor: theme.primaryLight }]}
          >
            <MaterialCommunityIcons
              name="download-outline"
              size={18}
              color={theme.primaryAccent}
            />
          </Pressable>
        </View>

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          data={[
            ...(['TODAY', 'YESTERDAY', '7D', 'ALL'] as DatePreset[]).map((k) => ({
              kind: 'date' as const,
              key: k,
              label:
                k === 'TODAY'
                  ? 'Today'
                  : k === 'YESTERDAY'
                    ? 'Yesterday'
                    : k === '7D'
                      ? '7 Days'
                      : 'All Time',
            })),
            ...dynamicAppFilters.map((a) => ({
              kind: 'app' as const,
              key: a,
              label: a,
            })),
          ]}
          keyExtractor={(item) => `${item.kind}:${item.key}`}
          contentContainerStyle={styles.filterList}
          renderItem={({ item }) => {
            const active =
              item.kind === 'date'
                ? datePreset === item.key
                : selectedApp === item.key;
            return (
              <Pressable
                onPress={() => {
                  if (item.kind === 'date') {
                    setDatePreset(item.key as DatePreset);
                  } else {
                    setSelectedApp((prev) =>
                      prev === item.key ? 'ALL' : item.key
                    );
                  }
                }}
                style={[
                  styles.filterChip,
                  { backgroundColor: theme.surfaceAlt },
                  active && { backgroundColor: theme.primary },
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: theme.textSecondary },
                    active && { color: '#FFFFFF' },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          }}
        />

        <View style={styles.summaryStrip}>
          <Text style={[styles.summaryStripText, { color: theme.textMuted }]}>
            {filtered.length} payment{filtered.length === 1 ? '' : 's'}
            {selectedApp !== 'ALL' ? ` • ${selectedApp}` : ''}
          </Text>
          <Text
            style={[
              styles.summaryStripTotal,
              tabularNumsStyle,
              { color: theme.primaryAccent },
            ]}
          >
            {formatINR(filteredTotal)}
          </Text>
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={refreshing}
        onRefresh={onRefresh}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <View
            style={[
              styles.trendCard,
              cardShadowStyle,
              { backgroundColor: theme.surface },
            ]}
          >
            <View style={styles.trendTop}>
              <View>
                <Text style={[styles.trendTitle, { color: theme.text }]}>
                  7-Day Collection
                </Text>
                <Text style={[styles.trendSub, { color: theme.textMuted }]}>
                  Today {formatINR(sevenDayStats.todayVal)}
                </Text>
              </View>
              <View
                style={[
                  styles.deltaPill,
                  {
                    backgroundColor:
                      sevenDayStats.deltaPct >= 0
                        ? theme.successLight
                        : theme.dangerLight,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.deltaText,
                    tabularNumsStyle,
                    {
                      color:
                        sevenDayStats.deltaPct >= 0
                          ? theme.success
                          : theme.danger,
                    },
                  ]}
                >
                  {sevenDayStats.deltaPct >= 0 ? '↑' : '↓'}{' '}
                  {Math.abs(sevenDayStats.deltaPct)}% vs yesterday
                </Text>
              </View>
            </View>

            <View style={styles.barsRow}>
              {sevenDayStats.days.map((d, idx) => {
                const isToday = idx === sevenDayStats.days.length - 1;
                const heightPct =
                  d.total > 0
                    ? Math.max(14, Math.round((d.total / sevenDayStats.maxVal) * 100))
                    : 8;
                return (
                  <View key={d.key} style={styles.barCol}>
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            height: `${heightPct}%`,
                            backgroundColor: isToday
                              ? theme.primaryAccent
                              : d.total > 0
                                ? theme.primaryMuted
                                : theme.surfaceAlt,
                          },
                        ]}
                      />
                    </View>
                    <Text
                      style={[
                        styles.barLabel,
                        {
                          color: isToday ? theme.primaryAccent : theme.textMuted,
                        },
                      ]}
                    >
                      {d.label}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>
              {section.title}
            </Text>
            <Text
              style={[
                styles.sectionTotal,
                tabularNumsStyle,
                { color: theme.text },
              ]}
            >
              {formatINR(section.total)}
            </Text>
          </View>
        )}
        renderItem={({ item, index, section }) => {
          const isFirst = index === 0;
          const isLast = index === section.data.length - 1;
          return (
            <View
              style={[
                styles.rowCardShell,
                cardShadowStyle,
                { backgroundColor: theme.surface },
                isFirst && styles.rowCardTop,
                isLast && styles.rowCardBottom,
              ]}
            >
              <TransactionRow
                transaction={item}
                onReplay={replayTransactionVoice}
                onPress={setSelectedTx}
                showDivider={!isLast}
              />
            </View>
          );
        }}
        ListFooterComponent={
          nextCursor ? (
            <Pressable
              onPress={() => void handleLoadMore()}
              disabled={loadingMore}
              style={[
                styles.loadMoreBtn,
                {
                  backgroundColor: theme.primaryLight,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                },
                loadingMore && { opacity: 0.75 },
              ]}
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={theme.primaryAccent} />
              ) : null}
              <Text
                style={[styles.loadMoreText, { color: theme.primaryAccent }]}
              >
                {loadingMore ? 'Loading older transactions...' : 'Load Older Transactions'}
              </Text>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <MaterialCommunityIcons
              name="receipt-text-outline"
              size={38}
              color={theme.textMuted}
            />
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              No matching transactions
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              Payments received across any UPI app will appear here grouped by day.
            </Text>
          </View>
        }
      />

      <ReceiptModal
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
        onReplay={replayTransactionVoice}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topPanel: {
    paddingTop: 6,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: FontFamily.regular,
  },
  exportBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterList: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  summaryStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  summaryStripText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  summaryStripTotal: {
    fontSize: 14,
    fontFamily: FontFamily.extraBold,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  trendCard: {
    borderRadius: 20,
    padding: 16,
    marginTop: 14,
  },
  trendTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  trendTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  trendSub: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 2,
  },
  deltaPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  deltaText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 68,
    gap: 8,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
  },
  barTrack: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  barFill: {
    width: 16,
    borderRadius: 6,
  },
  barLabel: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    marginTop: 6,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  sectionTotal: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  rowCardShell: {
    overflow: 'hidden',
  },
  rowCardTop: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  rowCardBottom: {
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
  },
  loadMoreBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  loadMoreText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    marginTop: 12,
  },
  emptySub: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
});
