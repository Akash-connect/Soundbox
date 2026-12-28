import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  cardShadowStyle,
  formatINR,
  getAppBrand,
  tabularNumsStyle,
} from '@/src/constants/theme';
import {
  ReportPeriodKey,
  buildPaymentReports,
} from '@/src/utils/reportAnalytics';
import {
  AppShareDonutChart,
  HourlyBarChart,
  SmoothAreaChart,
} from '@/src/components/ReportCharts';

const PERIOD_TABS: Array<{ key: ReportPeriodKey; label: string; shortLabel: string }> = [
  { key: 'today', label: 'Today', shortLabel: 'Today' },
  { key: 'yesterday', label: 'Yesterday', shortLabel: 'Yesterday' },
  { key: 'week', label: 'This Week', shortLabel: 'Week' },
  { key: 'month', label: 'This Month', shortLabel: 'Month' },
  { key: 'year', label: 'This Year', shortLabel: 'Year' },
];

export default function ReportsScreen() {
  const router = useRouter();
  const {
    theme,
    isDark,
    isSignedIn,
    isCashierTotalsHidden,
    transactions,
    syncError,
    refreshFromServer,
    syncReportHistory,
    showToast,
  } = useSoundbox();

  const navigation = useNavigation();
  const lastFocusSyncRef = useRef<number>(0);

  const [selectedPeriod, setSelectedPeriod] = useState<ReportPeriodKey>('today');
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!isSignedIn || isCashierTotalsHidden) return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current > 20_000) {
        lastFocusSyncRef.current = now;
        void syncReportHistory();
      }
    }, [isSignedIn, isCashierTotalsHidden, syncReportHistory])
  );

  const reports = useMemo(
    () => buildPaymentReports(isCashierTotalsHidden ? [] : transactions),
    [isCashierTotalsHidden, transactions]
  );
  const activeReport = reports[selectedPeriod];

  const handleManualRefresh = useCallback(async () => {
    if (refreshing || isCashierTotalsHidden) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setRefreshing(true);
    try {
      await Promise.all([refreshFromServer(), syncReportHistory()]);
      lastFocusSyncRef.current = Date.now();
    } catch (err: any) {
      showToast(err?.message || 'Could not refresh reports', 'error');
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, isCashierTotalsHidden, refreshFromServer, syncReportHistory, showToast]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: isCashierTotalsHidden
        ? undefined
        : () => (
            <Pressable
              onPress={() => {
                void handleManualRefresh();
              }}
              disabled={refreshing}
              accessibilityRole="button"
              accessibilityLabel="Refresh payment reports"
              style={({ pressed }) => [
                styles.headerRefreshBtn,
                { backgroundColor: theme.primaryLight },
                pressed && { opacity: 0.78 },
              ]}
            >
              {refreshing ? (
                <ActivityIndicator size="small" color={theme.primaryAccent} />
              ) : (
                <MaterialCommunityIcons
                  name="refresh"
                  size={18}
                  color={theme.primaryAccent}
                />
              )}
            </Pressable>
          ),
    });
  }, [navigation, isCashierTotalsHidden, handleManualRefresh, refreshing, theme.primaryLight, theme.primaryAccent]);

  const handleSelectPeriod = (period: ReportPeriodKey) => {
    if (period === selectedPeriod) return;
    void Haptics.selectionAsync().catch(() => {});
    setSelectedPeriod(period);
    setSelectedPointIdx(null);
  };

  const activePoint =
    selectedPointIdx !== null && activeReport.points[selectedPointIdx]
      ? activeReport.points[selectedPointIdx]
      : null;

  const deltaBg =
    activeReport.comparison.tone === 'negative'
      ? theme.dangerLight
      : activeReport.comparison.tone === 'positive'
        ? theme.successLight
        : theme.surfaceAlt;

  const deltaColor =
    activeReport.comparison.tone === 'negative'
      ? theme.danger
      : activeReport.comparison.tone === 'positive'
        ? theme.success
        : theme.textSecondary;

  const donutSlices = useMemo(
    () =>
      activeReport.appBreakdown.map((item) => ({
        label: item.appName,
        value: item.amount,
        pct: item.sharePct,
        color: getAppBrand(item.appName).color,
      })),
    [activeReport.appBreakdown]
  );

  const maxCompareVal = Math.max(
    1,
    activeReport.total,
    activeReport.comparison.previousTotal
  );
  const currentBarPct =
    activeReport.total > 0
      ? Math.max(6, Math.round((activeReport.total / maxCompareVal) * 100))
      : 0;
  const prevBarPct =
    activeReport.comparison.previousTotal > 0
      ? Math.max(
          6,
          Math.round((activeReport.comparison.previousTotal / maxCompareVal) * 100)
        )
      : 0;
  const amountDiff = activeReport.total - activeReport.comparison.previousTotal;

  if (isCashierTotalsHidden) {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: theme.background,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 24,
          },
        ]}
      >
        <View
          style={[
            styles.restrictedCard,
            !isDark && cardShadowStyle,
            { backgroundColor: theme.surface, borderColor: theme.hairline },
          ]}
        >
          <View
            style={[
              styles.restrictedIconWrap,
              { backgroundColor: theme.primaryLight },
            ]}
          >
            <MaterialCommunityIcons
              name="lock-outline"
              size={28}
              color={theme.primaryAccent}
            />
          </View>
          <Text style={[styles.restrictedTitle, { color: theme.text }]}>
            Revenue Reports Restricted
          </Text>
          <Text style={[styles.restrictedSub, { color: theme.textMuted }]}>
            Total revenue, charts, and analytics are hidden on this counter device by the Shop Admin.
          </Text>
          <Pressable
            onPress={() => router.replace('/')}
            style={[styles.restrictedBtn, { backgroundColor: theme.primary }]}
          >
            <Text style={styles.restrictedBtnText}>Go to Soundbox</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Segmented Period Selector */}
      <View
        style={[
          styles.topPanel,
          {
            backgroundColor: theme.surface,
            borderBottomColor: theme.hairline,
          },
        ]}
      >
        <View style={[styles.segmentedTrack, { backgroundColor: theme.background }]}>
          {PERIOD_TABS.map((tab) => {
            const active = selectedPeriod === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => handleSelectPeriod(tab.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.segmentBtn,
                  active && [styles.segmentBtnActive, { backgroundColor: theme.primary }],
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    { color: active ? '#FFFFFF' : theme.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {tab.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleManualRefresh}
            tintColor={theme.primaryAccent}
            colors={[theme.primary]}
          />
        }
      >
        {syncError ? (
          <View
            style={[
              styles.offlineBanner,
              { backgroundColor: theme.primaryLight, borderColor: theme.hairline },
            ]}
          >
            <MaterialCommunityIcons
              name="cloud-off-outline"
              size={15}
              color={theme.primaryAccent}
            />
            <Text style={[styles.offlineText, { color: theme.primaryAccent }]}>
              Showing cached device reports ({syncError})
            </Text>
          </View>
        ) : null}

        {/* 2x2 KPI Grid */}
        <View style={styles.kpiGrid}>
          <View
            style={[
              styles.kpiCard,
              !isDark && cardShadowStyle,
              { backgroundColor: theme.surface, borderColor: theme.hairline },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: theme.textMuted }]}>
              Total Collection
            </Text>
            <Text style={[styles.kpiValue, tabularNumsStyle, { color: theme.text }]}>
              {formatINR(activeReport.total)}
            </Text>
            <View style={[styles.kpiPill, { backgroundColor: deltaBg }]}>
              <Text style={[styles.kpiPillText, { color: deltaColor }]} numberOfLines={1}>
                {activeReport.comparison.text}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.kpiCard,
              !isDark && cardShadowStyle,
              { backgroundColor: theme.surface, borderColor: theme.hairline },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: theme.textMuted }]}>
              Total Payments
            </Text>
            <Text style={[styles.kpiValue, tabularNumsStyle, { color: theme.text }]}>
              {activeReport.count}
            </Text>
            <Text style={[styles.kpiSub, tabularNumsStyle, { color: theme.textSecondary }]}>
              Prev period: {activeReport.comparison.previousCount}
            </Text>
          </View>

          <View
            style={[
              styles.kpiCard,
              !isDark && cardShadowStyle,
              { backgroundColor: theme.surface, borderColor: theme.hairline },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: theme.textMuted }]}>
              Avg Ticket Size
            </Text>
            <Text style={[styles.kpiValue, tabularNumsStyle, { color: theme.text }]}>
              {formatINR(activeReport.averagePerPayment)}
            </Text>
            <Text style={[styles.kpiSub, { color: theme.textSecondary }]}>
              Per transaction
            </Text>
          </View>

          <View
            style={[
              styles.kpiCard,
              !isDark && cardShadowStyle,
              { backgroundColor: theme.surface, borderColor: theme.hairline },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: theme.textMuted }]}>
              Peak Collection
            </Text>
            <Text style={[styles.kpiValue, tabularNumsStyle, { color: theme.text }]}>
              {activeReport.peakAmount > 0 ? formatINR(activeReport.peakAmount) : '—'}
            </Text>
            <Text style={[styles.kpiSub, { color: theme.textSecondary }]} numberOfLines={1}>
              {activeReport.peakLabel || 'No activity'}
            </Text>
          </View>
        </View>

        {/* Primary Trend Visualization Card */}
        <View
          style={[
            styles.sectionCard,
            !isDark && cardShadowStyle,
            { backgroundColor: theme.surface, borderColor: theme.hairline },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                {activeReport.title} Trend
              </Text>
              <Text style={[styles.sectionSub, { color: theme.textMuted }]}>
                Tap any bar or point to inspect
              </Text>
            </View>
            {activePoint ? (
              <Pressable
                onPress={() => setSelectedPointIdx(null)}
                style={[styles.inspectBadge, { backgroundColor: theme.primaryLight }]}
              >
                <Text
                  style={[styles.inspectBadgeText, tabularNumsStyle, { color: theme.primaryAccent }]}
                  numberOfLines={1}
                >
                  {activePoint.fullLabel} · {formatINR(activePoint.amount)}
                </Text>
                <MaterialCommunityIcons
                  name="close"
                  size={12}
                  color={theme.primaryAccent}
                />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.chartWrap}>
            {activeReport.chartType === 'bar' ? (
              <HourlyBarChart
                chartId={activeReport.key}
                points={activeReport.points}
                theme={theme}
                isDark={isDark}
                selectedIndex={selectedPointIdx}
                onSelectPoint={setSelectedPointIdx}
              />
            ) : (
              <SmoothAreaChart
                chartId={activeReport.key}
                points={activeReport.points}
                theme={theme}
                isDark={isDark}
                selectedIndex={selectedPointIdx}
                onSelectPoint={setSelectedPointIdx}
              />
            )}
          </View>
        </View>

        {/* Payment App Share Donut & Breakdown Card */}
        <View
          style={[
            styles.sectionCard,
            !isDark && cardShadowStyle,
            { backgroundColor: theme.surface, borderColor: theme.hairline },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                Payment App Share
              </Text>
              <Text style={[styles.sectionSub, { color: theme.textMuted }]}>
                Collection split by UPI app
              </Text>
            </View>
            {activeReport.topApp ? (
              <View style={[styles.topAppBadge, { backgroundColor: theme.primaryLight }]}>
                <Text style={[styles.topAppBadgeText, { color: theme.primaryAccent }]}>
                  #1 {activeReport.topApp.appName}
                </Text>
              </View>
            ) : null}
          </View>

          {activeReport.appBreakdown.length === 0 ? (
            <Text style={[styles.emptyText, { color: theme.textMuted }]}>
              No payments recorded in this period yet.
            </Text>
          ) : (
            <View style={styles.donutLayout}>
              <AppShareDonutChart slices={donutSlices} theme={theme} />

              <View style={styles.donutLegend}>
                {activeReport.appBreakdown.map((item) => {
                  const brand = getAppBrand(item.appName);
                  return (
                    <View key={item.appName} style={styles.legendRow}>
                      <View style={styles.legendLeft}>
                        <View
                          style={[styles.legendDot, { backgroundColor: brand.color }]}
                        />
                        <Text
                          style={[styles.legendName, { color: theme.text }]}
                          numberOfLines={1}
                        >
                          {item.appName}
                        </Text>
                      </View>
                      <Text
                        style={[styles.legendAmt, tabularNumsStyle, { color: theme.textSecondary }]}
                      >
                        {formatINR(item.amount)} ({item.sharePct}%)
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}
        </View>

        {/* Period-over-Period Comparison Bar Card */}
        <View
          style={[
            styles.sectionCard,
            !isDark && cardShadowStyle,
            { backgroundColor: theme.surface, borderColor: theme.hairline },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                Period Comparison
              </Text>
              <Text style={[styles.sectionSub, { color: theme.textMuted }]}>
                Current vs previous window
              </Text>
            </View>
            <Text
              style={[
                styles.diffAmountText,
                tabularNumsStyle,
                {
                  color:
                    amountDiff > 0
                      ? theme.success
                      : amountDiff < 0
                        ? theme.danger
                        : theme.textSecondary,
                },
              ]}
            >
              {amountDiff > 0 ? '+' : ''}
              {formatINR(amountDiff)}
            </Text>
          </View>

          <View style={styles.compareBarsBlock}>
            <View style={styles.compareBarItem}>
              <View style={styles.compareBarTop}>
                <Text style={[styles.compareBarLabel, { color: theme.text }]}>
                  Current ({PERIOD_TABS.find((t) => t.key === selectedPeriod)?.label})
                </Text>
                <Text style={[styles.compareBarVal, tabularNumsStyle, { color: theme.text }]}>
                  {formatINR(activeReport.total)}
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: theme.background }]}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${currentBarPct}%`, backgroundColor: theme.primary },
                  ]}
                />
              </View>
            </View>

            <View style={styles.compareBarItem}>
              <View style={styles.compareBarTop}>
                <Text style={[styles.compareBarLabel, { color: theme.textSecondary }]}>
                  Previous Period
                </Text>
                <Text
                  style={[styles.compareBarVal, tabularNumsStyle, { color: theme.textSecondary }]}
                >
                  {formatINR(activeReport.comparison.previousTotal)}
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: theme.background }]}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${prevBarPct}%`, backgroundColor: theme.primaryMuted },
                  ]}
                />
              </View>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerRefreshBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    marginRight: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topPanel: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  segmentedTrack: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 12,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  offlineText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.4%',
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  kpiLabel: {
    fontSize: 11.5,
    fontFamily: FontFamily.semiBold,
  },
  kpiValue: {
    fontSize: 20,
    fontFamily: FontFamily.extraBold,
    letterSpacing: -0.3,
    marginTop: 4,
  },
  kpiPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 8,
  },
  kpiPillText: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
  },
  kpiSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    marginTop: 8,
  },
  sectionCard: {
    borderRadius: 20,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  sectionSub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    marginTop: 1,
  },
  inspectBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: '55%',
  },
  inspectBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  chartWrap: {
    marginTop: 12,
  },
  topAppBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  topAppBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  emptyText: {
    fontSize: 12.5,
    fontFamily: FontFamily.regular,
    marginTop: 10,
  },
  donutLayout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 14,
  },
  donutLegend: {
    flex: 1,
    gap: 8,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendName: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
    flex: 1,
  },
  legendAmt: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  diffAmountText: {
    fontSize: 13.5,
    fontFamily: FontFamily.extraBold,
  },
  compareBarsBlock: {
    marginTop: 14,
    gap: 12,
  },
  compareBarItem: {
    gap: 6,
  },
  compareBarTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  compareBarLabel: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
  },
  compareBarVal: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  restrictedCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    alignItems: 'center',
  },
  restrictedIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  restrictedTitle: {
    fontSize: 17,
    fontFamily: FontFamily.extraBold,
    textAlign: 'center',
  },
  restrictedSub: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: 6,
    marginBottom: 18,
  },
  restrictedBtn: {
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  restrictedBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
});
