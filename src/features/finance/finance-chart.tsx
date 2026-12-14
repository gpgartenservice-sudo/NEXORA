import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { Colors, Radius, Spacing } from '@/constants/theme';
import { formatEuro } from '@/features/crm/order-logic';

import { monthLabel, type MonthKey, type MonthSummary } from './finance-logic';

/**
 * Verlauf: Einnahmen und Ausgaben pro Monat als Säulenpaare.
 * Farben geprüft (Dataviz-Validator, dunkle Fläche): Grün/Violett sind
 * auch bei Farbsehschwäche deutlich unterscheidbar.
 */
export const SERIES = {
  income: { label: 'Einnahmen', color: '#19A571' },
  expenses: { label: 'Ausgaben', color: '#9085E9' },
} as const;

const PLOT_H = 180;
const AXIS_W = 48;
const X_LABEL_H = 26;
const BAR_MAX = 22;
const GAP = 2;
/** Hilfslinien und Markierungen: zurückhaltend, auch auf Glas */
const GRID = 'rgba(255,255,255,0.07)';
const SELECTED_BG = 'rgba(255,255,255,0.07)';
const HOVER_BG = 'rgba(255,255,255,0.04)';
/** Säulen der anderen Monate, wenn einer gewählt ist */
const DIMMED = 0.38;

/** Saubere Achsenschritte: 1, 2, 2,5, 5 × 10ⁿ */
function niceStep(raw: number): number {
  const exp = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}

function tickLabel(v: number): string {
  if (v >= 10_000) return `${(v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Tsd.`;
  return v.toLocaleString('de-DE', { maximumFractionDigits: 0 });
}

type Props = {
  rows: MonthSummary[];
  /** Hervorgehobener Monat (gewählter Zeitraum) */
  selected?: MonthKey | null;
  onSelect?: (month: MonthKey) => void;
};

/**
 * Ruhig statt springend: Die Säulen gleiten auf neue Höhen, der gewählte Monat bekommt
 * eine dezente Fläche, die anderen Monate treten zurück. Mit der Maus: Zahlen des Monats.
 */
export function FinanceChart({ rows, selected, onSelect }: Props) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  const max = Math.max(0, ...rows.map((r) => Math.max(r.income, r.expenses)));
  const step = niceStep(max > 0 ? max / 4 : 25);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);

  const plotW = Math.max(0, width - AXIS_W);
  const band = rows.length ? plotW / rows.length : 0;
  // schmale Spalten (Handy): weniger Luft, damit die Säulen nicht zu dünn werden
  const barW = Math.max(3, Math.min(BAR_MAX, (band - (band < 36 ? 4 : 12)) / 2 - GAP / 2));
  const h = (v: number) => (v / top) * PLOT_H;
  const everyOther = band < 30;
  const selIndex = selected ? rows.findIndex((r) => r.month === selected) : -1;
  const hasSelected = selIndex >= 0;
  // schmal: jeder zweite Monatsname; der gewählte immer – dann weichen seine Nachbarn
  const showLabel = (i: number) =>
    !everyOther || i === selIndex || (i % 2 === 0 && !(selIndex % 2 === 1 && Math.abs(i - selIndex) === 1));

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const tip = active !== null ? rows[active] : null;
  // Infofenster neben die Spalte (rechts, sonst links) – es verdeckt nie die Säulen des Monats
  const TIP_W = 180;
  const colLeft = active !== null ? AXIS_W + band * active : 0;
  const tipLeft =
    colLeft + band + 6 + TIP_W <= width ? colLeft + band + 6 : Math.max(0, colLeft - 6 - TIP_W);

  return (
    <View style={styles.wrap}>
      <View style={styles.headRow}>
        <View style={styles.legend} accessibilityRole="list">
          {Object.values(SERIES).map((s) => (
            <View key={s.label} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: s.color }]} />
              <Text style={styles.legendText}>{s.label}</Text>
            </View>
          ))}
        </View>
        <Pressable onPress={() => setTable((t) => !t)} accessibilityRole="button">
          <Text style={styles.toggle}>{table ? 'Als Diagramm' : 'Als Tabelle'}</Text>
        </Pressable>
      </View>

      {table ? (
        <View style={styles.table} accessibilityRole="summary">
          <View style={[styles.tr, styles.thRow]}>
            <Text style={[styles.th, styles.tdMonth]}>Monat</Text>
            <Text style={styles.th}>Einnahmen</Text>
            <Text style={styles.th}>Ausgaben</Text>
            <Text style={styles.th}>Gewinn</Text>
          </View>
          {rows.map((r) => (
            <View key={r.month} style={[styles.tr, r.month === selected && styles.trSelected]}>
              <Text style={[styles.td, styles.tdMonth]}>{monthLabel(r.month)}</Text>
              <Text style={styles.td}>{formatEuro(r.income)}</Text>
              <Text style={styles.td}>{formatEuro(r.expenses)}</Text>
              <Text style={[styles.td, r.profit < 0 && styles.negative]}>{formatEuro(r.profit)}</Text>
            </View>
          ))}
        </View>
      ) : (
        <View onLayout={onLayout} style={styles.chart}>
          {width > 0 && (
            <>
              {/* Hilfslinien + Achse (Text = Text-Farben, nie Serienfarbe) */}
              {ticks.map((t) => (
                <View key={`g-${t}`} pointerEvents="none" style={[styles.grid, { top: PLOT_H - h(t) }]} />
              ))}
              {ticks.map((t) => (
                <Text key={`t-${t}`} style={[styles.tick, { top: PLOT_H - h(t) - 8 }]}>
                  {tickLabel(t)}
                </Text>
              ))}

              {/* Monatsspalten: ganze Spalte ist Trefferfläche (Maus, Tastatur, Tippen) */}
              {rows.map((r, i) => {
                const isSelected = r.month === selected;
                const isActive = i === active;
                const faded = hasSelected && !isSelected && !isActive;
                return (
                  <Pressable
                    key={r.month}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${monthLabel(r.month)}: Einnahmen ${formatEuro(r.income)}, Ausgaben ${formatEuro(r.expenses)}, Gewinn ${formatEuro(r.profit)}`}
                    onHoverIn={() => setActive(i)}
                    onHoverOut={() => setActive((a) => (a === i ? null : a))}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive((a) => (a === i ? null : a))}
                    onPress={() => onSelect?.(r.month)}
                    style={[styles.col, { left: AXIS_W + band * i, width: band }]}>
                    <View
                      pointerEvents="none"
                      style={[styles.colBg, isSelected ? styles.colSelected : isActive ? styles.colHover : null]}
                    />
                    <View pointerEvents="none" style={[styles.bars, { gap: GAP }, faded && styles.faded]}>
                      <Bar height={h(r.income)} width={barW} color={SERIES.income.color} />
                      <Bar height={h(r.expenses)} width={barW} color={SERIES.expenses.color} />
                    </View>
                    <Text
                      pointerEvents="none"
                      style={[styles.xLabel, isSelected && styles.xSelected, !showLabel(i) && styles.hidden]}>
                      {monthLabel(r.month, true)}
                    </Text>
                  </Pressable>
                );
              })}

              {tip && (
                <View pointerEvents="none" style={[styles.tooltip, { left: tipLeft }]}>
                  <Text style={styles.tipTitle}>{monthLabel(tip.month)}</Text>
                  <TipRow color={SERIES.income.color} label="Einnahmen" value={tip.income} />
                  <TipRow color={SERIES.expenses.color} label="Ausgaben" value={tip.expenses} />
                  <View style={styles.tipDivider} />
                  <TipRow label={tip.profit < 0 ? 'Verlust' : 'Gewinn'} value={tip.profit} strong />
                </View>
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}

/** Säule: 4px rundes Ende oben, gerade an der Grundlinie; gleitet weich auf neue Höhen */
function Bar({ height, width, color }: { height: number; width: number; color: string }) {
  const reduce = useReducedMotion();
  const size = useSharedValue(reduce ? height : 0);
  useEffect(() => {
    size.set(reduce ? height : withTiming(height, { duration: 520, easing: Easing.out(Easing.cubic) }));
  }, [height, reduce, size]);
  const grow = useAnimatedStyle(() => ({ height: size.get() }));
  const radius = Math.min(4, width / 2);
  return (
    <Animated.View
      style={[{ width, backgroundColor: color, borderTopLeftRadius: radius, borderTopRightRadius: radius }, grow]}
    />
  );
}

function TipRow({ color, label, value, strong }: { color?: string; label: string; value: number; strong?: boolean }) {
  return (
    <View style={styles.tipRow}>
      {color ? <View style={[styles.tipSwatch, { backgroundColor: color }]} /> : <View style={styles.tipSwatchEmpty} />}
      <Text style={[styles.tipLabel, strong && styles.tipStrong]}>{label}</Text>
      <Text style={[styles.tipValue, strong && styles.tipStrong]}>{formatEuro(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.md },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md },
  legend: { flexDirection: 'row', gap: Spacing.lg, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendText: { color: Colors.textMuted, fontSize: 13 },
  toggle: { color: Colors.textMuted, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
  chart: { height: PLOT_H + X_LABEL_H, marginTop: 4 },
  grid: { position: 'absolute', left: AXIS_W, right: 0, height: 1, backgroundColor: GRID },
  tick: {
    position: 'absolute',
    left: 0,
    width: AXIS_W - 10,
    textAlign: 'right',
    color: Colors.textFaint,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  col: { position: 'absolute', top: 0, height: PLOT_H + X_LABEL_H, alignItems: 'center' },
  // Fläche hinter dem Monat (gewählt / Maus), reicht bis unter die Beschriftung
  colBg: { position: 'absolute', top: -6, bottom: 0, left: 3, right: 3, borderRadius: Radius.md },
  colSelected: { backgroundColor: SELECTED_BG },
  colHover: { backgroundColor: HOVER_BG },
  bars: { height: PLOT_H, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' },
  faded: { opacity: DIMMED },
  // breiter als die Spalte (mittig), damit auch am Handy „Mär“ statt „M…“ dasteht
  xLabel: { width: 44, marginTop: 7, color: Colors.textFaint, fontSize: 11, textAlign: 'center' },
  xSelected: { color: Colors.text, fontWeight: '700' },
  hidden: { opacity: 0 },
  tooltip: {
    position: 'absolute',
    top: 0,
    width: 180,
    gap: 4,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: Colors.surfaceRaised,
    padding: Spacing.md,
    boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
  },
  tipTitle: { color: Colors.text, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tipSwatch: { width: 8, height: 8, borderRadius: 2 },
  tipSwatchEmpty: { width: 8 },
  tipLabel: { color: Colors.textMuted, fontSize: 12.5, flex: 1 },
  tipValue: { color: Colors.text, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  tipStrong: { color: Colors.text, fontWeight: '700' },
  tipDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.1)', marginVertical: 2 },
  table: { borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
  tr: { flexDirection: 'row', paddingHorizontal: Spacing.md, paddingVertical: 8, borderTopWidth: 1, borderTopColor: Colors.border },
  thRow: { borderTopWidth: 0, backgroundColor: Colors.surfaceRaised },
  trSelected: { backgroundColor: Colors.surfaceRaised },
  th: { flex: 1, color: Colors.textFaint, fontSize: 12, fontWeight: '600', textAlign: 'right' },
  td: { flex: 1, color: Colors.text, fontSize: 13, textAlign: 'right', fontVariant: ['tabular-nums'] },
  tdMonth: { flex: 1.4, textAlign: 'left' },
  negative: { color: Colors.danger },
});
