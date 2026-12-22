import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  SectionList,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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

type DatePreset = 'TODAY' | 'YESTERDAY' | '7D' | 'MONTH' | 'ALL';

interface MonthSelection {
  year: number;
  month: number;
}

interface MonthOption extends MonthSelection {
  key: string;
  monthName: string;
  shortLabel: string;
  fullLabel: string;
  isCurrent: boolean;
  count: number;
  total: number;
}

function makeMonthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

function getDateRange(
  preset: DatePreset,
  selectedMonth: MonthSelection
): { from?: string; to?: string; backendTo?: string } {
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
  if (preset === 'MONTH') {
    const start = new Date(selectedMonth.year, selectedMonth.month, 1, 0, 0, 0, 0);
    const nextMonthStart = new Date(
      selectedMonth.year,
      selectedMonth.month + 1,
      1,
      0,
      0,
      0,
      0
    );
    const monthEndInclusive = new Date(
      selectedMonth.year,
      selectedMonth.month + 1,
      0,
      23,
      59,
      59,
      999
    );
    return {
      from: start.toISOString(),
      to: nextMonthStart.toISOString(),
      backendTo: monthEndInclusive.toISOString(),
    };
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
  if (d.getFullYear() !== today.getFullYear()) {
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
    });
  }
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const {
    theme,
    merchant,
    transactions,
    nextCursor,
    replayTransactionVoice,
    refreshFromServer,
    loadMoreTransactions,
    fetchTransactionsForRange,
    exportCsvReport,
    showToast,
  } = useSoundbox();

  const [search, setSearch] = useState('');
  const [selectedApp, setSelectedApp] = useState('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<MonthSelection>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [loadingMonth, setLoadingMonth] = useState(false);
  const fetchedMonthsRef = useRef<Set<string>>(new Set());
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

  const selectedMonthKey = makeMonthKey(selectedMonth.year, selectedMonth.month);

  const monthOptions = useMemo<MonthOption[]>(() => {
    const now = new Date();
    const currentKey = makeMonthKey(now.getFullYear(), now.getMonth());
    const statsByMonth = new Map<string, { count: number; total: number }>();
    const monthSet = new Map<string, MonthSelection>();

    for (let i = 0; i < 12; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = makeMonthKey(d.getFullYear(), d.getMonth());
      monthSet.set(key, { year: d.getFullYear(), month: d.getMonth() });
    }

    for (const tx of transactions) {
      const d = new Date(tx.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const y = d.getFullYear();
      const m = d.getMonth();
      const key = makeMonthKey(y, m);
      if (!monthSet.has(key)) {
        monthSet.set(key, { year: y, month: m });
      }
      const prev = statsByMonth.get(key) || { count: 0, total: 0 };
      prev.count += 1;
      prev.total += tx.amount;
      statsByMonth.set(key, prev);
    }

    return Array.from(monthSet.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, ym]) => {
        const d = new Date(ym.year, ym.month, 1);
        const stat = statsByMonth.get(key) || { count: 0, total: 0 };
        return {
          key,
          year: ym.year,
          month: ym.month,
          monthName: d.toLocaleDateString('en-IN', {
            month: 'long',
          }),
          shortLabel: d.toLocaleDateString('en-IN', {
            month: 'short',
            year: 'numeric',
          }),
          fullLabel: d.toLocaleDateString('en-IN', {
            month: 'long',
            year: 'numeric',
          }),
          isCurrent: key === currentKey,
          count: stat.count,
          total: Math.round(stat.total * 100) / 100,
        };
      });
  }, [transactions]);

  const monthGroupsByYear = useMemo(() => {
    const groups = new Map<number, MonthOption[]>();
    for (const opt of monthOptions) {
      const list = groups.get(opt.year) || [];
      list.push(opt);
      groups.set(opt.year, list);
    }
    return Array.from(groups.entries()).map(([year, months]) => ({
      year,
      months,
    }));
  }, [monthOptions]);

  const activeMonthOption = useMemo(
    () =>
      monthOptions.find((m) => m.key === selectedMonthKey) || {
        key: selectedMonthKey,
        year: selectedMonth.year,
        month: selectedMonth.month,
        monthName: new Date(selectedMonth.year, selectedMonth.month, 1).toLocaleDateString(
          'en-IN',
          { month: 'long' }
        ),
        shortLabel: new Date(selectedMonth.year, selectedMonth.month, 1).toLocaleDateString(
          'en-IN',
          { month: 'short', year: 'numeric' }
        ),
        fullLabel: new Date(selectedMonth.year, selectedMonth.month, 1).toLocaleDateString(
          'en-IN',
          { month: 'long', year: 'numeric' }
        ),
        isCurrent: false,
        count: 0,
        total: 0,
      },
    [monthOptions, selectedMonthKey, selectedMonth.year, selectedMonth.month]
  );

  const loadSelectedMonthFromServer = useCallback(
    async (ym: MonthSelection, force = false) => {
      const cacheKey = `${merchant.merchantId}:${makeMonthKey(ym.year, ym.month)}`;
      if (!force && fetchedMonthsRef.current.has(cacheKey)) return;

      const range = getDateRange('MONTH', ym);
      if (!range.from) return;

      setLoadingMonth(true);
      try {
        await fetchTransactionsForRange(range.from, range.backendTo || range.to);
        fetchedMonthsRef.current.add(cacheKey);
      } catch {
        // Offline or network error: keep showing cached local transactions cleanly
      } finally {
        setLoadingMonth(false);
      }
    },
    [merchant.merchantId, fetchTransactionsForRange]
  );

  const handleSelectMonth = useCallback(
    (option: MonthOption) => {
      void Haptics.selectionAsync().catch(() => { });
      const nextYm = { year: option.year, month: option.month };
      setSelectedMonth(nextYm);
      setDatePreset('MONTH');
      setMonthPickerOpen(false);
      void loadSelectedMonthFromServer(nextYm);
    },
    [loadSelectedMonthFromServer]
  );

  const dateRange = useMemo(
    () => getDateRange(datePreset, selectedMonth),
    [datePreset, selectedMonth]
  );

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

  // Build week-by-week summary & month-over-month delta for Month tab
  const selectedMonthStats = useMemo(() => {
    const daysInMonth = new Date(
      selectedMonth.year,
      selectedMonth.month + 1,
      0
    ).getDate();
    const weekCount = Math.ceil(daysInMonth / 7);
    const weeks = Array.from({ length: weekCount }, (_, idx) => ({
      key: `w${idx + 1}`,
      label: `Wk ${idx + 1}`,
      total: 0,
    }));

    const monthStartMs = new Date(
      selectedMonth.year,
      selectedMonth.month,
      1,
      0,
      0,
      0,
      0
    ).getTime();
    const nextMonthStartMs = new Date(
      selectedMonth.year,
      selectedMonth.month + 1,
      1,
      0,
      0,
      0,
      0
    ).getTime();
    const prevMonthStartMs = new Date(
      selectedMonth.year,
      selectedMonth.month - 1,
      1,
      0,
      0,
      0,
      0
    ).getTime();

    let monthTotal = 0;
    let monthCount = 0;
    let prevMonthTotal = 0;

    for (const tx of transactions) {
      const txMs = new Date(tx.createdAt).getTime();
      if (!Number.isFinite(txMs)) continue;
      if (txMs >= monthStartMs && txMs < nextMonthStartMs) {
        if (selectedApp !== 'ALL' && tx.appName !== selectedApp) continue;
        monthTotal += tx.amount;
        monthCount += 1;
        const dayOfMonth = new Date(txMs).getDate();
        const wIdx = Math.min(weeks.length - 1, Math.floor((dayOfMonth - 1) / 7));
        weeks[wIdx].total += tx.amount;
      } else if (txMs >= prevMonthStartMs && txMs < monthStartMs) {
        if (selectedApp !== 'ALL' && tx.appName !== selectedApp) continue;
        prevMonthTotal += tx.amount;
      }
    }

    const maxWeekVal = Math.max(1, ...weeks.map((w) => w.total));
    const deltaPct =
      prevMonthTotal > 0
        ? Math.round(((monthTotal - prevMonthTotal) / prevMonthTotal) * 100)
        : monthTotal > 0
          ? 100
          : 0;
    const prevMonthShort = new Date(
      selectedMonth.year,
      selectedMonth.month - 1,
      1
    ).toLocaleDateString('en-IN', { month: 'short' });

    return {
      weeks,
      maxWeekVal,
      monthTotal: Math.round(monthTotal * 100) / 100,
      monthCount,
      prevMonthTotal,
      deltaPct,
      prevMonthShort,
    };
  }, [transactions, selectedMonth.year, selectedMonth.month, selectedApp]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromMs = dateRange.from ? new Date(dateRange.from).getTime() : null;
    const toMs = dateRange.to ? new Date(dateRange.to).getTime() : null;

    return transactions.filter((tx) => {
      if (selectedApp !== 'ALL' && tx.appName !== selectedApp) return false;
      const txMs = new Date(tx.createdAt).getTime();
      if (fromMs !== null && Number.isFinite(fromMs) && txMs < fromMs) return false;
      if (toMs !== null && Number.isFinite(toMs) && txMs >= toMs) return false;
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
    if (datePreset === 'MONTH') {
      await loadSelectedMonthFromServer(selectedMonth, true);
    }
    setRefreshing(false);
  };

  const handleExportCsv = async () => {
    try {
      const csvText = await exportCsvReport({
        appName: selectedApp,
        from: dateRange.from,
        to: dateRange.backendTo || dateRange.to,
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
            ...(['TODAY', 'YESTERDAY', '7D', 'MONTH', 'ALL'] as DatePreset[]).map((k) => ({
              kind: 'date' as const,
              key: k,
              label:
                k === 'TODAY'
                  ? 'Today'
                  : k === 'YESTERDAY'
                    ? 'Yesterday'
                    : k === '7D'
                      ? '7 Days'
                      : k === 'MONTH'
                        ? datePreset === 'MONTH'
                          ? activeMonthOption.shortLabel
                          : 'Month'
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
            const isMonthChip = item.kind === 'date' && item.key === 'MONTH';
            return (
              <Pressable
                onPress={() => {
                  if (item.kind === 'date') {
                    if (item.key === 'MONTH') {
                      void Haptics.selectionAsync().catch(() => { });
                      if (datePreset !== 'MONTH') {
                        setDatePreset('MONTH');
                        void loadSelectedMonthFromServer(selectedMonth);
                      }
                      setMonthPickerOpen(true);
                    } else {
                      setDatePreset(item.key as DatePreset);
                    }
                  } else {
                    setSelectedApp((prev) =>
                      prev === item.key ? 'ALL' : item.key
                    );
                  }
                }}
                style={[
                  styles.filterChip,
                  isMonthChip && styles.filterChipWithIcon,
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
                {isMonthChip ? (
                  <MaterialCommunityIcons
                    name={active && monthPickerOpen ? 'chevron-up' : 'chevron-down'}
                    size={15}
                    color={active ? '#FFFFFF' : theme.textSecondary}
                  />
                ) : null}
              </Pressable>
            );
          }}
        />

        <View style={styles.summaryStrip}>
          {datePreset === 'MONTH' ? (
            <View style={styles.monthSummaryLeft}>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => { });
                  setMonthPickerOpen(true);
                }}
                style={({ pressed }) => [
                  styles.monthDropdownTriggerChip,
                  {
                    backgroundColor: theme.primaryLight,
                    borderColor: theme.primaryMuted,
                  },
                  pressed && { opacity: 0.8 },
                ]}
                hitSlop={4}
              >
                <MaterialCommunityIcons
                  name="calendar-month-outline"
                  size={13}
                  color={theme.primaryAccent}
                />
                <Text style={[styles.monthDropdownTriggerText, { color: theme.primaryAccent }]}>
                  {activeMonthOption.fullLabel}
                </Text>
                <MaterialCommunityIcons
                  name={monthPickerOpen ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={theme.primaryAccent}
                />
              </Pressable>
              <Text style={[styles.summaryStripText, { color: theme.textMuted }]}>
                {filtered.length} payment{filtered.length === 1 ? '' : 's'}
                {selectedApp !== 'ALL' ? ` · ${selectedApp}` : ''}
              </Text>
              {loadingMonth ? (
                <ActivityIndicator
                  size="small"
                  color={theme.primaryAccent}
                  style={{ marginLeft: 2 }}
                />
              ) : null}
            </View>
          ) : (
            <Text style={[styles.summaryStripText, { color: theme.textMuted }]}>
              {filtered.length} payment{filtered.length === 1 ? '' : 's'}
              {selectedApp !== 'ALL' ? ` • ${selectedApp}` : ''}
            </Text>
          )}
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
          datePreset === 'MONTH' ? (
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
                    {activeMonthOption.fullLabel}
                  </Text>
                  <Text style={[styles.trendSub, { color: theme.textMuted }]}>
                    {selectedMonthStats.monthCount} payment
                    {selectedMonthStats.monthCount === 1 ? '' : 's'} •{' '}
                    {formatINR(selectedMonthStats.monthTotal)}
                  </Text>
                </View>
                {selectedMonthStats.prevMonthTotal > 0 ? (
                  <View
                    style={[
                      styles.deltaPill,
                      {
                        backgroundColor:
                          selectedMonthStats.deltaPct >= 0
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
                            selectedMonthStats.deltaPct >= 0
                              ? theme.success
                              : theme.danger,
                        },
                      ]}
                    >
                      {selectedMonthStats.deltaPct >= 0 ? '↑' : '↓'}{' '}
                      {Math.abs(selectedMonthStats.deltaPct)}% vs{' '}
                      {selectedMonthStats.prevMonthShort}
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => { });
                      setMonthPickerOpen(true);
                    }}
                    style={[
                      styles.deltaPill,
                      { backgroundColor: theme.primaryLight },
                    ]}
                  >
                    <Text
                      style={[styles.deltaText, { color: theme.primaryAccent }]}
                    >
                      Switch Month
                    </Text>
                  </Pressable>
                )}
              </View>

              <View style={styles.barsRow}>
                {selectedMonthStats.weeks.map((w) => {
                  const heightPct =
                    w.total > 0
                      ? Math.max(
                          14,
                          Math.round(
                            (w.total / selectedMonthStats.maxWeekVal) * 100
                          )
                        )
                      : 8;
                  return (
                    <View key={w.key} style={styles.barCol}>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: `${heightPct}%`,
                              backgroundColor:
                                w.total > 0
                                  ? theme.primaryAccent
                                  : theme.surfaceAlt,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[styles.barLabel, { color: theme.textMuted }]}>
                        {w.label}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : (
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
          )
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
          datePreset === 'ALL' && nextCursor ? (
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
              name={loadingMonth ? 'cloud-sync-outline' : 'receipt-text-outline'}
              size={38}
              color={theme.textMuted}
            />
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {loadingMonth
                ? `Loading ${activeMonthOption.fullLabel}...`
                : datePreset === 'MONTH'
                  ? `No payments in ${activeMonthOption.fullLabel}`
                  : 'No matching transactions'}
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              {datePreset === 'MONTH'
                ? 'Choose another month from the dropdown or switch to All Time.'
                : 'Payments received across any UPI app will appear here grouped by day.'}
            </Text>
            {datePreset === 'MONTH' && !loadingMonth ? (
              <Pressable
                onPress={() => setMonthPickerOpen(true)}
                style={[
                  styles.emptyActionBtn,
                  { backgroundColor: theme.primaryLight },
                ]}
              >
                <Text
                  style={[styles.emptyActionText, { color: theme.primaryAccent }]}
                >
                  Choose Another Month
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
      />

      {/* Clean Minimal Months Picker Dropdown Sheet */}
      <Modal
        visible={monthPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMonthPickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setMonthPickerOpen(false)}
        >
          <Pressable
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.surface,
                paddingBottom: Math.max(insets.bottom + 16, 22),
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.modalHandle, { backgroundColor: theme.border }]} />
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  Select Month
                </Text>
                <Text style={[styles.modalSub, { color: theme.textMuted }]}>
                  Filter collections by calendar month
                </Text>
              </View>
              <View style={styles.modalHeaderActions}>
                {!activeMonthOption.isCurrent ? (
                  <Pressable
                    onPress={() => {
                      const currentOpt = monthOptions.find((m) => m.isCurrent);
                      if (currentOpt) handleSelectMonth(currentOpt);
                    }}
                    style={({ pressed }) => [
                      styles.currentJumpPill,
                      { backgroundColor: theme.primaryLight },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.currentJumpText,
                        { color: theme.primaryAccent },
                      ]}
                    >
                      This Month
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => setMonthPickerOpen(false)}
                  hitSlop={10}
                  accessibilityLabel="Close Month Picker"
                  style={({ pressed }) => [
                    styles.modalCloseBtn,
                    { backgroundColor: theme.background },
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="close"
                    size={19}
                    color={theme.textSecondary}
                  />
                </Pressable>
              </View>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              showsVerticalScrollIndicator={false}
            >
              {monthGroupsByYear.map((group) => (
                <View key={group.year} style={styles.yearGroupBlock}>
                  <Text style={[styles.yearSectionLabel, { color: theme.textMuted }]}>
                    {group.year}
                  </Text>
                  <View
                    style={[
                      styles.monthGroupCard,
                      {
                        backgroundColor: theme.background,
                        borderColor: theme.hairline,
                      },
                    ]}
                  >
                    {group.months.map((opt, idx) => {
                      const selected =
                        opt.key === selectedMonthKey && datePreset === 'MONTH';
                      const isLast = idx === group.months.length - 1;
                      return (
                        <View key={opt.key}>
                          <Pressable
                            onPress={() => handleSelectMonth(opt)}
                            style={({ pressed }) => [
                              styles.monthOptionRow,
                              selected && { backgroundColor: theme.primaryLight },
                              pressed && !selected && { opacity: 0.75 },
                            ]}
                          >
                            <View style={styles.monthOptionLeft}>
                              <Text
                                style={[
                                  styles.monthOptionTitle,
                                  {
                                    color: selected
                                      ? theme.primaryAccent
                                      : theme.text,
                                  },
                                ]}
                              >
                                {opt.monthName}
                              </Text>
                              {opt.isCurrent ? (
                                <View
                                  style={[
                                    styles.currentMonthPill,
                                    { backgroundColor: theme.successLight },
                                  ]}
                                >
                                  <View
                                    style={[
                                      styles.currentMonthDot,
                                      { backgroundColor: theme.success },
                                    ]}
                                  />
                                  <Text
                                    style={[
                                      styles.currentMonthPillText,
                                      { color: theme.success },
                                    ]}
                                  >
                                    Current
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            <View style={styles.monthOptionRight}>
                              {opt.count > 0 ? (
                                <View style={styles.monthStatCol}>
                                  <Text
                                    style={[
                                      styles.monthTotalText,
                                      tabularNumsStyle,
                                      {
                                        color: selected
                                          ? theme.primaryAccent
                                          : theme.text,
                                      },
                                    ]}
                                  >
                                    {formatINR(opt.total)}
                                  </Text>
                                  <Text
                                    style={[
                                      styles.monthCountText,
                                      tabularNumsStyle,
                                      { color: theme.textMuted },
                                    ]}
                                  >
                                    {opt.count} payment{opt.count === 1 ? '' : 's'}
                                  </Text>
                                </View>
                              ) : (
                                <Text
                                  style={[
                                    styles.monthEmptyMeta,
                                    { color: theme.textMuted },
                                  ]}
                                >
                                  View
                                </Text>
                              )}

                              <View
                                style={[
                                  styles.monthCheckSlot,
                                  selected && {
                                    backgroundColor: theme.primary,
                                  },
                                ]}
                              >
                                {selected ? (
                                  <MaterialCommunityIcons
                                    name="check"
                                    size={13}
                                    color="#FFFFFF"
                                  />
                                ) : (
                                  <MaterialCommunityIcons
                                    name="chevron-right"
                                    size={16}
                                    color={theme.border}
                                  />
                                )}
                              </View>
                            </View>
                          </Pressable>
                          {!isLast ? (
                            <View
                              style={[
                                styles.monthRowDivider,
                                { backgroundColor: theme.hairline },
                              ]}
                            />
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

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
  filterChipWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingRight: 9,
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  monthSummaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    paddingRight: 8,
  },
  monthDropdownTriggerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  monthDropdownTriggerText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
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
  emptyActionBtn: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
  },
  emptyActionText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.46)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 10,
    paddingHorizontal: 18,
    maxHeight: '76%',
  },
  modalHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    opacity: 0.55,
    marginBottom: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  currentJumpPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  currentJumpText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
  },
  modalTitle: {
    fontSize: 17.5,
    fontFamily: FontFamily.extraBold,
    letterSpacing: -0.2,
  },
  modalSub: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: {
    maxHeight: 420,
  },
  modalScrollContent: {
    paddingBottom: 6,
  },
  yearGroupBlock: {
    marginBottom: 14,
  },
  yearSectionLabel: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.4,
    marginBottom: 6,
    marginLeft: 4,
  },
  monthGroupCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  monthOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  monthRowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 14,
  },
  monthOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 10,
  },
  monthOptionTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  currentMonthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  currentMonthDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  currentMonthPillText: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
  },
  monthOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  monthStatCol: {
    alignItems: 'flex-end',
  },
  monthTotalText: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
  monthCountText: {
    fontSize: 10.5,
    fontFamily: FontFamily.medium,
    marginTop: 1,
  },
  monthEmptyMeta: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
  },
  monthCheckSlot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
