import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { Colors, accentAlpha } from '@/constants/theme';
import { formatEuro } from '@/features/crm/order-logic';
import { monthLabel } from '@/features/finance/finance-logic';

import type { MonthProfit, ProfitMood } from './money';

/** Höhe der Linienfläche */
const PLOT = 60;
/** Abstand links/rechts (Platz für den ersten und letzten Monat) und oben/unten (Punkte) */
const PAD_X = 14;
const PAD_Y = 8;
/** So lange zeichnet sich die Linie von links nach rechts (ms) */
const DRAW = 1100;
/** Frühere Monate zurückhaltend, nur der laufende Monat in der Akzentfarbe */
const LINE = 'rgba(255,255,255,0.55)';
const DOT = 'rgba(255,255,255,0.8)';
const AREA = '#FFFFFF';
const ZERO_LINE = 'rgba(255,255,255,0.14)';
/** Laufender Monat: Punktgröße */
const NOW = 12;

/** Haptik für Rekord/Plus nur einmal pro App-Start und Monat – nicht bei jedem Öffnen der Startseite */
let cheered = '';

function moodText(mood: ProfitMood): string | null {
  if (!mood) return null;
  if (mood.kind === 'record') return 'Bester Monat bisher!';
  return mood.percent === null ? 'Mehr als im Vormonat' : `+${mood.percent.toLocaleString('de-DE')} % zum Vormonat`;
}

/**
 * Kleiner Verlauf unter dem Gewinn: Gewinn der letzten Monate als Linie mit Punkten.
 * Beim Öffnen der Startseite zeichnet sich die Linie von links nach rechts, dann springt
 * der laufende Monat als Punkt herein. Läuft es gut (Rekord oder mehr als im Vormonat),
 * ist das letzte Stück in der Akzentfarbe, der Punkt pulsiert, ein Abzeichen springt
 * herein und am iPhone gibt es einen kleinen Stups. Mit der Maus: Monat und Gewinn oben.
 */
export function ProfitChart({ months, mood, replay }: { months: MonthProfit[]; mood: ProfitMood; replay: number }) {
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const last = months.length - 1;
  const current = months[last];
  const previous = months[last - 1];

  // Maßstab vom kleinsten bis zum größten Monat (wie eine Sparkline) – die Nulllinie
  // erscheint nur, wenn es Monate im Plus und im Minus gibt
  const values = months.map((m) => m.profit);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo;
  const x = (i: number) => PAD_X + (last ? i / last : 0.5) * Math.max(1, width - 2 * PAD_X);
  const y = (v: number) => (span ? PAD_Y + ((hi - v) / span) * (PLOT - 2 * PAD_Y) : PLOT / 2);
  const zeroY = lo < 0 && hi > 0 ? y(0) : null;

  const moodKind = mood?.kind ?? null;
  const rising = !!previous && !!current && current.profit > previous.profit;
  const nowColor = current && current.profit < 0 ? Colors.danger : Colors.accent;

  // Linie aufdecken, dann den laufenden Monat hereinspringen lassen
  const draw = useSharedValue(reduce ? 1 : 0);
  const pop = useSharedValue(reduce ? 1 : 0);
  const ping = useSharedValue(0);
  const badgeIn = useSharedValue(0);
  const cheerKey = `${current?.month}:${moodKind}`;
  useEffect(() => {
    if (reduce) {
      draw.set(1);
      pop.set(1);
      badgeIn.set(moodKind ? 1 : 0);
      return;
    }
    draw.set(0);
    pop.set(0);
    ping.set(0);
    badgeIn.set(0);
    draw.set(withTiming(1, { duration: DRAW, easing: Easing.out(Easing.cubic) }));
    pop.set(withDelay(DRAW - 150, withSpring(1, { damping: 8, stiffness: 160 })));
    if (!moodKind) return;
    // zweimal „Ping“ um den Punkt und das Abzeichen
    ping.set(withDelay(DRAW, withSequence(withTiming(1, { duration: 900 }), withTiming(0, { duration: 0 }), withTiming(1, { duration: 900 }))));
    badgeIn.set(withDelay(DRAW + 100, withSpring(1, { damping: 9, stiffness: 170 })));
    if (Platform.OS === 'web' || cheered === cheerKey) return;
    const timer = setTimeout(() => {
      cheered = cheerKey;
      const run =
        moodKind === 'record'
          ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void run.catch(() => {});
    }, DRAW);
    return () => clearTimeout(timer);
  }, [replay, moodKind, cheerKey, reduce, draw, pop, ping, badgeIn]);

  const reveal = useAnimatedStyle(() => ({ width: width * draw.get() }));
  const dot = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.get()), transform: [{ scale: pop.get() }] }));
  const pulse = useAnimatedStyle(() => ({
    opacity: ping.get() > 0 ? 0.7 * (1 - ping.get()) : 0,
    transform: [{ scale: 1 + 1.8 * ping.get() }],
  }));
  const badge = useAnimatedStyle(() => ({
    opacity: Math.min(1, badgeIn.get()),
    transform: [{ scale: 0.6 + 0.4 * badgeIn.get() }],
  }));

  if (!current) return null;
  const shown = hover !== null ? months[hover] : null;
  const label = moodText(mood);
  const summary = months.map((m) => `${monthLabel(m.month)} ${formatEuro(m.profit)}`).join(', ');

  const points = months.map((m, i) => ({ x: x(i), y: y(m.profit) }));
  const line = points.map((p, i) => `${i ? 'L' : 'M'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const area = `${line} L ${points[last].x.toFixed(1)} ${PLOT} L ${points[0].x.toFixed(1)} ${PLOT} Z`;
  // letztes Stück (Vormonat -> jetzt) in der Akzentfarbe, wenn es nach oben geht
  const lastLeg =
    rising && last > 0
      ? `M ${points[last - 1].x.toFixed(1)} ${points[last - 1].y.toFixed(1)} L ${points[last].x.toFixed(1)} ${points[last].y.toFixed(1)}`
      : null;

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  // Maus: nächster Monat zur Position
  const pick = (offsetX: number) => {
    if (!width) return;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].x - offsetX) < Math.abs(points[best].x - offsetX)) best = i;
    setHover(best);
  };

  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Gewinn pro Monat: ${summary}${label ? `. ${label}` : ''}`}>
      <View style={styles.head}>
        <Text style={[styles.caption, shown && styles.captionHover]} numberOfLines={1}>
          {shown ? `${monthLabel(shown.month)}: ${formatEuro(shown.profit)}` : 'Gewinn pro Monat'}
        </Text>
        {label && (
          <Animated.View style={[styles.badge, badge]} pointerEvents="none">
            <Text style={styles.badgeIcon}>{moodKind === 'record' ? '🏆' : '▲'}</Text>
            <Text style={styles.badgeText} numberOfLines={1}>
              {label}
            </Text>
          </Animated.View>
        )}
      </View>

      <View
        style={styles.plot}
        onLayout={onLayout}
        // Maus/Stift (Mac, Browser)
        {...({
          onPointerMove: (e: { nativeEvent: { offsetX?: number; locationX?: number } }) =>
            pick(e.nativeEvent.offsetX ?? e.nativeEvent.locationX ?? 0),
          onPointerLeave: () => setHover(null),
        } as object)}>
        {width > 0 && (
          <>
            {/* Linie zeichnet sich von links nach rechts (aufgedeckt) */}
            <Animated.View style={[styles.reveal, reveal]} pointerEvents="none">
              <Svg width={width} height={PLOT}>
                <Defs>
                  <LinearGradient id="profitArea" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={AREA} stopOpacity={0.12} />
                    <Stop offset="1" stopColor={AREA} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                {zeroY !== null && <Line x1={0} x2={width} y1={zeroY} y2={zeroY} stroke={ZERO_LINE} strokeWidth={1} />}
                <Path d={area} fill="url(#profitArea)" />
                <Path d={line} stroke={LINE} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                {lastLeg && <Path d={lastLeg} stroke={nowColor} strokeWidth={2.5} fill="none" strokeLinecap="round" />}
                {points.slice(0, -1).map((p, i) => (
                  <Circle key={months[i].month} cx={p.x} cy={p.y} r={hover === i ? 5 : 4} fill={hover === i ? Colors.text : DOT} />
                ))}
              </Svg>
            </Animated.View>

            {/* laufender Monat: springt herein, pulsiert bei guter Laune */}
            <View
              pointerEvents="none"
              style={[styles.nowAt, { left: points[last].x - NOW / 2, top: points[last].y - NOW / 2 }]}>
              {moodKind && <Animated.View style={[styles.ping, { borderColor: nowColor }, pulse]} />}
              <Animated.View
                style={[
                  styles.now,
                  { backgroundColor: nowColor, boxShadow: moodKind ? `0 0 14px 3px ${accentAlpha(0.7)}` : undefined },
                  dot,
                ]}
              />
            </View>
          </>
        )}
      </View>

      <View style={styles.months}>
        {width > 0 &&
          months.map((m, i) => (
            <Text
              key={m.month}
              style={[styles.month, i === last && styles.monthNow, { left: points[i].x - 20 }]}
              numberOfLines={1}>
              {monthLabel(m.month, true)}
            </Text>
          ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 340, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 24 },
  caption: { color: Colors.textFaint, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  captionHover: { color: Colors.text },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: accentAlpha(0.45),
    backgroundColor: Colors.accentSoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeIcon: { color: Colors.accent, fontSize: 11 },
  badgeText: { color: Colors.text, fontSize: 12, fontWeight: '700' },
  plot: { height: PLOT, width: '100%' },
  reveal: { position: 'absolute', top: 0, left: 0, height: PLOT, overflow: 'hidden' },
  nowAt: { position: 'absolute', width: NOW, height: NOW, alignItems: 'center', justifyContent: 'center' },
  now: { width: NOW, height: NOW, borderRadius: NOW / 2, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' },
  ping: { position: 'absolute', width: NOW, height: NOW, borderRadius: NOW / 2, borderWidth: 2 },
  months: { height: 14 },
  month: { position: 'absolute', width: 40, textAlign: 'center', color: Colors.textFaint, fontSize: 11 },
  monthNow: { color: Colors.text, fontWeight: '700' },
});
