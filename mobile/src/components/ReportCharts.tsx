import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { ThemePalette } from '@/src/constants/theme';
import {
  ReportChartPoint,
  computeYAxisScale,
  formatCompactAxisAmount,
} from '@/src/utils/reportAnalytics';

interface ChartProps {
  points: ReportChartPoint[];
  theme: ThemePalette;
  isDark: boolean;
  selectedIndex: number | null;
  onSelectPoint: (index: number | null) => void;
  chartId: string;
}

const CHART_HEIGHT = 152;
const PLOT_TOP = 14;
const PLOT_BOTTOM = 118;
const LABEL_Y = 138;
const LEFT_PAD = 36;
const RIGHT_PAD = 12;

function topRoundedBarPath(x: number, y: number, w: number, bottom: number, radius: number): string {
  const h = Math.max(0, bottom - y);
  if (h <= 0 || w <= 0) return '';
  const r = Math.min(radius, w / 2, h);
  return [
    `M ${x.toFixed(1)},${bottom.toFixed(1)}`,
    `L ${x.toFixed(1)},${(y + r).toFixed(1)}`,
    `Q ${x.toFixed(1)},${y.toFixed(1)} ${(x + r).toFixed(1)},${y.toFixed(1)}`,
    `L ${(x + w - r).toFixed(1)},${y.toFixed(1)}`,
    `Q ${(x + w).toFixed(1)},${y.toFixed(1)} ${(x + w).toFixed(1)},${(y + r).toFixed(1)}`,
    `L ${(x + w).toFixed(1)},${bottom.toFixed(1)}`,
    'Z',
  ].join(' ');
}

/**
 * Generates monotone cubic Bezier curves (Fritsch-Carlson) so smooth area
 * charts never overshoot below the zero baseline or above local maxima.
 */
function buildSmoothMonotonePaths(
  coords: Array<{ x: number; y: number }>,
  plotBottom: number
): { linePath: string; areaPath: string } {
  const n = coords.length;
  if (n === 0) return { linePath: '', areaPath: '' };
  if (n === 1) {
    const { x, y } = coords[0];
    const linePath = `M ${x.toFixed(1)},${y.toFixed(1)}`;
    return { linePath, areaPath: '' };
  }

  const slopes: number[] = [];
  const dxs: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = Math.max(1e-3, coords[i + 1].x - coords[i].x);
    const dy = coords[i + 1].y - coords[i].y;
    dxs.push(dx);
    slopes.push(dy / dx);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const mPrev = slopes[i - 1];
    const mNext = slopes[i];
    if (mPrev * mNext <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dxs[i] + dxs[i - 1];
      const w2 = dxs[i] + 2 * dxs[i - 1];
      tangents[i] = (w1 + w2) / (w1 / mPrev + w2 / mNext);
    }
  }

  const lineSegs: string[] = [`M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`];
  for (let i = 0; i < n - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const dx = p1.x - p0.x;
    const minY = Math.min(p0.y, p1.y);
    const maxY = Math.max(p0.y, p1.y);

    const cp1x = p0.x + dx / 3;
    const cp1y = Math.min(maxY, Math.max(minY, p0.y + (tangents[i] * dx) / 3));
    const cp2x = p1.x - dx / 3;
    const cp2y = Math.min(maxY, Math.max(minY, p1.y - (tangents[i + 1] * dx) / 3));

    lineSegs.push(
      `C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`
    );
  }

  const linePath = lineSegs.join(' ');
  const first = coords[0];
  const last = coords[n - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(1)},${plotBottom.toFixed(1)} L ${first.x.toFixed(1)},${plotBottom.toFixed(1)} Z`;

  return { linePath, areaPath };
}

function shouldShowXLabel(index: number, total: number, isYearChart: boolean): boolean {
  if (isYearChart) return true;
  if (total <= 9) return true;
  if (index === 0 || index === total - 1) return true;
  const step = Math.ceil(total / 7);
  // Skip immediate neighbor before final label so endpoints never collide
  if (total - 1 - index < Math.max(2, Math.floor(step * 0.7))) return false;
  return index % step === 0;
}

export function HourlyBarChart({
  points,
  theme,
  isDark,
  selectedIndex,
  onSelectPoint,
}: ChartProps) {
  const [containerWidth, setContainerWidth] = useState(310);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 120 && w !== containerWidth) {
      setContainerWidth(w);
    }
  };

  const yScale = useMemo(
    () => computeYAxisScale(points.map((p) => p.amount)),
    [points]
  );

  const plotWidth = Math.max(120, containerWidth - LEFT_PAD - RIGHT_PAD);
  const plotHeight = PLOT_BOTTOM - PLOT_TOP;
  const slotWidth = points.length > 0 ? plotWidth / points.length : plotWidth;
  const barWidth = Math.max(16, Math.min(34, slotWidth * 0.54));

  const barBaseColor = isDark ? '#9D75E8' : '#C49CF8';
  const barActiveColor = theme.primaryAccent;
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : '#EFEFF4';
  const axisLineColor = isDark ? 'rgba(255,255,255,0.14)' : '#E5E7EB';

  const handleToggle = (idx: number) => {
    void Haptics.selectionAsync().catch(() => {});
    onSelectPoint(selectedIndex === idx ? null : idx);
  };

  return (
    <View style={styles.chartWrap} onLayout={handleLayout}>
      <Svg width={containerWidth} height={CHART_HEIGHT}>
        {/* Y-axis ticks & subtle dashed horizontal gridlines */}
        {yScale.ticks.map((tick) => {
          const y = PLOT_BOTTOM - (tick / yScale.max) * plotHeight;
          const isZero = tick === 0;
          return (
            <G key={`tick-${tick}`}>
              <Line
                x1={LEFT_PAD}
                y1={y}
                x2={containerWidth - RIGHT_PAD}
                y2={y}
                stroke={isZero ? axisLineColor : gridColor}
                strokeWidth={1}
                strokeDasharray={isZero ? undefined : '2,2'}
              />
              <SvgText
                x={LEFT_PAD - 6}
                y={y + 3.5}
                fontSize={10}
                fill={theme.textMuted}
                textAnchor="end"
              >
                {formatCompactAxisAmount(tick)}
              </SvgText>
            </G>
          );
        })}

        {/* Left Y-axis vertical rule */}
        <Line
          x1={LEFT_PAD}
          y1={PLOT_TOP}
          x2={LEFT_PAD}
          y2={PLOT_BOTTOM}
          stroke={axisLineColor}
          strokeWidth={1}
        />

        {/* Rounded-top lavender bars + X labels */}
        {points.map((pt, idx) => {
          const centerX = LEFT_PAD + slotWidth * (idx + 0.5);
          const x = centerX - barWidth / 2;
          const rawHeight = pt.amount > 0 ? (pt.amount / yScale.max) * plotHeight : 0;
          const barHeight = pt.amount > 0 ? Math.max(5, rawHeight) : 0;
          const barY = PLOT_BOTTOM - barHeight;
          const isSelected = selectedIndex === idx;

          return (
            <G key={pt.key}>
              {barHeight > 0 ? (
                <Path
                  d={topRoundedBarPath(x, barY, barWidth, PLOT_BOTTOM, 6)}
                  fill={isSelected ? barActiveColor : barBaseColor}
                  opacity={selectedIndex !== null && !isSelected ? 0.55 : 1}
                />
              ) : null}
              <SvgText
                x={centerX}
                y={LABEL_Y}
                fontSize={10}
                fontWeight={isSelected ? '700' : '400'}
                fill={isSelected ? theme.primaryAccent : theme.textMuted}
                textAnchor="middle"
              >
                {pt.label}
              </SvgText>
            </G>
          );
        })}
      </Svg>

      {/* Transparent column hit targets for smooth bar inspection */}
      <View
        style={[
          styles.touchOverlay,
          { left: LEFT_PAD, width: plotWidth, height: CHART_HEIGHT },
        ]}
      >
        {points.map((pt, idx) => (
          <Pressable
            key={`hit-${pt.key}`}
            onPress={() => handleToggle(idx)}
            accessibilityRole="button"
            accessibilityLabel={`${pt.fullLabel}: ₹${pt.amount}`}
            style={{ width: slotWidth, height: '100%' }}
          />
        ))}
      </View>
    </View>
  );
}

export function SmoothAreaChart({
  points,
  theme,
  isDark,
  selectedIndex,
  onSelectPoint,
  chartId,
}: ChartProps) {
  const [containerWidth, setContainerWidth] = useState(310);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 120 && w !== containerWidth) {
      setContainerWidth(w);
    }
  };

  const yScale = useMemo(
    () => computeYAxisScale(points.map((p) => p.amount)),
    [points]
  );

  const plotWidth = Math.max(120, containerWidth - LEFT_PAD - RIGHT_PAD);
  const plotHeight = PLOT_BOTTOM - PLOT_TOP;
  const n = points.length;
  const isYearChart = chartId === 'year';

  const coords = useMemo(() => {
    if (n === 0) return [];
    if (n === 1) {
      const y = PLOT_BOTTOM - (points[0].amount / yScale.max) * plotHeight;
      return [{ x: LEFT_PAD + plotWidth * 0.5, y }];
    }
    return points.map((pt, idx) => {
      const x = LEFT_PAD + (idx / (n - 1)) * plotWidth;
      const y = PLOT_BOTTOM - (pt.amount / yScale.max) * plotHeight;
      return { x, y };
    });
  }, [n, points, plotWidth, plotHeight, yScale.max]);

  const { linePath, areaPath } = useMemo(
    () => buildSmoothMonotonePaths(coords, PLOT_BOTTOM),
    [coords]
  );

  const lineStroke = theme.primaryAccent;
  const gradStart = isDark ? '#A78BFA' : '#9333EA';
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : '#EFEFF4';
  const axisLineColor = isDark ? 'rgba(255,255,255,0.14)' : '#E5E7EB';
  const dotRadius = n > 16 ? 2.6 : 3.4;
  const xLabelFontSize = isYearChart ? 9 : n > 14 ? 9.5 : 10;

  const handleToggle = (idx: number) => {
    void Haptics.selectionAsync().catch(() => {});
    onSelectPoint(selectedIndex === idx ? null : idx);
  };

  return (
    <View style={styles.chartWrap} onLayout={handleLayout}>
      <Svg width={containerWidth} height={CHART_HEIGHT}>
        <Defs>
          <LinearGradient id={`areaGrad-${chartId}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={gradStart} stopOpacity={isDark ? 0.34 : 0.28} />
            <Stop offset="100%" stopColor={gradStart} stopOpacity={0.03} />
          </LinearGradient>
        </Defs>

        {/* Horizontal gridlines + Y-axis labels */}
        {yScale.ticks.map((tick) => {
          const y = PLOT_BOTTOM - (tick / yScale.max) * plotHeight;
          const isZero = tick === 0;
          return (
            <G key={`tick-${tick}`}>
              <Line
                x1={LEFT_PAD}
                y1={y}
                x2={containerWidth - RIGHT_PAD}
                y2={y}
                stroke={isZero ? axisLineColor : gridColor}
                strokeWidth={1}
                strokeDasharray={isZero ? undefined : '2,2'}
              />
              <SvgText
                x={LEFT_PAD - 6}
                y={y + 3.5}
                fontSize={10}
                fill={theme.textMuted}
                textAnchor="end"
              >
                {formatCompactAxisAmount(tick)}
              </SvgText>
            </G>
          );
        })}

        {/* Left Y-axis vertical rule */}
        <Line
          x1={LEFT_PAD}
          y1={PLOT_TOP}
          x2={LEFT_PAD}
          y2={PLOT_BOTTOM}
          stroke={axisLineColor}
          strokeWidth={1}
        />

        {/* Lavender gradient area */}
        {areaPath ? <Path d={areaPath} fill={`url(#areaGrad-${chartId})`} /> : null}

        {/* Smooth primary curve */}
        {linePath && n >= 2 ? (
          <Path
            d={linePath}
            fill="none"
            stroke={lineStroke}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Active vertical indicator guide line when user taps a point */}
        {selectedIndex !== null && coords[selectedIndex] ? (
          <Line
            x1={coords[selectedIndex].x}
            y1={PLOT_TOP}
            x2={coords[selectedIndex].x}
            y2={PLOT_BOTTOM}
            stroke={lineStroke}
            strokeWidth={1}
            strokeDasharray="3,3"
            opacity={0.45}
          />
        ) : null}

        {/* Data point dots + X-axis labels */}
        {points.map((pt, idx) => {
          const pos = coords[idx];
          if (!pos) return null;
          const isSelected = selectedIndex === idx;
          const showLabel = shouldShowXLabel(idx, n, isYearChart);
          const anchor =
            !isYearChart && n > 1 && idx === 0
              ? 'start'
              : !isYearChart && n > 1 && idx === n - 1
                ? 'end'
                : 'middle';
          const textX =
            anchor === 'start'
              ? Math.max(LEFT_PAD, pos.x - 4)
              : anchor === 'end'
                ? Math.min(containerWidth - 4, pos.x + 4)
                : pos.x;

          return (
            <G key={pt.key}>
              {isSelected ? (
                <Circle
                  cx={pos.x}
                  cy={pos.y}
                  r={7}
                  fill={lineStroke}
                  opacity={0.2}
                />
              ) : null}
              <Circle
                cx={pos.x}
                cy={pos.y}
                r={isSelected ? dotRadius + 1.8 : dotRadius}
                fill={lineStroke}
                stroke={theme.surface}
                strokeWidth={isSelected ? 1.5 : 0.8}
              />
              {showLabel ? (
                <SvgText
                  x={textX}
                  y={LABEL_Y}
                  fontSize={xLabelFontSize}
                  fontWeight={isSelected ? '700' : '400'}
                  fill={isSelected ? theme.primaryAccent : theme.textMuted}
                  textAnchor={anchor}
                >
                  {pt.label}
                </SvgText>
              ) : null}
            </G>
          );
        })}
      </Svg>

      {/* Evenly distributed touch columns across data points */}
      <View
        style={[
          styles.touchOverlay,
          { left: LEFT_PAD - 8, width: plotWidth + 16, height: CHART_HEIGHT },
        ]}
      >
        {points.map((pt, idx) => (
          <Pressable
            key={`hit-${pt.key}`}
            onPress={() => handleToggle(idx)}
            accessibilityRole="button"
            accessibilityLabel={`${pt.fullLabel}: ₹${pt.amount}`}
            style={{ flex: 1, height: '100%' }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chartWrap: {
    width: '100%',
    height: CHART_HEIGHT,
    position: 'relative',
  },
  touchOverlay: {
    position: 'absolute',
    top: 0,
    flexDirection: 'row',
  },
  donutWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  donutCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  donutCenterPct: {
    fontSize: 16,
    fontWeight: '800',
  },
  donutCenterLabel: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
  },
});

export interface DonutSlice {
  label: string;
  value: number;
  pct: number;
  color: string;
}

export function AppShareDonutChart({
  slices,
  theme,
  size = 112,
  strokeWidth = 14,
}: {
  slices: DonutSlice[];
  theme: ThemePalette;
  size?: number;
  strokeWidth?: number;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const topSlice = slices[0];

  let cumulativeFraction = 0;

  return (
    <View style={[styles.donutWrap, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={theme.hairline}
          strokeWidth={strokeWidth}
          fill="none"
        />
        {total > 0
          ? slices.map((slice) => {
              const fraction = Math.max(0, slice.value) / total;
              if (fraction <= 0) return null;
              const dashLength = fraction * circumference;
              const dashOffset = -cumulativeFraction * circumference;
              cumulativeFraction += fraction;

              return (
                <Circle
                  key={slice.label}
                  cx={center}
                  cy={center}
                  r={radius}
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${dashLength} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                  fill="none"
                  rotation={-90}
                  origin={`${center}, ${center}`}
                />
              );
            })
          : null}
      </Svg>

      <View style={styles.donutCenter}>
        <Text style={[styles.donutCenterPct, { color: theme.text }]}>
          {topSlice ? `${topSlice.pct}%` : '0%'}
        </Text>
        <Text
          style={[styles.donutCenterLabel, { color: theme.textMuted }]}
          numberOfLines={1}
        >
          {topSlice ? topSlice.label : 'No data'}
        </Text>
      </View>
    </View>
  );
}
