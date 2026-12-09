import type { PaymentTransaction } from '../types/soundbox';

export type ReportPeriodKey = 'today' | 'yesterday' | 'week' | 'month' | 'year';

export interface ReportChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  amount: number;
  count: number;
}

export interface ComparisonDelta {
  pct: number | null;
  text: string;
  tone: 'positive' | 'negative' | 'neutral';
  previousTotal: number;
  previousCount: number;
}

export interface AppBreakdownItem {
  appName: string;
  amount: number;
  count: number;
  sharePct: number;
}

export interface PeriodReportData {
  key: ReportPeriodKey;
  title: string;
  total: number;
  count: number;
  averagePerPayment: number;
  peakLabel: string | null;
  peakAmount: number;
  comparison: ComparisonDelta;
  points: ReportChartPoint[];
  chartType: 'bar' | 'area';
  appBreakdown: AppBreakdownItem[];
  topApp: AppBreakdownItem | null;
}

export interface PaymentReportsSummary {
  today: PeriodReportData;
  yesterday: PeriodReportData;
  week: PeriodReportData;
  month: PeriodReportData;
  year: PeriodReportData;
  ordered: PeriodReportData[];
  totalTransactionsAnalyzed: number;
  earliestTransactionAt: string | null;
}

export interface YAxisScale {
  max: number;
  step: number;
  ticks: number[];
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FOUR_HOUR_BUCKETS = [
  { label: '12 AM', fullLabel: '12 AM – 4 AM' },
  { label: '4 AM', fullLabel: '4 AM – 8 AM' },
  { label: '8 AM', fullLabel: '8 AM – 12 PM' },
  { label: '12 PM', fullLabel: '12 PM – 4 PM' },
  { label: '4 PM', fullLabel: '4 PM – 8 PM' },
  { label: '8 PM', fullLabel: '8 PM – 12 AM' },
] as const;

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function addLocalDays(date: Date, deltaDays: number): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + deltaDays,
    0,
    0,
    0,
    0
  );
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatCompactAxisAmount(value: number): string {
  const clean = Math.max(0, Math.round(value));
  if (clean >= 100_000) {
    const lakhs = clean / 100_000;
    return Number.isInteger(lakhs) ? `${lakhs}L` : `${lakhs.toFixed(1)}L`;
  }
  if (clean >= 1_000) {
    const k = clean / 1_000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(clean);
}

export function computeYAxisScale(values: number[]): YAxisScale {
  const rawMax = values.reduce((acc, v) => (Number.isFinite(v) && v > acc ? v : acc), 0);
  if (rawMax <= 0) {
    return {
      max: 100,
      step: 25,
      ticks: [0, 25, 50, 75, 100],
    };
  }

  const targetIntervals = 4;
  const roughStep = rawMax / targetIntervals;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const candidates = [1, 2, 2.5, 5, 10, 20];

  let chosenStep = magnitude;
  for (const factor of candidates) {
    const candidate = factor * magnitude;
    if (candidate >= roughStep && Number.isInteger(candidate)) {
      const top = Math.ceil(rawMax / candidate) * candidate;
      const tickCount = Math.round(top / candidate) + 1;
      if (tickCount <= 6) {
        chosenStep = candidate;
        break;
      }
    }
  }

  chosenStep = Math.max(1, Math.round(chosenStep));
  const max = Math.max(chosenStep, Math.ceil(rawMax / chosenStep) * chosenStep);
  const ticks: number[] = [];
  for (let tick = 0; tick <= max; tick += chosenStep) {
    ticks.push(tick);
  }

  return { max, step: chosenStep, ticks };
}

export function formatComparisonDelta(
  currentTotal: number,
  previousTotal: number,
  previousCount: number,
  suffix: string
): ComparisonDelta {
  const prevClean = Math.max(0, Math.round(previousTotal));
  const currClean = Math.max(0, Math.round(currentTotal));

  if (prevClean <= 0) {
    if (currClean <= 0) {
      return {
        pct: 0,
        text: `0% ${suffix}`,
        tone: 'neutral',
        previousTotal: 0,
        previousCount,
      };
    }
    return {
      pct: null,
      text: `Up from ₹0 ${suffix.replace(/^from\s+/i, '')}`,
      tone: 'positive',
      previousTotal: 0,
      previousCount,
    };
  }

  const pct = Math.round(((currClean - prevClean) / prevClean) * 100);
  if (pct > 0) {
    return {
      pct,
      text: `+${pct}% ${suffix}`,
      tone: 'positive',
      previousTotal: prevClean,
      previousCount,
    };
  }
  if (pct < 0) {
    return {
      pct,
      text: `${pct}% ${suffix}`,
      tone: 'negative',
      previousTotal: prevClean,
      previousCount,
    };
  }
  return {
    pct: 0,
    text: `0% ${suffix}`,
    tone: 'neutral',
    previousTotal: prevClean,
    previousCount,
  };
}

function summarizePoints(points: ReportChartPoint[]): {
  total: number;
  count: number;
  averagePerPayment: number;
  peakLabel: string | null;
  peakAmount: number;
} {
  let total = 0;
  let count = 0;
  let peakLabel: string | null = null;
  let peakAmount = 0;

  for (const pt of points) {
    total += pt.amount;
    count += pt.count;
    if (pt.amount > peakAmount) {
      peakAmount = pt.amount;
      peakLabel = pt.fullLabel || pt.label;
    }
  }

  total = Math.round(total * 100) / 100;
  peakAmount = Math.round(peakAmount * 100) / 100;

  return {
    total,
    count,
    averagePerPayment: count > 0 ? Math.round((total / count) * 100) / 100 : 0,
    peakLabel: peakAmount > 0 ? peakLabel : null,
    peakAmount,
  };
}

function buildFourHourBuckets(
  items: Array<{ date: Date; amount: number }>,
  dayKeyPrefix: string
): ReportChartPoint[] {
  const buckets: ReportChartPoint[] = FOUR_HOUR_BUCKETS.map((b, idx) => ({
    key: `${dayKeyPrefix}-h${idx * 4}`,
    label: b.label,
    fullLabel: b.fullLabel,
    amount: 0,
    count: 0,
  }));

  for (const item of items) {
    const bucketIdx = Math.min(5, Math.max(0, Math.floor(item.date.getHours() / 4)));
    buckets[bucketIdx].amount =
      Math.round((buckets[bucketIdx].amount + item.amount) * 100) / 100;
    buckets[bucketIdx].count += 1;
  }

  return buckets;
}

function buildAppBreakdown(
  items: Array<{ appName: string; amount: number }>,
  totalAmount: number
): { appBreakdown: AppBreakdownItem[]; topApp: AppBreakdownItem | null } {
  const byApp = new Map<string, { amount: number; count: number }>();
  for (const item of items) {
    const name = (item.appName || 'UPI').trim() || 'UPI';
    const prev = byApp.get(name) || { amount: 0, count: 0 };
    prev.amount += item.amount;
    prev.count += 1;
    byApp.set(name, prev);
  }

  const list: AppBreakdownItem[] = Array.from(byApp.entries())
    .map(([appName, stats]) => {
      const cleanAmount = Math.round(stats.amount * 100) / 100;
      const sharePct =
        totalAmount > 0 ? Math.round((cleanAmount / totalAmount) * 100) : 0;
      return {
        appName,
        amount: cleanAmount,
        count: stats.count,
        sharePct,
      };
    })
    .sort((a, b) => b.amount - a.amount || b.count - a.count);

  return {
    appBreakdown: list,
    topApp: list.length > 0 ? list[0] : null,
  };
}

export function buildPaymentReports(
  transactions: PaymentTransaction[],
  now: Date = new Date()
): PaymentReportsSummary {
  const todayStart = startOfLocalDay(now);
  const tomorrowStart = addLocalDays(todayStart, 1);
  const yesterdayStart = addLocalDays(todayStart, -1);
  const dayBeforeStart = addLocalDays(todayStart, -2);

  // Week starts Monday (Mon..Sun) matching standard Indian business week
  const mondayOffset = (todayStart.getDay() + 6) % 7;
  const weekStart = addLocalDays(todayStart, -mondayOffset);
  const prevWeekStart = addLocalDays(weekStart, -7);

  const year = todayStart.getFullYear();
  const month = todayStart.getMonth();
  const dayOfMonth = todayStart.getDate();

  const monthStart = new Date(year, month, 1, 0, 0, 0, 0);
  const prevMonthStart = new Date(year, month - 1, 1, 0, 0, 0, 0);

  const yearStart = new Date(year, 0, 1, 0, 0, 0, 0);
  const prevYearStart = new Date(year - 1, 0, 1, 0, 0, 0, 0);

  const todayMs = todayStart.getTime();
  const tomorrowMs = tomorrowStart.getTime();
  const yesterdayMs = yesterdayStart.getTime();
  const dayBeforeMs = dayBeforeStart.getTime();
  const weekStartMs = weekStart.getTime();
  const prevWeekStartMs = prevWeekStart.getTime();
  const monthStartMs = monthStart.getTime();
  const prevMonthStartMs = prevMonthStart.getTime();
  const yearStartMs = yearStart.getTime();
  const prevYearStartMs = prevYearStart.getTime();

  const todayItems: Array<{ date: Date; amount: number; appName: string }> = [];
  const yesterdayItems: Array<{ date: Date; amount: number; appName: string }> = [];
  const weekAppItems: Array<{ appName: string; amount: number }> = [];
  const monthAppItems: Array<{ appName: string; amount: number }> = [];
  const yearAppItems: Array<{ appName: string; amount: number }> = [];
  let dayBeforeTotal = 0;
  let dayBeforeCount = 0;

  let prevWeekTotal = 0;
  let prevWeekCount = 0;
  let prevMonthTotal = 0;
  let prevMonthCount = 0;
  let prevYearTotal = 0;
  let prevYearCount = 0;

  const dailyBuckets = new Map<string, { amount: number; count: number }>();
  const currentYearMonths = Array.from({ length: 12 }, () => ({ amount: 0, count: 0 }));

  let validCount = 0;
  let earliestMs = Infinity;
  let earliestIso: string | null = null;

  for (const tx of transactions) {
    if (!tx || (tx.status && tx.status !== 'SUCCESS')) continue;
    const amount = Number(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const d = new Date(tx.createdAt);
    const ms = d.getTime();
    if (Number.isNaN(ms)) continue;

    validCount += 1;
    if (ms < earliestMs) {
      earliestMs = ms;
      earliestIso = tx.createdAt;
    }

    const appName = (tx.appName || 'UPI').trim() || 'UPI';

    if (ms >= todayMs && ms < tomorrowMs) {
      todayItems.push({ date: d, amount, appName });
    } else if (ms >= yesterdayMs && ms < todayMs) {
      yesterdayItems.push({ date: d, amount, appName });
    } else if (ms >= dayBeforeMs && ms < yesterdayMs) {
      dayBeforeTotal += amount;
      dayBeforeCount += 1;
    }

    if (ms >= weekStartMs && ms < tomorrowMs) {
      weekAppItems.push({ appName, amount });
    }
    if (ms >= monthStartMs && ms < tomorrowMs) {
      monthAppItems.push({ appName, amount });
    }
    if (ms >= yearStartMs && ms < tomorrowMs) {
      yearAppItems.push({ appName, amount });
    }

    if (ms >= prevWeekStartMs && ms < weekStartMs) {
      prevWeekTotal += amount;
      prevWeekCount += 1;
    }

    if (ms >= prevMonthStartMs && ms < monthStartMs) {
      prevMonthTotal += amount;
      prevMonthCount += 1;
    }

    if (ms >= prevYearStartMs && ms < yearStartMs) {
      prevYearTotal += amount;
      prevYearCount += 1;
    }

    // Current year monthly accumulation & daily map (covers current week & current month)
    if (ms >= yearStartMs && ms < tomorrowMs) {
      const mIdx = d.getMonth();
      currentYearMonths[mIdx].amount += amount;
      currentYearMonths[mIdx].count += 1;
    }

    if (ms >= Math.min(weekStartMs, monthStartMs) && ms < tomorrowMs) {
      const dk = toDayKey(d);
      const prev = dailyBuckets.get(dk) || { amount: 0, count: 0 };
      prev.amount += amount;
      prev.count += 1;
      dailyBuckets.set(dk, prev);
    }
  }

  // 1. Today
  const todayPoints = buildFourHourBuckets(todayItems, toDayKey(todayStart));
  const todayStats = summarizePoints(todayPoints);

  // 2. Yesterday
  const yesterdayPoints = buildFourHourBuckets(yesterdayItems, toDayKey(yesterdayStart));
  const yesterdayStats = summarizePoints(yesterdayPoints);

  const todayReport: PeriodReportData = {
    key: 'today',
    title: "Today's Earnings",
    ...todayStats,
    comparison: formatComparisonDelta(
      todayStats.total,
      yesterdayStats.total,
      yesterdayStats.count,
      'from yesterday'
    ),
    points: todayPoints,
    chartType: 'bar',
    ...buildAppBreakdown(todayItems, todayStats.total),
  };

  const yesterdayReport: PeriodReportData = {
    key: 'yesterday',
    title: "Yesterday's Earnings",
    ...yesterdayStats,
    comparison: formatComparisonDelta(
      yesterdayStats.total,
      dayBeforeTotal,
      dayBeforeCount,
      'from day before'
    ),
    points: yesterdayPoints,
    chartType: 'bar',
    ...buildAppBreakdown(yesterdayItems, yesterdayStats.total),
  };

  // 3. This Week (Mon..Today)
  const weekPoints: ReportChartPoint[] = [];
  for (let i = 0; i <= mondayOffset; i++) {
    const dayDate = addLocalDays(weekStart, i);
    const dk = toDayKey(dayDate);
    const entry = dailyBuckets.get(dk);
    const weekday = SHORT_WEEKDAYS[dayDate.getDay()];
    const monthName = SHORT_MONTHS[dayDate.getMonth()];
    weekPoints.push({
      key: dk,
      label: `${dayDate.getDate()} ${weekday}`,
      fullLabel: `${weekday}, ${dayDate.getDate()} ${monthName}`,
      amount: entry ? Math.round(entry.amount * 100) / 100 : 0,
      count: entry ? entry.count : 0,
    });
  }
  const weekStats = summarizePoints(weekPoints);
  const weekReport: PeriodReportData = {
    key: 'week',
    title: "This Week's Earnings",
    ...weekStats,
    comparison: formatComparisonDelta(
      weekStats.total,
      prevWeekTotal,
      prevWeekCount,
      'from last week'
    ),
    points: weekPoints,
    chartType: 'area',
    ...buildAppBreakdown(weekAppItems, weekStats.total),
  };

  // 4. This Month (1st..Today)
  const monthPoints: ReportChartPoint[] = [];
  for (let dayNum = 1; dayNum <= dayOfMonth; dayNum++) {
    const dayDate = new Date(year, month, dayNum, 0, 0, 0, 0);
    const dk = toDayKey(dayDate);
    const entry = dailyBuckets.get(dk);
    const weekday = SHORT_WEEKDAYS[dayDate.getDay()];
    const monthName = SHORT_MONTHS[month];
    monthPoints.push({
      key: dk,
      label: `${dayNum} ${weekday}`,
      fullLabel: `${weekday}, ${dayNum} ${monthName}`,
      amount: entry ? Math.round(entry.amount * 100) / 100 : 0,
      count: entry ? entry.count : 0,
    });
  }
  const monthStats = summarizePoints(monthPoints);
  const monthReport: PeriodReportData = {
    key: 'month',
    title: "This Month's Earnings",
    ...monthStats,
    comparison: formatComparisonDelta(
      monthStats.total,
      prevMonthTotal,
      prevMonthCount,
      'from last month'
    ),
    points: monthPoints,
    chartType: 'area',
    ...buildAppBreakdown(monthAppItems, monthStats.total),
  };

  // 5. This Year (Jan..Dec)
  const yearPoints: ReportChartPoint[] = SHORT_MONTHS.map((mLabel, mIdx) => {
    const entry = currentYearMonths[mIdx];
    return {
      key: `${year}-${String(mIdx + 1).padStart(2, '0')}`,
      label: mLabel,
      fullLabel: `${mLabel} ${year}`,
      amount: Math.round(entry.amount * 100) / 100,
      count: entry.count,
    };
  });
  const yearStats = summarizePoints(yearPoints);
  const yearReport: PeriodReportData = {
    key: 'year',
    title: "This Year's Earnings",
    ...yearStats,
    comparison: formatComparisonDelta(
      yearStats.total,
      prevYearTotal,
      prevYearCount,
      'from last year'
    ),
    points: yearPoints,
    chartType: 'area',
    ...buildAppBreakdown(yearAppItems, yearStats.total),
  };

  return {
    today: todayReport,
    yesterday: yesterdayReport,
    week: weekReport,
    month: monthReport,
    year: yearReport,
    ordered: [todayReport, yesterdayReport, weekReport, monthReport, yearReport],
    totalTransactionsAnalyzed: validCount,
    earliestTransactionAt: earliestIso,
  };
}
