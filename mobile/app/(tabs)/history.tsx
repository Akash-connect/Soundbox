import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
  getAppBrand,
  tabularNumsStyle,
} from '@/src/constants/theme';
import { TransactionRow } from '@/src/components/TransactionRow';
import { ReceiptModal } from '@/src/components/ReceiptModal';
import {
  UpiAppIcon,
  resolvePaymentAppIconId,
  resolveTransactionAppIconUri,
  useInstalledUpiAppIcons,
} from '@/src/components/UpiAppIcon';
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

const WEEKDAY_HEADERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

type DatePreset = 'ALL' | 'TODAY' | 'YESTERDAY' | '7D' | 'MONTH' | 'CUSTOM';

interface MonthSelection {
  year: number;
  month: number;
}

interface LocalDateValue {
  year: number;
  month: number;
  day: number;
}

interface CustomDateRange {
  start: LocalDateValue;
  end: LocalDateValue;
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

const PERIOD_PRESET_OPTIONS: Array<{
  key: Exclude<DatePreset, 'MONTH'>;
  label: string;
  subtitle: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
}> = [
  {
    key: 'ALL',
    label: 'All Time',
    subtitle: 'Show complete payment history',
    icon: 'history',
  },
  {
    key: 'TODAY',
    label: 'Today',
    subtitle: 'Collections received today',
    icon: 'calendar-today',
  },
  {
    key: 'YESTERDAY',
    label: 'Yesterday',
    subtitle: 'Previous day collections',
    icon: 'calendar-arrow-left',
  },
  {
    key: '7D',
    label: 'Last 7 Days',
    subtitle: 'Rolling 7-day window',
    icon: 'calendar-week',
  },
  {
    key: 'CUSTOM',
    label: 'Custom Date',
    subtitle: 'Pick exact start & end dates',
    icon: 'calendar-range',
  },
];

function makeMonthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

function makeCustomRangeKey(range: CustomDateRange): string {
  return `${range.start.year}-${range.start.month}-${range.start.day}_${range.end.year}-${range.end.month}-${range.end.day}`;
}

function toLocalDateValue(date: Date): LocalDateValue {
  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    day: date.getDate(),
  };
}

function toDateNumber(d: LocalDateValue): number {
  return d.year * 10000 + (d.month + 1) * 100 + d.day;
}

function isSameLocalDate(a: LocalDateValue, b: LocalDateValue): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

function formatShortLocalDate(d: LocalDateValue, includeYear = false): string {
  return new Date(d.year, d.month, d.day).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

function formatCompactCustomRange(range: CustomDateRange): string {
  if (isSameLocalDate(range.start, range.end)) {
    return formatShortLocalDate(range.start);
  }
  if (
    range.start.year === range.end.year &&
    range.start.month === range.end.month
  ) {
    const mon = new Date(
      range.start.year,
      range.start.month,
      1
    ).toLocaleDateString('en-IN', { month: 'short' });
    return `${range.start.day}–${range.end.day} ${mon}`;
  }
  return `${formatShortLocalDate(range.start)}–${formatShortLocalDate(range.end)}`;
}

function formatFullCustomRange(range: CustomDateRange): string {
  if (isSameLocalDate(range.start, range.end)) {
    return formatShortLocalDate(range.start, true);
  }
  if (range.start.year === range.end.year) {
    return `${formatShortLocalDate(range.start)} – ${formatShortLocalDate(range.end, true)}`;
  }
  return `${formatShortLocalDate(range.start, true)} – ${formatShortLocalDate(range.end, true)}`;
}

function buildCalendarWeeks(
  year: number,
  month: number
): Array<Array<LocalDateValue | null>> {
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<LocalDateValue | null> = [];

  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ year, month, day });
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  const weeks: Array<Array<LocalDateValue | null>> = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

function getDateRange(
  preset: DatePreset,
  selectedMonth: MonthSelection,
  customRange: CustomDateRange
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
  if (preset === 'CUSTOM') {
    const start = new Date(
      customRange.start.year,
      customRange.start.month,
      customRange.start.day,
      0,
      0,
      0,
      0
    );
    const nextDayStart = new Date(
      customRange.end.year,
      customRange.end.month,
      customRange.end.day + 1,
      0,
      0,
      0,
      0
    );
    const endInclusive = new Date(
      customRange.end.year,
      customRange.end.month,
      customRange.end.day,
      23,
      59,
      59,
      999
    );
    return {
      from: start.toISOString(),
      to: nextDayStart.toISOString(),
      backendTo: endInclusive.toISOString(),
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
  const systemAppIcons = useInstalledUpiAppIcons();
  const {
    theme,
    merchant,
    transactions,
    nextCursor,
    isCashierTotalsHidden,
    replayTransactionVoice,
    refreshFromServer,
    loadMoreTransactions,
    fetchTransactionsForRange,
    exportCsvReport,
    showToast,
  } = useSoundbox();

  useEffect(() => {
    if (isCashierTotalsHidden) {
      setDatePreset('ALL');
      setDatePickerOpen(false);
      setMonthPickerOpen(false);
    }
  }, [isCashierTotalsHidden]);

  const [search, setSearch] = useState('');
  const [selectedApp, setSelectedApp] = useState('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<MonthSelection>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [customRange, setCustomRange] = useState<CustomDateRange>(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 6);
    return { start: toLocalDateValue(start), end: toLocalDateValue(end) };
  });

  // 3 section dropdown sheets
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [showCustomCalendar, setShowCustomCalendar] = useState(false);
  const [calendarCursor, setCalendarCursor] = useState<MonthSelection>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [draftStart, setDraftStart] = useState<LocalDateValue | null>(null);
  const [draftEnd, setDraftEnd] = useState<LocalDateValue | null>(null);

  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [appPickerOpen, setAppPickerOpen] = useState(false);

  const [loadingRange, setLoadingRange] = useState(false);
  const fetchedRangesRef = useRef<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedTx, setSelectedTx] = useState<PaymentTransaction | null>(null);

  const todayLocal = useMemo(() => toLocalDateValue(new Date()), []);
  const todayNum = toDateNumber(todayLocal);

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
        monthName: new Date(
          selectedMonth.year,
          selectedMonth.month,
          1
        ).toLocaleDateString('en-IN', { month: 'long' }),
        shortLabel: new Date(
          selectedMonth.year,
          selectedMonth.month,
          1
        ).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
        fullLabel: new Date(
          selectedMonth.year,
          selectedMonth.month,
          1
        ).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
        isCurrent: false,
        count: 0,
        total: 0,
      },
    [monthOptions, selectedMonthKey, selectedMonth.year, selectedMonth.month]
  );

  const fetchRangeWithCache = useCallback(
    async (
      cacheId: string,
      fromIso?: string,
      toIso?: string,
      force = false
    ) => {
      if (!fromIso) return;
      const cacheKey = `${merchant.merchantId}:${cacheId}`;
      if (!force && fetchedRangesRef.current.has(cacheKey)) return;

      setLoadingRange(true);
      try {
        await fetchTransactionsForRange(fromIso, toIso);
        fetchedRangesRef.current.add(cacheKey);
      } catch {
        // Offline or network error: keep showing cached local transactions cleanly
      } finally {
        setLoadingRange(false);
      }
    },
    [merchant.merchantId, fetchTransactionsForRange]
  );

  const loadSelectedMonthFromServer = useCallback(
    async (ym: MonthSelection, force = false) => {
      const range = getDateRange('MONTH', ym, customRange);
      await fetchRangeWithCache(
        `month:${makeMonthKey(ym.year, ym.month)}`,
        range.from,
        range.backendTo || range.to,
        force
      );
    },
    [customRange, fetchRangeWithCache]
  );

  const loadCustomRangeFromServer = useCallback(
    async (rangeVal: CustomDateRange, force = false) => {
      const range = getDateRange('CUSTOM', selectedMonth, rangeVal);
      await fetchRangeWithCache(
        `custom:${makeCustomRangeKey(rangeVal)}`,
        range.from,
        range.backendTo || range.to,
        force
      );
    },
    [selectedMonth, fetchRangeWithCache]
  );

  const openDatePickerModal = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    if (datePreset === 'CUSTOM') {
      setShowCustomCalendar(true);
      setDraftStart(customRange.start);
      setDraftEnd(customRange.end);
      setCalendarCursor({
        year: customRange.end.year,
        month: customRange.end.month,
      });
    } else {
      setShowCustomCalendar(false);
      setDraftStart(customRange.start);
      setDraftEnd(customRange.end);
      const now = new Date();
      setCalendarCursor({ year: now.getFullYear(), month: now.getMonth() });
    }
    setDatePickerOpen(true);
  }, [datePreset, customRange]);

  const handleSelectDatePreset = useCallback(
    (preset: Exclude<DatePreset, 'MONTH'>) => {
      void Haptics.selectionAsync().catch(() => {});
      if (preset === 'CUSTOM') {
        setShowCustomCalendar(true);
        if (!draftStart) {
          setDraftStart(customRange.start);
          setDraftEnd(customRange.end);
        }
        return;
      }
      setDatePreset(preset);
      setDatePickerOpen(false);
    },
    [customRange, draftStart]
  );

  const handleTapCalendarDay = useCallback((dayVal: LocalDateValue) => {
    void Haptics.selectionAsync().catch(() => {});
    setDraftStart((prevStart) => {
      if (!prevStart || draftEnd !== null) {
        setDraftEnd(null);
        return dayVal;
      }
      if (toDateNumber(dayVal) < toDateNumber(prevStart)) {
        setDraftEnd(prevStart);
        return dayVal;
      }
      setDraftEnd(dayVal);
      return prevStart;
    });
  }, [draftEnd]);

  const handleApplyCustomRange = useCallback(() => {
    if (!draftStart) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const resolvedRange: CustomDateRange = {
      start: draftStart,
      end: draftEnd || draftStart,
    };
    setCustomRange(resolvedRange);
    setDatePreset('CUSTOM');
    setDatePickerOpen(false);
    void loadCustomRangeFromServer(resolvedRange);
  }, [draftStart, draftEnd, loadCustomRangeFromServer]);

  const handleSelectMonth = useCallback(
    (option: MonthOption) => {
      void Haptics.selectionAsync().catch(() => {});
      const nextYm = { year: option.year, month: option.month };
      setSelectedMonth(nextYm);
      setDatePreset('MONTH');
      setMonthPickerOpen(false);
      void loadSelectedMonthFromServer(nextYm);
    },
    [loadSelectedMonthFromServer]
  );

  const dateRange = useMemo(
    () => getDateRange(datePreset, selectedMonth, customRange),
    [datePreset, selectedMonth, customRange]
  );

  const appFilterStats = useMemo(() => {
    const counts = new Map<string, { count: number; total: number }>();
    for (const name of DEFAULT_APP_FILTERS) {
      counts.set(name, { count: 0, total: 0 });
    }
    for (const tx of transactions) {
      const name = tx.appName?.trim();
      if (!name) continue;
      const prev = counts.get(name) || { count: 0, total: 0 };
      prev.count += 1;
      prev.total += tx.amount;
      counts.set(name, prev);
    }
    return Array.from(counts.entries())
      .map(([name, stat]) => ({
        name,
        count: stat.count,
        total: Math.round(stat.total * 100) / 100,
      }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.name.localeCompare(b.name);
      });
  }, [transactions]);

  // 7-day trend chart & Today vs Yesterday delta
  const sevenDayStats = useMemo(() => {
    const days: { key: string; label: string; total: number }[] = [];
    const now = new Date();
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(now);
      d.setDate(d.getDate() - offset);
      d.setHours(0, 0, 0, 0);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { weekday: 'narrow' });
      days.push({ key, label, total: 0 });
    }

    const byKey = new Map(days.map((d) => [d.key, d]));
    for (const tx of transactions) {
      if (selectedApp !== 'ALL' && tx.appName !== selectedApp) continue;
      const d = new Date(tx.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
  }, [transactions, selectedApp]);

  // Week-by-week summary & month-over-month delta for Month tab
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
        (tx.branchNote || '').toLowerCase().includes(q) ||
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

  const calendarWeeks = useMemo(
    () => buildCalendarWeeks(calendarCursor.year, calendarCursor.month),
    [calendarCursor.year, calendarCursor.month]
  );

  const calendarMonthLabel = useMemo(
    () =>
      new Date(calendarCursor.year, calendarCursor.month, 1).toLocaleDateString(
        'en-IN',
        { month: 'long', year: 'numeric' }
      ),
    [calendarCursor.year, calendarCursor.month]
  );

  const canGoNextCalendarMonth =
    calendarCursor.year < todayLocal.year ||
    (calendarCursor.year === todayLocal.year &&
      calendarCursor.month < todayLocal.month);

  const stepCalendarMonth = useCallback((delta: number) => {
    void Haptics.selectionAsync().catch(() => {});
    setCalendarCursor((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }, []);

  const hasActiveFilter = datePreset !== 'ALL' || selectedApp !== 'ALL';

  const handleResetFilters = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setDatePreset('ALL');
    setSelectedApp('ALL');
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshFromServer();
    if (datePreset === 'MONTH') {
      await loadSelectedMonthFromServer(selectedMonth, true);
    } else if (datePreset === 'CUSTOM') {
      await loadCustomRangeFromServer(customRange, true);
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

  // Labels & active states for the 3 clean filter sections
  const periodPillLabel =
    datePreset === 'TODAY'
      ? 'Today'
      : datePreset === 'YESTERDAY'
        ? 'Yesterday'
        : datePreset === '7D'
          ? '7 Days'
          : datePreset === 'CUSTOM'
            ? formatCompactCustomRange(customRange)
            : datePreset === 'MONTH'
              ? 'Date'
              : 'All Time';

  const isPeriodHighlighted =
    datePreset === 'TODAY' ||
    datePreset === 'YESTERDAY' ||
    datePreset === '7D' ||
    datePreset === 'CUSTOM';

  const isMonthActive = datePreset === 'MONTH';
  const monthPillLabel = isMonthActive ? activeMonthOption.shortLabel : 'Month';

  const isAppActive = selectedApp !== 'ALL';
  const appPillLabel = isAppActive ? selectedApp : 'All Apps';
  const selectedAppIconUri = isAppActive
    ? resolveTransactionAppIconUri(systemAppIcons, selectedApp)
    : undefined;
  const selectedAppIconId = isAppActive
    ? resolvePaymentAppIconId(selectedApp)
    : null;

  const customDaySpan = useMemo(() => {
    const startMs = new Date(
      customRange.start.year,
      customRange.start.month,
      customRange.start.day
    ).getTime();
    const endMs = new Date(
      customRange.end.year,
      customRange.end.month,
      customRange.end.day
    ).getTime();
    return Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
  }, [customRange]);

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
        {/* Search + Export */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: theme.background,
                borderColor: theme.hairline,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="magnify"
              size={18}
              color={theme.textMuted}
            />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search sender, app, branch, or amount..."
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

          {!isCashierTotalsHidden ? (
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
          ) : null}
        </View>

        {/* Filter Sections: Date & Month hidden when Cashier Totals Locked */}
        <View style={styles.filterSectionsRow}>
          {isCashierTotalsHidden ? (
            <View
              style={[
                styles.sectionFilterBtn,
                {
                  flex: 2,
                  justifyContent: 'flex-start',
                  paddingHorizontal: 11,
                  backgroundColor: theme.primaryLight,
                  borderColor: theme.primaryMuted,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="lock-outline"
                size={13}
                color={theme.primaryAccent}
              />
              <Text
                style={[
                  styles.sectionFilterText,
                  { color: theme.primaryAccent },
                ]}
                numberOfLines={1}
              >
                Totals Hidden by Admin
              </Text>
            </View>
          ) : (
            <>
              {/* Section 1: Date / Custom Date */}
              <Pressable
                onPress={openDatePickerModal}
                accessibilityRole="button"
                accessibilityLabel="Filter by date range or custom date"
                style={({ pressed }) => [
                  styles.sectionFilterBtn,
                  {
                    backgroundColor: isPeriodHighlighted
                      ? theme.primaryLight
                      : theme.surfaceAlt,
                    borderColor: isPeriodHighlighted
                      ? theme.primaryAccent
                      : theme.hairline,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={
                    datePreset === 'CUSTOM'
                      ? 'calendar-range'
                      : 'calendar-clock-outline'
                  }
                  size={14}
                  color={
                    isPeriodHighlighted ? theme.primaryAccent : theme.textSecondary
                  }
                />
                <Text
                  style={[
                    styles.sectionFilterText,
                    {
                      color: isPeriodHighlighted ? theme.primaryAccent : theme.text,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {periodPillLabel}
                </Text>
                <MaterialCommunityIcons
                  name={datePickerOpen ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={
                    isPeriodHighlighted ? theme.primaryAccent : theme.textMuted
                  }
                />
              </Pressable>

              {/* Section 2: Month */}
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  setMonthPickerOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Filter by month"
                style={({ pressed }) => [
                  styles.sectionFilterBtn,
                  {
                    backgroundColor: isMonthActive
                      ? theme.primaryLight
                      : theme.surfaceAlt,
                    borderColor: isMonthActive
                      ? theme.primaryAccent
                      : theme.hairline,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="calendar-month-outline"
                  size={14}
                  color={isMonthActive ? theme.primaryAccent : theme.textSecondary}
                />
                <Text
                  style={[
                    styles.sectionFilterText,
                    { color: isMonthActive ? theme.primaryAccent : theme.text },
                  ]}
                  numberOfLines={1}
                >
                  {monthPillLabel}
                </Text>
                <MaterialCommunityIcons
                  name={monthPickerOpen ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={isMonthActive ? theme.primaryAccent : theme.textMuted}
                />
              </Pressable>
            </>
          )}

          {/* Section 3: App */}
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setAppPickerOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Filter by UPI payment app"
            style={({ pressed }) => [
              styles.sectionFilterBtn,
              {
                backgroundColor: isAppActive
                  ? theme.primaryLight
                  : theme.surfaceAlt,
                borderColor: isAppActive ? theme.primaryAccent : theme.hairline,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            {isAppActive && (selectedAppIconUri || selectedAppIconId) ? (
              <UpiAppIcon
                id={selectedAppIconId || 'upi'}
                size={15}
                systemIconUri={selectedAppIconUri}
              />
            ) : (
              <MaterialCommunityIcons
                name="apps"
                size={14}
                color={isAppActive ? theme.primaryAccent : theme.textSecondary}
              />
            )}
            <Text
              style={[
                styles.sectionFilterText,
                { color: isAppActive ? theme.primaryAccent : theme.text },
              ]}
              numberOfLines={1}
            >
              {appPillLabel}
            </Text>
            <MaterialCommunityIcons
              name={appPickerOpen ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={isAppActive ? theme.primaryAccent : theme.textMuted}
            />
          </Pressable>
        </View>

        {/* Quiet Summary Strip */}
        <View style={styles.summaryStrip}>
          <View style={styles.summaryLeft}>
            <Text style={[styles.summaryStripText, { color: theme.textMuted }]}>
              {isCashierTotalsHidden
                ? `Showing recent counter payments${isAppActive ? ` · ${selectedApp}` : ''}`
                : `${filtered.length} payment${filtered.length === 1 ? '' : 's'}${isAppActive ? ` · ${selectedApp}` : ''}`}
            </Text>
            {hasActiveFilter ? (
              <Pressable
                onPress={handleResetFilters}
                hitSlop={6}
                style={[
                  styles.resetChip,
                  { backgroundColor: theme.surfaceAlt },
                ]}
              >
                <Text
                  style={[
                    styles.resetChipText,
                    { color: theme.primaryAccent },
                  ]}
                >
                  Reset
                </Text>
              </Pressable>
            ) : null}
            {loadingRange ? (
              <ActivityIndicator
                size="small"
                color={theme.primaryAccent}
                style={{ marginLeft: 4 }}
              />
            ) : null}
          </View>
          {!isCashierTotalsHidden ? (
            <Text
              style={[
                styles.summaryStripTotal,
                tabularNumsStyle,
                { color: theme.primaryAccent },
              ]}
            >
              {formatINR(filteredTotal)}
            </Text>
          ) : null}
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
          isCashierTotalsHidden ? undefined : datePreset === 'CUSTOM' ? (
            <View
              style={[
                styles.trendCard,
                !theme.isDark && cardShadowStyle,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.hairline,
                },
              ]}
            >
              <View style={styles.trendTop}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={[styles.trendTitle, { color: theme.text }]}>
                    {formatFullCustomRange(customRange)}
                  </Text>
                  <Text style={[styles.trendSub, { color: theme.textMuted }]}>
                    {filtered.length} payment{filtered.length === 1 ? '' : 's'} ·{' '}
                    {customDaySpan} day{customDaySpan === 1 ? '' : 's'} ·{' '}
                    {formatINR(filteredTotal)}
                  </Text>
                </View>
                <Pressable
                  onPress={openDatePickerModal}
                  style={[
                    styles.deltaPill,
                    { backgroundColor: theme.primaryLight },
                  ]}
                >
                  <Text
                    style={[styles.deltaText, { color: theme.primaryAccent }]}
                  >
                    Change Dates
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : datePreset === 'MONTH' ? (
            <View
              style={[
                styles.trendCard,
                !theme.isDark && cardShadowStyle,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.hairline,
                },
              ]}
            >
              <View style={styles.trendTop}>
                <View>
                  <Text style={[styles.trendTitle, { color: theme.text }]}>
                    {activeMonthOption.fullLabel}
                  </Text>
                  <Text style={[styles.trendSub, { color: theme.textMuted }]}>
                    {selectedMonthStats.monthCount} payment
                    {selectedMonthStats.monthCount === 1 ? '' : 's'} ·{' '}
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
                      void Haptics.selectionAsync().catch(() => {});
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
                !theme.isDark && cardShadowStyle,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.hairline,
                },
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
                      ? Math.max(
                          14,
                          Math.round((d.total / sevenDayStats.maxVal) * 100)
                        )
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
                            color: isToday
                              ? theme.primaryAccent
                              : theme.textMuted,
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
            {!isCashierTotalsHidden ? (
              <Text
                style={[
                  styles.sectionTotal,
                  tabularNumsStyle,
                  { color: theme.text },
                ]}
              >
                {formatINR(section.total)}
              </Text>
            ) : null}
          </View>
        )}
        renderItem={({ item, index, section }) => {
          const isFirst = index === 0;
          const isLast = index === section.data.length - 1;
          return (
            <View
              style={[
                styles.rowCardShell,
                !theme.isDark && cardShadowStyle,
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
          !isCashierTotalsHidden && datePreset === 'ALL' && nextCursor ? (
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
                {loadingMore
                  ? 'Loading older transactions...'
                  : 'Load Older Transactions'}
              </Text>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <MaterialCommunityIcons
              name={loadingRange ? 'cloud-sync-outline' : 'receipt-text-outline'}
              size={38}
              color={theme.textMuted}
            />
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {loadingRange
                ? 'Loading payments...'
                : datePreset === 'MONTH'
                  ? `No payments in ${activeMonthOption.fullLabel}`
                  : datePreset === 'CUSTOM'
                    ? `No payments in ${formatFullCustomRange(customRange)}`
                    : 'No matching transactions'}
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              {datePreset === 'MONTH'
                ? 'Choose another month or switch back to All Time.'
                : datePreset === 'CUSTOM'
                  ? 'Try adjusting the selected date range or resetting filters.'
                  : 'Payments received across any UPI app will appear here grouped by day.'}
            </Text>
            {datePreset === 'MONTH' && !loadingRange ? (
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
            ) : datePreset === 'CUSTOM' && !loadingRange ? (
              <Pressable
                onPress={openDatePickerModal}
                style={[
                  styles.emptyActionBtn,
                  { backgroundColor: theme.primaryLight },
                ]}
              >
                <Text
                  style={[styles.emptyActionText, { color: theme.primaryAccent }]}
                >
                  Adjust Date Range
                </Text>
              </Pressable>
            ) : hasActiveFilter && !loadingRange ? (
              <Pressable
                onPress={handleResetFilters}
                style={[
                  styles.emptyActionBtn,
                  { backgroundColor: theme.primaryLight },
                ]}
              >
                <Text
                  style={[styles.emptyActionText, { color: theme.primaryAccent }]}
                >
                  Reset Filters
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
      />

      {/* Section 1 Modal: Date Presets + Interactive Custom Date Range Picker */}
      <Modal
        visible={datePickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setDatePickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setDatePickerOpen(false)}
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
            <View
              style={[styles.modalHandle, { backgroundColor: theme.border }]}
            />
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  {showCustomCalendar ? 'Custom Date Range' : 'Filter by Date'}
                </Text>
                <Text style={[styles.modalSub, { color: theme.textMuted }]}>
                  {showCustomCalendar
                    ? 'Tap start and end dates on the calendar'
                    : 'Choose a time period or custom range'}
                </Text>
              </View>
              <Pressable
                onPress={() => setDatePickerOpen(false)}
                hitSlop={10}
                accessibilityLabel="Close Date Picker"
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

            {showCustomCalendar ? (
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                showsVerticalScrollIndicator={false}
              >
                {/* Quick Preset Switch Pills */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.quickSwitchRow}
                >
                  {PERIOD_PRESET_OPTIONS.map((opt) => {
                    const isCur = opt.key === 'CUSTOM';
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => handleSelectDatePreset(opt.key)}
                        style={[
                          styles.quickSwitchPill,
                          {
                            backgroundColor: isCur
                              ? theme.primaryLight
                              : theme.surfaceAlt,
                            borderColor: isCur
                              ? theme.primaryAccent
                              : theme.hairline,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.quickSwitchText,
                            {
                              color: isCur
                                ? theme.primaryAccent
                                : theme.textSecondary,
                            },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Draft From / To Readout */}
                <View style={styles.customReadoutRow}>
                  <View
                    style={[
                      styles.customDateBox,
                      {
                        backgroundColor: theme.background,
                        borderColor:
                          draftStart && !draftEnd
                            ? theme.primaryAccent
                            : theme.hairline,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.customDateKicker,
                        { color: theme.textMuted },
                      ]}
                    >
                      FROM
                    </Text>
                    <Text
                      style={[styles.customDateVal, { color: theme.text }]}
                    >
                      {draftStart
                        ? formatShortLocalDate(draftStart, true)
                        : 'Select date'}
                    </Text>
                  </View>
                  <MaterialCommunityIcons
                    name="arrow-right"
                    size={16}
                    color={theme.textMuted}
                  />
                  <View
                    style={[
                      styles.customDateBox,
                      {
                        backgroundColor: theme.background,
                        borderColor:
                          draftStart && draftEnd
                            ? theme.primaryAccent
                            : theme.hairline,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.customDateKicker,
                        { color: theme.textMuted },
                      ]}
                    >
                      TO
                    </Text>
                    <Text
                      style={[styles.customDateVal, { color: theme.text }]}
                    >
                      {draftEnd
                        ? formatShortLocalDate(draftEnd, true)
                        : draftStart
                          ? 'Same day (optional end)'
                          : 'Select date'}
                    </Text>
                  </View>
                </View>

                {/* Interactive Calendar Month Grid */}
                <View
                  style={[
                    styles.calendarCard,
                    {
                      backgroundColor: theme.background,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  <View style={styles.calendarNavRow}>
                    <Pressable
                      onPress={() => stepCalendarMonth(-1)}
                      hitSlop={8}
                      style={[
                        styles.calendarNavBtn,
                        { backgroundColor: theme.surface },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="chevron-left"
                        size={20}
                        color={theme.text}
                      />
                    </Pressable>
                    <Text
                      style={[styles.calendarMonthTitle, { color: theme.text }]}
                    >
                      {calendarMonthLabel}
                    </Text>
                    <Pressable
                      onPress={() =>
                        canGoNextCalendarMonth && stepCalendarMonth(1)
                      }
                      disabled={!canGoNextCalendarMonth}
                      hitSlop={8}
                      style={[
                        styles.calendarNavBtn,
                        {
                          backgroundColor: theme.surface,
                          opacity: canGoNextCalendarMonth ? 1 : 0.35,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="chevron-right"
                        size={20}
                        color={theme.text}
                      />
                    </Pressable>
                  </View>

                  <View style={styles.calendarWeekRow}>
                    {WEEKDAY_HEADERS.map((lbl, i) => (
                      <View key={i} style={styles.calendarWeekdayCell}>
                        <Text
                          style={[
                            styles.calendarWeekdayText,
                            { color: theme.textMuted },
                          ]}
                        >
                          {lbl}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {calendarWeeks.map((week, wIdx) => (
                    <View key={wIdx} style={styles.calendarWeekRow}>
                      {week.map((cell, cIdx) => {
                        if (!cell) {
                          return (
                            <View key={`empty-${cIdx}`} style={styles.dayCell} />
                          );
                        }
                        const cellNum = toDateNumber(cell);
                        const isFuture = cellNum > todayNum;
                        const isTodayCell = cellNum === todayNum;
                        const startNum = draftStart ? toDateNumber(draftStart) : null;
                        const endNum = draftEnd
                          ? toDateNumber(draftEnd)
                          : startNum;
                        const isStart = startNum !== null && cellNum === startNum;
                        const isEnd = endNum !== null && cellNum === endNum;
                        const isSelectedEdge = isStart || isEnd;
                        const isInRange =
                          startNum !== null &&
                          endNum !== null &&
                          cellNum > startNum &&
                          cellNum < endNum;

                        return (
                          <Pressable
                            key={`${cell.year}-${cell.month}-${cell.day}`}
                            disabled={isFuture}
                            onPress={() => handleTapCalendarDay(cell)}
                            style={[
                              styles.dayCell,
                              isInRange && {
                                backgroundColor: theme.primaryLight,
                              },
                            ]}
                          >
                            <View
                              style={[
                                styles.dayCircle,
                                isSelectedEdge && {
                                  backgroundColor: theme.primary,
                                },
                                isTodayCell &&
                                  !isSelectedEdge && {
                                    borderWidth: 1,
                                    borderColor: theme.primaryAccent,
                                  },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.dayText,
                                  tabularNumsStyle,
                                  {
                                    color: isSelectedEdge
                                      ? '#FFFFFF'
                                      : isFuture
                                        ? theme.textMuted
                                        : isInRange
                                          ? theme.primaryAccent
                                          : theme.text,
                                    opacity: isFuture ? 0.35 : 1,
                                    fontFamily: isSelectedEdge
                                      ? FontFamily.bold
                                      : FontFamily.medium,
                                  },
                                ]}
                              >
                                {cell.day}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>

                <Pressable
                  onPress={handleApplyCustomRange}
                  disabled={!draftStart}
                  style={({ pressed }) => [
                    styles.applyBtn,
                    {
                      backgroundColor: theme.primary,
                      opacity: !draftStart ? 0.5 : pressed ? 0.88 : 1,
                    },
                  ]}
                >
                  <Text style={styles.applyBtnText}>
                    Apply{' '}
                    {draftStart
                      ? `(${formatCompactCustomRange({
                          start: draftStart,
                          end: draftEnd || draftStart,
                        })})`
                      : 'Custom Range'}
                  </Text>
                </Pressable>
              </ScrollView>
            ) : (
              <View
                style={[
                  styles.monthGroupCard,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.hairline,
                  },
                ]}
              >
                {PERIOD_PRESET_OPTIONS.map((opt, idx) => {
                  const selected = datePreset === opt.key;
                  const isLast = idx === PERIOD_PRESET_OPTIONS.length - 1;
                  return (
                    <View key={opt.key}>
                      <Pressable
                        onPress={() => handleSelectDatePreset(opt.key)}
                        style={({ pressed }) => [
                          styles.monthOptionRow,
                          selected && { backgroundColor: theme.primaryLight },
                          pressed && !selected && { opacity: 0.78 },
                        ]}
                      >
                        <View style={styles.presetRowLeft}>
                          <View
                            style={[
                              styles.presetIconBadge,
                              {
                                backgroundColor: selected
                                  ? theme.primary
                                  : theme.surface,
                              },
                            ]}
                          >
                            <MaterialCommunityIcons
                              name={opt.icon}
                              size={17}
                              color={
                                selected ? '#FFFFFF' : theme.primaryAccent
                              }
                            />
                          </View>
                          <View style={{ flex: 1 }}>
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
                              {opt.label}
                            </Text>
                            <Text
                              style={[
                                styles.presetSubText,
                                { color: theme.textMuted },
                              ]}
                            >
                              {opt.key === 'CUSTOM' && datePreset === 'CUSTOM'
                                ? formatFullCustomRange(customRange)
                                : opt.subtitle}
                            </Text>
                          </View>
                        </View>

                        <View
                          style={[
                            styles.monthCheckSlot,
                            selected && { backgroundColor: theme.primary },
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
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Section 2 Modal: Year-Grouped Months Picker */}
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
            <View
              style={[styles.modalHandle, { backgroundColor: theme.border }]}
            />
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
                  <Text
                    style={[
                      styles.yearSectionLabel,
                      { color: theme.textMuted },
                    ]}
                  >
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
                                    {opt.count} payment
                                    {opt.count === 1 ? '' : 's'}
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

      {/* Section 3 Modal: Payment App Filter */}
      <Modal
        visible={appPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAppPickerOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setAppPickerOpen(false)}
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
            <View
              style={[styles.modalHandle, { backgroundColor: theme.border }]}
            />
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  Filter by App
                </Text>
                <Text style={[styles.modalSub, { color: theme.textMuted }]}>
                  Show payments received via a specific UPI app
                </Text>
              </View>
              <Pressable
                onPress={() => setAppPickerOpen(false)}
                hitSlop={10}
                accessibilityLabel="Close App Picker"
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

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              showsVerticalScrollIndicator={false}
            >
              <View
                style={[
                  styles.monthGroupCard,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.hairline,
                  },
                ]}
              >
                {/* All Apps option */}
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    setSelectedApp('ALL');
                    setAppPickerOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.monthOptionRow,
                    selectedApp === 'ALL' && {
                      backgroundColor: theme.primaryLight,
                    },
                    pressed && selectedApp !== 'ALL' && { opacity: 0.78 },
                  ]}
                >
                  <View style={styles.presetRowLeft}>
                    <View
                      style={[
                        styles.presetIconBadge,
                        {
                          backgroundColor:
                            selectedApp === 'ALL'
                              ? theme.primary
                              : theme.surface,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="apps"
                        size={17}
                        color={
                          selectedApp === 'ALL'
                            ? '#FFFFFF'
                            : theme.primaryAccent
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.monthOptionTitle,
                          {
                            color:
                              selectedApp === 'ALL'
                                ? theme.primaryAccent
                                : theme.text,
                          },
                        ]}
                      >
                        All Payment Apps
                      </Text>
                      <Text
                        style={[
                          styles.presetSubText,
                          { color: theme.textMuted },
                        ]}
                      >
                        Combined across every UPI & bank channel
                      </Text>
                    </View>
                  </View>
                  <View
                    style={[
                      styles.monthCheckSlot,
                      selectedApp === 'ALL' && {
                        backgroundColor: theme.primary,
                      },
                    ]}
                  >
                    {selectedApp === 'ALL' ? (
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
                </Pressable>

                {appFilterStats.map((appStat) => {
                  const selected = selectedApp === appStat.name;
                  const iconUri = resolveTransactionAppIconUri(
                    systemAppIcons,
                    appStat.name
                  );
                  const iconId = resolvePaymentAppIconId(appStat.name);
                  const brand = getAppBrand(appStat.name);
                  return (
                    <View key={appStat.name}>
                      <View
                        style={[
                          styles.monthRowDivider,
                          { backgroundColor: theme.hairline },
                        ]}
                      />
                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setSelectedApp(appStat.name);
                          setAppPickerOpen(false);
                        }}
                        style={({ pressed }) => [
                          styles.monthOptionRow,
                          selected && { backgroundColor: theme.primaryLight },
                          pressed && !selected && { opacity: 0.78 },
                        ]}
                      >
                        <View style={styles.presetRowLeft}>
                          {iconUri || iconId ? (
                            <UpiAppIcon
                              id={iconId || 'upi'}
                              size={30}
                              systemIconUri={iconUri}
                            />
                          ) : (
                            <View
                              style={[
                                styles.appBadgeFallback,
                                { backgroundColor: brand.bg },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.appBadgeFallbackText,
                                  { color: brand.color },
                                ]}
                              >
                                {brand.short}
                              </Text>
                            </View>
                          )}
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
                            {appStat.name}
                          </Text>
                        </View>

                        <View style={styles.monthOptionRight}>
                          {!isCashierTotalsHidden && appStat.count > 0 ? (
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
                                {formatINR(appStat.total)}
                              </Text>
                              <Text
                                style={[
                                  styles.monthCountText,
                                  tabularNumsStyle,
                                  { color: theme.textMuted },
                                ]}
                              >
                                {appStat.count} payment
                                {appStat.count === 1 ? '' : 's'}
                              </Text>
                            </View>
                          ) : null}

                          <View
                            style={[
                              styles.monthCheckSlot,
                              selected && { backgroundColor: theme.primary },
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
                    </View>
                  );
                })}
              </View>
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
    paddingTop: 8,
    paddingBottom: 12,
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
    borderWidth: StyleSheet.hairlineWidth,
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
  filterSectionsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  sectionFilterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 11,
    borderWidth: 1,
    gap: 5,
  },
  sectionFilterText: {
    flexShrink: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  summaryStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  summaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    paddingRight: 8,
  },
  summaryStripText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
  resetChip: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  resetChipText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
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
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginTop: 14,
  },
  trendTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  trendTitle: {
    fontSize: 14.5,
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
    marginTop: 12,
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
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  rowCardBottom: {
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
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
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 16,
    maxHeight: '84%',
  },
  modalHandle: {
    width: 36,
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
    maxHeight: 460,
  },
  modalScrollContent: {
    paddingBottom: 6,
  },
  quickSwitchRow: {
    gap: 6,
    paddingBottom: 12,
  },
  quickSwitchPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickSwitchText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  customReadoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  customDateBox: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  customDateKicker: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.6,
  },
  customDateVal: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    marginTop: 2,
  },
  calendarCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    marginBottom: 14,
  },
  calendarNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  calendarNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarMonthTitle: {
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
  },
  calendarWeekRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  calendarWeekdayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  calendarWeekdayText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  dayCell: {
    flex: 1,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 1,
  },
  dayCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    fontSize: 13,
  },
  applyBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: FontFamily.bold,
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
  presetRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    flex: 1,
    marginRight: 10,
  },
  presetIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetSubText: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 1,
  },
  appBadgeFallback: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appBadgeFallbackText: {
    fontSize: 9.5,
    fontFamily: FontFamily.bold,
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
